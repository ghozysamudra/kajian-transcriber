import { SAMPLE_RATE } from "../engine/wasm.ts";
import type { MediaInfo, MediaReply, MediaRequest } from "./media.worker.ts";

export type { MediaInfo } from "./media.worker.ts";

export interface MediaEvents {
  onInfo?: (info: MediaInfo) => void;
  /** The next piece of the sound (16 kHz mono), and P(speech) for every 32 ms of it. */
  onAudio: (pcm: Int16Array<ArrayBuffer>, speech: Float32Array<ArrayBuffer>) => void;
  signal?: AbortSignal;
}

/** The file is the problem: trying again will not help. */
export class FileError extends Error {}

const REASONS: Record<string, string> = {
  "no-audio": "This file has no sound.",
  format:
    "This file type can’t be read. MP4, MOV, MKV, WebM, MTS, MP3, M4A, WAV, OGG and FLAC work; AVI and WMV need to be converted first.",
};

/** Reads the sound of an audio or video file, from start to end or only between two times (s). */
export async function readMedia(
  file: Blob,
  events: MediaEvents,
  range: { from?: number; to?: number; vad?: boolean; wasm?: WebAssembly.Module; vadModel?: Uint8Array } = {},
): Promise<void> {
  const worker = new Worker(new URL("./media.worker.ts", import.meta.url), { type: "module", name: "media" });
  const send = (request: MediaRequest, transfer: Transferable[] = []) => worker.postMessage(request, transfer);
  try {
    await new Promise<void>((resolve, reject) => {
      const stop = () => reject(events.signal?.reason);
      if (events.signal?.aborted) return stop();
      events.signal?.addEventListener("abort", stop, { once: true });
      worker.onerror = (e) => reject(new Error(e.message || "The file could not be read."));
      worker.onmessage = ({ data }: MessageEvent<MediaReply>) => {
        if (data.type === "info") events.onInfo?.(data.info);
        else if (data.type === "audio") events.onAudio(data.pcm, data.speech);
        else if (data.type === "done") resolve();
        else if (data.type === "error" && data.reason === "codec") {
          // Browsers without WebCodecs, and pages that are not on https, can still decode a file as a whole.
          decodeWhole(file, range).then(
            (samples) => send({ type: "samples", samples, last: true, vad: range.vad, wasm: range.wasm, vadModel: range.vadModel }, [samples.buffer]),
            () => reject(new FileError(`This browser can’t decode the sound of this file (${data.message}). Try Chrome or Edge, or convert it to MP3.`)),
          );
        } else if (data.type === "error") {
          reject(REASONS[data.reason] ? new FileError(REASONS[data.reason]) : new Error(data.message));
        }
      };
      send({ type: "file", file, ...range });
    });
  } finally {
    worker.terminate();
  }
}

export type IndexedMedia = { mode: "keep" | "wav" } | { mode: "mp4"; blob: Blob };

/**
 * Unindexed audio streams (MP3, ADTS) drift by seconds when a browser seeks in long recordings. Where the browser
 * supports it, remuxing losslessly into an MP4 container gives exact seeking at the original quality; otherwise the
 * caller should play the decoded WAV.
 */
export async function indexMedia(file: Blob, signal?: AbortSignal): Promise<IndexedMedia> {
  const probe = typeof document !== "undefined" ? document.createElement("audio") : null;
  const allowMp3InMp4 = probe ? probe.canPlayType('audio/mp4; codecs="mp3"') !== "" : false;
  const allowAacInMp4 = probe ? probe.canPlayType('audio/mp4; codecs="mp4a.40.2"') !== "" : false;
  const worker = new Worker(new URL("./media.worker.ts", import.meta.url), { type: "module", name: "media-index" });
  try {
    return await new Promise<IndexedMedia>((resolve, reject) => {
      const stop = () => reject(signal?.reason ?? new DOMException("Aborted", "AbortError"));
      if (signal?.aborted) return stop();
      signal?.addEventListener("abort", stop, { once: true });
      worker.onerror = () => resolve({ mode: "keep" });
      worker.onmessage = ({ data }: MessageEvent<MediaReply>) => {
        if (data.type === "indexed") {
          resolve(data.mode === "mp4" ? { mode: "mp4", blob: new Blob([data.buffer], { type: "audio/mp4" }) } : { mode: data.mode });
        } else if (data.type === "error") {
          resolve({ mode: "keep" });
        }
      };
      const request: MediaRequest = { type: "index", file, allowMp3InMp4, allowAacInMp4 };
      worker.postMessage(request);
    });
  } finally {
    worker.terminate();
  }
}

async function decodeWhole(file: Blob, { from = 0, to = Infinity }): Promise<Float32Array<ArrayBuffer>> {
  // Decoding through a context at 16 kHz also resamples.
  const context = new OfflineAudioContext(1, 1, SAMPLE_RATE);
  const buffer = await context.decodeAudioData(await file.arrayBuffer());
  const [a, b] = [Math.floor(from * SAMPLE_RATE), Math.min(buffer.length, Math.ceil(to * SAMPLE_RATE))];
  const mono = new Float32Array(Math.max(0, b - a));
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const plane = buffer.getChannelData(c);
    for (let i = 0; i < mono.length; i++) mono[i] += plane[a + i] / buffer.numberOfChannels;
  }
  return mono;
}

/** Sound that arrives in pieces, as one array. */
export class Recording {
  private data: Int16Array<ArrayBuffer>;
  length = 0;

  constructor(seconds = 60) {
    this.data = new Int16Array(Math.ceil((seconds + 2) * SAMPLE_RATE));
  }

  push(pcm: Int16Array) {
    if (this.length + pcm.length > this.data.length) {
      const grown = new Int16Array(Math.ceil((this.length + pcm.length) * 1.25));
      grown.set(this.data.subarray(0, this.length));
      this.data = grown;
    }
    this.data.set(pcm, this.length);
    this.length += pcm.length;
  }

  get seconds() {
    return this.length / SAMPLE_RATE;
  }

  /** A copy of the part between two times. */
  slice(from: number, to: number): Int16Array<ArrayBuffer> {
    return this.data.slice(Math.max(0, Math.round(from * SAMPLE_RATE)), Math.min(this.length, Math.round(to * SAMPLE_RATE)));
  }

  /** The whole recording as a WAV file. */
  toWav(): Blob {
    const header = new DataView(new ArrayBuffer(44));
    const ascii = (at: number, s: string) => [...s].forEach((c, i) => header.setUint8(at + i, c.charCodeAt(0)));
    const bytes = this.length * 2;
    ascii(0, "RIFF");
    header.setUint32(4, 36 + bytes, true);
    ascii(8, "WAVEfmt ");
    header.setUint32(16, 16, true);
    header.setUint16(20, 1, true);
    header.setUint16(22, 1, true);
    header.setUint32(24, SAMPLE_RATE, true);
    header.setUint32(28, SAMPLE_RATE * 2, true);
    header.setUint16(32, 2, true);
    header.setUint16(34, 16, true);
    ascii(36, "data");
    header.setUint32(40, bytes, true);
    return new Blob([header, this.data.subarray(0, this.length)], { type: "audio/wav" });
  }
}
