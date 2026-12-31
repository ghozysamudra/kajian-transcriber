import {
  ALL_FORMATS,
  AdtsInputFormat,
  AudioSampleSink,
  BlobSource,
  BufferTarget,
  Conversion,
  Input,
  type InputAudioTrack,
  Mp3InputFormat,
  Mp4OutputFormat,
  Output,
} from "mediabunny";
import { Engine, SAMPLE_RATE, VAD_CHUNK, type VoiceActivity } from "../engine/wasm.ts";
import { loadEngine, loadModel } from "../models/models.ts";
import { Resampler } from "./resample.ts";

// Reads the sound of an audio or video file as 16 kHz mono, together with where somebody speaks. Only the parts of the
// file that are needed are in memory, so the size of a video does not matter.

export type MediaRequest =
  | { type: "file"; file: Blob; from?: number; to?: number; vad?: boolean; wasm?: WebAssembly.Module; vadModel?: Uint8Array }
  /** Sound that was decoded elsewhere, at 16 kHz. */
  | { type: "samples"; samples: Float32Array; last: boolean; vad?: boolean; wasm?: WebAssembly.Module; vadModel?: Uint8Array }
  /** Wraps an unindexed audio stream (MP3, ADTS) in an MP4 container so seeking stays in step on long files. */
  | { type: "index"; file: Blob; allowMp3InMp4: boolean; allowAacInMp4: boolean };

export interface MediaInfo {
  /** Seconds. */
  duration: number;
  /** Size of the picture, if there is one. */
  picture?: { width: number; height: number };
}

export type MediaReply =
  | { type: "info"; info: MediaInfo }
  /** The next piece of the sound, and P(speech) for every 32 ms of it (empty when `vad` is false). */
  | { type: "audio"; pcm: Int16Array<ArrayBuffer>; speech: Float32Array<ArrayBuffer> }
  | { type: "indexed"; mode: "keep" | "wav" }
  | { type: "indexed"; mode: "mp4"; buffer: ArrayBuffer }
  | { type: "done" }
  | { type: "error"; reason: "no-audio" | "format" | "codec" | "other"; message: string };

const post = (reply: MediaReply, transfer: Transferable[] = []) => postMessage(reply, { transfer });

class Failure extends Error {
  readonly reason: "no-audio" | "format" | "codec";
  constructor(reason: "no-audio" | "format" | "codec", message = reason as string) {
    super(message);
    this.reason = reason;
  }
}

/** Seconds of sound sent at a time. */
const PIECE = 8;
/** Longer gaps in a file are broken timestamps rather than silence (s). */
const MAX_GAP = 1800;

/** Collects 16 kHz sound, listens for speech in it, and sends both on in pieces. */
class Listener {
  private readonly vad: VoiceActivity | null;
  private readonly piece = new Float32Array(PIECE * SAMPLE_RATE);
  private filled = 0;

  constructor(vad: VoiceActivity | null) {
    this.vad = vad;
  }

  push(samples: Float32Array) {
    for (let at = 0; at < samples.length; ) {
      const n = Math.min(samples.length - at, this.piece.length - this.filled);
      this.piece.set(samples.subarray(at, at + n), this.filled);
      this.filled += n;
      at += n;
      if (this.filled === this.piece.length) this.send();
    }
  }

  send() {
    if (this.filled === 0) return;
    let speech: Float32Array<ArrayBuffer>;
    if (this.vad) {
      const whole = Math.ceil(this.filled / VAD_CHUNK) * VAD_CHUNK;
      this.piece.fill(0, this.filled, whole);
      speech = this.vad.run(this.piece.subarray(0, whole)) as Float32Array<ArrayBuffer>;
    } else {
      speech = new Float32Array(0);
    }
    const pcm = new Int16Array(this.filled);
    for (let i = 0; i < pcm.length; i++) pcm[i] = Math.max(-1, Math.min(1, this.piece[i])) * 32767;
    this.filled = 0;
    post({ type: "audio", pcm, speech }, [pcm.buffer, speech.buffer]);
  }
}

async function readFile(file: Blob, listener: Listener, from: number, to: number) {
  using input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  if (!(await input.canRead())) throw new Failure("format");
  const track = await input.getPrimaryAudioTrack();
  if (!track) throw new Failure("no-audio");

  const video = await input.getPrimaryVideoTrack().catch(() => null);
  const picture = video ? { width: await video.getDisplayWidth(), height: await video.getDisplayHeight() } : undefined;
  // Recordings cut out of a broadcast may start at any time; players start them at 0.
  const first = await input.getFirstTimestamp();
  const origin = first > 1 ? first : 0;
  post({ type: "info", info: { duration: (await input.computeDuration()) - origin, picture } });

  await decode(track, origin, listener, from, to);
}

async function decode(track: InputAudioTrack, origin: number, listener: Listener, from: number, to: number) {
  const codec = await track.getCodec();
  if (!(await track.canDecode()) && (codec === "ac3" || codec === "eac3")) {
    // Camcorders record in this format, and no browser decodes it.
    const { registerAc3Decoder } = await import("@mediabunny/ac3");
    registerAc3Decoder();
  }
  if (!(await track.canDecode())) throw new Failure("codec", codec ?? "unknown");

  let resampler: Resampler | undefined;
  let rate = 0;
  /** Samples at the rate of the file handed on so far, counted from `from`. */
  let sent = 0;
  let mono = new Float32Array(0);
  let plane = new Float32Array(0);
  let silence = new Float32Array(0);
  for await (const sample of new AudioSampleSink(track).samples(from + origin, to + origin)) {
    const { numberOfFrames: n, numberOfChannels: channels } = sample;
    if (!resampler || rate !== sample.sampleRate) {
      if (resampler) {
        listener.push(resampler.finish());
        sent = Math.round((sent / rate) * sample.sampleRate);
      }
      rate = sample.sampleRate;
      resampler = new Resampler(rate, SAMPLE_RATE);
    }
    if (mono.length < n) [mono, plane] = [new Float32Array(n), new Float32Array(n)];
    if (channels === 1) {
      sample.copyTo(mono.subarray(0, n), { planeIndex: 0, format: "f32-planar" });
    } else {
      const invChannels = 1 / channels;
      sample.copyTo(mono.subarray(0, n), { planeIndex: 0, format: "f32-planar" });
      for (let i = 0; i < n; i++) mono[i] *= invChannels;
      for (let c = 1; c < channels; c++) {
        sample.copyTo(plane.subarray(0, n), { planeIndex: c, format: "f32-planar" });
        for (let i = 0; i < n; i++) mono[i] += plane[i] * invChannels;
      }
    }
    // Stay in step with the picture where the file has gaps or overlaps.
    const at = Math.round((sample.timestamp - origin - from) * rate);
    sample.close();
    let skip = 0;
    if (Math.abs(at - sent) > 0.04 * rate) {
      if (at > sent) {
        if (silence.length < rate) silence = new Float32Array(rate);
        for (let gap = Math.min(at - sent, MAX_GAP * rate); gap > 0; gap -= rate) {
          listener.push(resampler.push(silence.subarray(0, Math.min(gap, rate))));
        }
        sent = at;
      } else skip = Math.min(n, sent - at);
    }
    const until = Math.min(n, Math.round((to - from) * rate) - sent + skip);
    if (until > skip) {
      listener.push(resampler.push(mono.subarray(skip, until)));
      sent += until - skip;
    }
  }
  if (resampler) listener.push(resampler.finish());
}

async function indexAudio(file: Blob, allowMp3InMp4: boolean, allowAacInMp4: boolean) {
  using input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  if (!(await input.canRead())) return post({ type: "indexed", mode: "keep" });
  const format = await input.getFormat();
  const isMp3 = format instanceof Mp3InputFormat;
  const isAdts = format instanceof AdtsInputFormat;
  if (!isMp3 && !isAdts) return post({ type: "indexed", mode: "keep" });
  if ((isMp3 && !allowMp3InMp4) || (isAdts && !allowAacInMp4)) return post({ type: "indexed", mode: "wav" });

  try {
    const target = new BufferTarget();
    const output = new Output({ format: new Mp4OutputFormat({ fastStart: false }), target });
    const conversion = await Conversion.init({ input, output });
    if (!conversion.isValid) return post({ type: "indexed", mode: "wav" });
    await conversion.execute();
    if (!target.buffer) return post({ type: "indexed", mode: "wav" });
    post({ type: "indexed", mode: "mp4", buffer: target.buffer }, [target.buffer]);
  } catch {
    post({ type: "indexed", mode: "wav" });
  }
}

let vadListener: Promise<Listener> | undefined;
let plainListener: Listener | undefined;

function getListener(withVad: boolean, wasm?: WebAssembly.Module, vadModel?: Uint8Array): Promise<Listener> {
  if (!withVad) return Promise.resolve((plainListener ??= new Listener(null)));
  vadListener ??= Promise.all([
    wasm ? Engine.create(wasm) : loadEngine().then(Engine.create),
    vadModel ? Promise.resolve(vadModel) : loadModel("vad"),
  ]).then(([engine, vad]) => new Listener(engine.loadVad(vad)));
  return vadListener;
}

addEventListener("message", async ({ data }: MessageEvent<MediaRequest>) => {
  try {
    if (data.type === "index") {
      await indexAudio(data.file, data.allowMp3InMp4, data.allowAacInMp4);
      return;
    }
    const listen = await getListener(data.vad ?? true, data.wasm, data.vadModel);
    if (data.type === "file") await readFile(data.file, listen, data.from ?? 0, data.to ?? Infinity);
    else {
      listen.push(data.samples);
      if (!data.last) return;
    }
    listen.send();
    post({ type: "done" });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    post({ type: "error", reason: error instanceof Failure ? error.reason : "other", message });
  }
});
