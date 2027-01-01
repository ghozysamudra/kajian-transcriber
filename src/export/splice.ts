import {
  type AudioCodec,
  type AudioEncodingConfig,
  AudioSample,
  AudioSampleSink,
  AudioSampleSource,
  type CanvasSource,
  type Conversion,
  getFirstEncodableAudioCodec,
  type InputAudioTrack,
  type InputVideoTrack,
  QUALITY_HIGH,
  type VideoSample,
  VideoSampleSink,
} from "mediabunny";
import type { Stretch } from "../pipeline/types.ts";

// Mediabunny can take one stretch out of a file. Where parts in the middle were cut away, the rest is put together here:
// picture and sound are read part by part, and get the times of what comes out.

/** Writes a track, and tells after each piece how far it is (s). */
export type Writer = AsyncGenerator<number, void>;

/** So that a cut can't be heard as a click, the sound comes and goes in this time (s). */
export const FADE = 0.005;
/** A picture that would be seen for less than this is left out (s). */
export const BLINK = 1e-3;

/** Whether a picture is the first of its slot, when there are to be no more than `rate` a second. */
export function pacer(rate: number | undefined): (time: number) => boolean {
  let last = -1;
  return (time) => {
    if (!rate) return true;
    // A quarter more: pictures at 60 a second are not exactly on the edge of a slot.
    const slot = Math.floor(time * rate + 0.25);
    if (slot === last) return false;
    last = slot;
    return true;
  };
}

/** Writes the pictures of these parts of the file. `draw` puts one on the canvas, for a time of what comes out. */
export async function* writePictures(
  track: InputVideoTrack,
  parts: readonly Stretch[],
  out: CanvasSource,
  draw: (sample: VideoSample, time: number) => void,
  rate?: number,
): Writer {
  const sink = new VideoSampleSink(track);
  let at = 0;
  for (const { start, end } of parts) {
    const isDue = pacer(rate);
    let isFirst = true;
    // The first one is what is seen at `start`, though it may have appeared earlier.
    for await (const sample of sink.samples(start, end)) {
      using picture = sample;
      const from = Math.max(0, picture.timestamp - start);
      const left = end - start - from;
      if (left < BLINK || !isDue(from)) continue;
      draw(picture, at + from);
      await out.add(at + from, Math.min(left, picture.duration || left), { keyFrame: isFirst });
      isFirst = false;
      yield at + from;
    }
    at += end - start;
  }
}

/** Makes the sound softer where a part of `length` samples starts and ends. `data` starts `at` samples into it. */
export function fade(data: Float32Array, channels: number, at: number, length: number, ramp: number) {
  const frames = data.length / channels;
  for (let i = 0; i < frames; i++) {
    const loud = Math.min(1, (at + i + 0.5) / ramp, (length - at - i - 0.5) / ramp);
    if (loud < 1) for (let c = 0; c < channels; c++) data[i * channels + c] *= Math.max(0, loud);
  }
}

/** Writes the sound of these parts of the file, to the sample. */
export async function* writeSound(track: InputAudioTrack, parts: readonly Stretch[], out: AudioSampleSource): Writer {
  const sink = new AudioSampleSink(track);
  let at = 0;
  for (const { start, end } of parts) {
    for await (const sample of sink.samples(start, end)) {
      using sound = sample;
      const { sampleRate, numberOfChannels, timestamp } = sound;
      const from = Math.max(0, Math.round((start - timestamp) * sampleRate));
      const to = Math.min(sound.numberOfFrames, Math.round((end - timestamp) * sampleRate));
      if (to <= from) continue;
      const data = new Float32Array((to - from) * numberOfChannels);
      sound.copyTo(data, { planeIndex: 0, format: "f32", frameOffset: from, frameCount: to - from });
      const into = Math.max(0, timestamp + from / sampleRate - start);
      fade(data, numberOfChannels, Math.round(into * sampleRate), Math.round((end - start) * sampleRate), FADE * sampleRate);
      using piece = new AudioSample({ data, format: "f32", numberOfChannels, sampleRate, timestamp: at + into });
      await out.add(piece);
      yield at + into;
    }
    at += end - start;
  }
}

/** How much sound is copied at a time (s). */
const COPIED = 5;

/** Copies the sound of a file beside the pictures, a little at a time. All at once, it would have to wait for them in memory. */
export async function* writeCopy(copy: Pick<Conversion, "execute">, length: number): Writer {
  for (let until = COPIED; until < length; until += COPIED) {
    await copy.execute({ until });
    yield until;
  }
  await copy.execute();
}

/** How sound is written: as AAC wherever this browser can, since it plays everywhere. */
export async function soundConfig(own: { numberOfChannels: number; sampleRate: number }, codecs: readonly AudioCodec[]): Promise<AudioEncodingConfig> {
  const usual = { numberOfChannels: Math.min(2, own.numberOfChannels), sampleRate: 48_000 };
  for (const wanted of [["aac"], codecs] as AudioCodec[][]) {
    for (const transform of [own, usual]) {
      const codec = await getFirstEncodableAudioCodec(wanted, { ...transform, quality: QUALITY_HIGH });
      if (codec) return { codec, quality: QUALITY_HIGH, transform };
    }
  }
  throw new Error("This browser has no audio encoder available.");
}

/** Runs writers side by side, always the one that is furthest behind, so that little has to be kept until it's saved. */
export async function together(writers: { run: Writer; close: () => void }[], signal: AbortSignal, onTime: (time: number) => void) {
  const open = writers.map((writer) => ({ ...writer, time: 0 }));
  try {
    while (open.length > 0) {
      signal.throwIfAborted();
      const behind = open.reduce((a, b) => (b.time < a.time ? b : a));
      const { done, value } = await behind.run.next();
      if (done) {
        behind.close();
        open.splice(open.indexOf(behind), 1);
      } else {
        behind.time = value;
        onTime(Math.min(...open.map((writer) => writer.time)));
      }
    }
  } finally {
    await Promise.allSettled(writers.map(({ run }) => run.return()));
  }
}
