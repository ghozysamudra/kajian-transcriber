import { AudioSample, AudioSampleSink, type AudioSampleSource, type InputAudioTrack } from "mediabunny";
import { Convolver } from "../media/convolve.ts";
import { answerOf, type Effect, levelsOf } from "../media/effect.ts";
import { Resampler } from "../media/resample.ts";
import type { Stretch } from "../pipeline/types.ts";
import type { SeenLayer } from "./compose.ts";
import { FADE, fade, type Writer } from "./splice.ts";

// The sound of a recording together with that of the videos on it, and as it's heard with an effect.

/** A stretch of a track, and when it's heard in what is saved (s). */
export interface Piece extends Stretch {
  at: number;
}

export interface Voice {
  track: InputAudioTrack;
  pieces: Piece[];
  /** From 0 to 1. */
  volume: number;
  /** It sounds as if it was made in a studio or a mosque. */
  effect?: Effect;
}

export const MIX = { numberOfChannels: 2, sampleRate: 48_000 };
/** How much is mixed at a time (samples). Twice that is a power of four, for the `Convolver`. */
const BLOCK = 8192;
/** At the end of what is saved, the answer of a room is over after this time, and not in the middle of it (s). */
const ENDING = 0.4;
/** Sound that is this far from where it should be has a gap before it, or something is missing (s). */
const APART = 0.01;

/** The stretches of the recording that are saved, one after the other. */
export function piecesOfParts(parts: readonly Stretch[]): Piece[] {
  let at = 0;
  return parts.map(({ start, end }) => {
    const piece = { at, start, end };
    at += end - start;
    return piece;
  });
}

/** What is heard of a video between two times of what comes out. */
export function piecesOfLayer({ shown, duration = 0, loop }: Pick<SeenLayer, "shown" | "duration" | "loop">, from: number, to: number): Piece[] {
  const pieces: Piece[] = [];
  const last = Math.min(to, shown.end);
  for (let k = 0; duration > 0 && shown.start + k * duration < last && (loop || k === 0); k++) {
    const begins = shown.start + k * duration;
    const [start, end] = [Math.max(from, begins), Math.min(last, begins + duration)];
    if (end > start) pieces.push({ at: start - from, start: start - begins, end: end - begins });
  }
  return pieces;
}

type Ears = [left: Float32Array, right: Float32Array];

/** Any number of channels for two ears, as browsers do it: what is in the middle or behind is a little softer. */
export function toEars(channels: Float32Array[]): Ears {
  const [left, right = left] = channels;
  if (channels.length < 3) return [left.slice(), right.slice()];
  const middle = channels.length === 4 ? [] : [channels[2]];
  const behind = channels.length > 3 ? channels.slice(-2) : [];
  return [left, right].map((own, side) => {
    const more = [...middle, ...behind.slice(side, side + 1)];
    return own.map((value, i) => more.reduce((sum, channel) => sum + channel[i] * Math.SQRT1_2, value));
  }) as Ears;
}

interface Heard {
  /** Its first sample in what is saved. */
  at: number;
  ears: Ears;
}

/** All that a voice has to say, in order. */
async function* listen({ track, pieces, volume }: Voice): AsyncGenerator<Heard, void> {
  const sink = new AudioSampleSink(track);
  for (const { at, start, end } of pieces) {
    /** Sound that goes on without a gap. */
    let run: { tools: Resampler[]; rate: number; from: number; heard: number; next: number } | null = null;
    const finish = function* (): Generator<Heard, void> {
      if (!run) return;
      const ears = run.tools.map((tool) => tool.finish().slice()) as Ears;
      if (ears[0].length > 0) yield { at: run.next, ears };
      run = null;
    };
    for await (const sample of sink.samples(start, end)) {
      using sound = sample;
      const { sampleRate: rate, timestamp, numberOfChannels } = sound;
      const offset = Math.max(0, Math.round((start - timestamp) * rate));
      const count = Math.min(sound.numberOfFrames, Math.round((end - timestamp) * rate)) - offset;
      if (count <= 0) continue;
      const into = Math.max(0, timestamp + offset / rate - start);
      if (run && (run.rate !== rate || Math.abs(run.from + run.heard / rate - into) > APART)) yield* finish();
      run ??= { tools: [0, 1].map(() => new Resampler(rate, MIX.sampleRate)), rate, from: into, heard: 0, next: Math.round((at + into) * MIX.sampleRate) };
      const channels = Array.from({ length: numberOfChannels }, (_, planeIndex) => {
        const data = new Float32Array(count);
        sound.copyTo(data, { planeIndex, format: "f32-planar", frameOffset: offset, frameCount: count });
        return data;
      });
      const [left, right] = toEars(channels).map((ear, i) => {
        fade(ear, 1, Math.round(into * rate), Math.round((end - start) * rate), FADE * rate);
        return (run as NonNullable<typeof run>).tools[i].push(ear.map((value) => value * volume)).slice();
      });
      run.heard += count;
      if (left.length > 0) yield { at: run.next, ears: [left, right] };
      run.next += left.length;
    }
    yield* finish();
  }
}

/** Adds sound to a block for both ears (one sample of each in turn); `at`: where it starts in it, also before or after it. */
export function addTo(block: Float32Array, [left, right]: Ears, at: number) {
  const size = block.length / 2;
  for (let i = Math.max(0, -at); i < left.length && at + i < size; i++) {
    block[2 * (at + i)] += left[i];
    block[2 * (at + i) + 1] += right[i];
  }
}

/** Puts a voice in a room: adds it to a block, and with it what the room answers. `left`: how many samples come from here to the end. */
export function roomFor({ kind, amount }: Effect): ((voice: Float32Array, block: Float32Array, left: number) => void) | null {
  if (kind === "none" || amount <= 0) return null;
  const levels = levelsOf({ kind, amount });
  const convolver = new Convolver(answerOf(kind, MIX.sampleRate), BLOCK);
  return (voice, block, left) => {
    const ears = convolver.next(Float32Array.from({ length: voice.length / 2 }, (_, i) => (voice[2 * i] + voice[2 * i + 1]) / 2));
    for (let i = 0; i < voice.length; i++) {
      const going = Math.min(1, (left - (i >> 1)) / (ENDING * MIX.sampleRate));
      block[i] += voice[i] * levels.voice + ears[i & 1][i >> 1] * levels.answer * going;
    }
  };
}

/** Writes all voices as one. */
export async function* writeMix(voices: readonly Voice[], length: number, out: AudioSampleSource): Writer {
  const { numberOfChannels, sampleRate } = MIX;
  const total = Math.round(length * sampleRate);
  const speakers = voices.map((voice) => ({ run: listen(voice), heard: null as Heard | null, room: voice.effect ? roomFor(voice.effect) : null }));
  try {
    for (let from = 0; from < total; from += BLOCK) {
      const size = Math.min(BLOCK, total - from);
      const data = new Float32Array(size * numberOfChannels);
      for (const speaker of speakers) {
        const own = speaker.room ? new Float32Array(data.length) : data;
        for (;;) {
          speaker.heard ??= (await speaker.run.next()).value ?? null;
          if (!speaker.heard || speaker.heard.at >= from + size) break;
          const { at, ears } = speaker.heard;
          addTo(own, ears, at - from);
          if (at + ears[0].length > from + size) break;
          speaker.heard = null;
        }
        speaker.room?.(own, data, total - from);
      }
      for (let i = 0; i < data.length; i++) data[i] = Math.min(1, Math.max(-1, data[i]));
      using sample = new AudioSample({ data, format: "f32", numberOfChannels, sampleRate, timestamp: from / sampleRate });
      await out.add(sample);
      yield (from + size) / sampleRate;
    }
  } finally {
    await Promise.allSettled(speakers.map(({ run }) => run.return()));
  }
}
