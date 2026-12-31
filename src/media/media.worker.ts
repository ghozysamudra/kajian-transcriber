import { ALL_FORMATS, BlobSource, Input, type InputAudioTrack, AudioSampleSink } from "mediabunny";
import { Engine, SAMPLE_RATE, VAD_CHUNK, type VoiceActivity } from "../engine/wasm.ts";
import { loadEngine, loadModel } from "../models/models.ts";
import { Resampler } from "./resample.ts";

// Reads the sound of an audio or video file as 16 kHz mono, together with where somebody speaks. Only the parts of the
// file that are needed are in memory, so the size of a video does not matter.

export type MediaRequest =
  | { type: "file"; file: Blob; from?: number; to?: number }
  /** Sound that was decoded elsewhere, at 16 kHz. */
  | { type: "samples"; samples: Float32Array; last: boolean };

export interface MediaInfo {
  /** Seconds. */
  duration: number;
  /** Size of the picture, if there is one. */
  picture?: { width: number; height: number };
}

export type MediaReply =
  | { type: "info"; info: MediaInfo }
  /** The next piece of the sound, and P(speech) for every 32 ms of it. */
  | { type: "audio"; pcm: Int16Array<ArrayBuffer>; speech: Float32Array<ArrayBuffer> }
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
  private readonly vad: VoiceActivity;
  private readonly piece = new Float32Array(PIECE * SAMPLE_RATE);
  private filled = 0;

  constructor(vad: VoiceActivity) {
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
    const whole = Math.ceil(this.filled / VAD_CHUNK) * VAD_CHUNK;
    this.piece.fill(0, this.filled, whole);
    const speech = this.vad.run(this.piece.subarray(0, whole)) as Float32Array<ArrayBuffer>;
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
    mono.fill(0, 0, n);
    for (let c = 0; c < channels; c++) {
      sample.copyTo(plane.subarray(0, n), { planeIndex: c, format: "f32-planar" });
      for (let i = 0; i < n; i++) mono[i] += plane[i] / channels;
    }
    // Stay in step with the picture where the file has gaps or overlaps.
    const at = Math.round((sample.timestamp - origin - from) * rate);
    sample.close();
    let skip = 0;
    if (Math.abs(at - sent) > 0.04 * rate) {
      if (at > sent) {
        for (let gap = Math.min(at - sent, MAX_GAP * rate); gap > 0; gap -= rate) {
          listener.push(resampler.push(new Float32Array(Math.min(gap, rate))));
        }
        sent = at;
      } else skip = Math.min(n, sent - at);
    }
    const until = Math.min(n, Math.round((to - from) * rate) - sent + skip);
    if (until > skip) {
      listener.push(resampler.push(mono.slice(skip, until)));
      sent += until - skip;
    }
  }
  if (resampler) listener.push(resampler.finish());
}

const listener = (async () => {
  const [engine, vad] = await Promise.all([loadEngine().then(Engine.create), loadModel("vad")]);
  return new Listener(engine.loadVad(vad));
})();
listener.catch(() => {});

addEventListener("message", async ({ data }: MessageEvent<MediaRequest>) => {
  try {
    const listen = await listener;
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
