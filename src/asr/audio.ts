import type { RawWord } from "../engine/wasm.ts";
import { SAMPLE_RATE, VAD_CHUNK } from "../engine/wasm.ts";
import { SPEECH_STEP } from "../pipeline/second-look.ts";
import { plain } from "../pipeline/text.ts";
import type { HypWord, Word } from "../pipeline/types.ts";

// Low-quality recordings — heavy mosque reverb, distant microphones, narrowband compression, background noise, and
// melodic murottal recitation — often fool Silero VAD into reporting silence even when the voice is clearly audible.
// Measuring speech-band energy and syllable-rate modulation lets the pipeline tell real voice from silence or steady
// noise, cut blocks at acoustic valleys instead of mid-word, and boost very quiet audio before recognition.

/** First-order bandpass bounds covering the core speech formants while rejecting DC, 50/60 Hz hum, and high hiss (Hz). */
const BAND_LOW = 180;
const BAND_HIGH = 3600;
const HP_ALPHA = Math.exp((-2 * Math.PI * BAND_LOW) / SAMPLE_RATE);
const LP_ALPHA = 1 - Math.exp((-2 * Math.PI * BAND_HIGH) / SAMPLE_RATE);

/** Minimum speech-band RMS (~-72 dBFS) and 256 ms modulation (dB) to count as modulated voice rather than noise. */
const MIN_VOICE_RMS = 0.00025;
const MIN_MOD_DB = 1.8;
/** Lag (~256 ms) and smoothing half-window (~0.77 s each side) for syllable-rate envelope modulation. */
const MOD_LAG = 8;
const MOD_HALF = 24;
/** Cap per-frame dB jumps so a single click or silence-to-noise splice cannot trigger the modulation detector. */
const MAX_MOD_STEP = 6;

/** Minimum seconds of modulated voice activity before a low-VAD block is treated as containing speech. */
const MIN_VOICE_SECONDS = 0.4;
/** Minimum seconds of Silero VAD > 0.5 matching `hasSpeech`. */
const MIN_VAD_SECONDS = 0.25;
/** Below this ratio of Silero VAD (> 0.35) to modulated voice, Silero VAD is unreliable and direct decode is used. */
const MIN_VAD_COVERAGE = 0.35;
const MIN_COVERAGE_SECONDS = 1.5;

/** Target bounds for single-pass `decode` chunks (s), safely within TinyASR's ~30 s window. */
export const DECODE_MIN = 12;
export const DECODE_MAX = 25;
/** Overlap added around non-terminal decode cuts so a word straddling a valley is never chopped in half (s). */
export const DECODE_PAD = 1.2;

/** Quiet-audio normalization bounds: boosts genuinely quiet modulated audio while ignoring isolated clicks and flat noise. */
const QUIET_RMS_MIN = 0.0002;
const QUIET_RMS_MAX = 0.06;
const QUIET_DYNAMIC_MIN = 1.5;
const TARGET_RMS = 0.14;
const MAX_GAIN = 50;
const MAX_SAMPLE = 0.98;

/** Streaming speech-band RMS meter aligned 1:1 with Silero VAD's 512-sample (32 ms) frames. */
export class BandMeter {
  private hpY = 0;
  private hpX = 0;
  private lpY = 0;

  push(pcm: Int16Array | Float32Array): Float32Array {
    const inv = pcm instanceof Int16Array ? 1 / 32768 : 1;
    const frames = Math.ceil(pcm.length / VAD_CHUNK);
    const out = new Float32Array(frames);
    let { hpY, hpX, lpY } = this;
    for (let f = 0; f < frames; f++) {
      const a = f * VAD_CHUNK;
      const b = Math.min(pcm.length, a + VAD_CHUNK);
      let sum = 0;
      for (let i = a; i < b; i++) {
        const x = pcm[i] * inv;
        hpY = HP_ALPHA * (hpY + x - hpX);
        hpX = x;
        lpY += LP_ALPHA * (hpY - lpY);
        sum += lpY * lpY;
      }
      out[f] = Math.sqrt(sum / Math.max(1, b - a));
    }
    this.hpY = hpY;
    this.hpX = hpX;
    this.lpY = lpY;
    return out;
  }
}

/** One-shot speech-band RMS per 32 ms frame. */
export const speechBandEnergy = (pcm: Int16Array | Float32Array): Float32Array => new BandMeter().push(pcm);

/**
 * Per-frame modulated voice mask (1: voice-like activity, 0: silence or steady noise) for energy[from..to).
 * Real speech and melodic recitation fluctuate several dB at syllable rate even under heavy reverb, noise, or -50 dB
 * attenuation, whereas silence, hiss, white noise, low rumble, AC hum, constant tones, and isolated clicks do not.
 */
export function acousticVoice(energy: ArrayLike<number>, from = 0, to = energy.length): Uint8Array {
  const n = Math.max(0, to - from);
  const active = new Uint8Array(n);
  if (n < 2) return active;
  const lag = Math.min(MOD_LAG, Math.max(1, n >> 1));
  const db = new Float32Array(n);
  for (let i = 0; i < n; i++) db[i] = 20 * Math.log10(energy[from + i] + 1e-6);
  const pref = new Float32Array(n + 1);
  for (let i = 0; i < n; i++) {
    const step = Math.abs(db[Math.min(n - 1, i + lag)] - db[i]);
    pref[i + 1] = pref[i] + (step < MAX_MOD_STEP ? step : MAX_MOD_STEP);
  }
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i - MOD_HALF);
    const b = Math.min(n, i + MOD_HALF);
    if (energy[from + i] > MIN_VOICE_RMS && (pref[b] - pref[a]) / (b - a) > MIN_MOD_DB) active[i] = 1;
  }
  return active;
}

export interface BlockActivity {
  /** Neither Silero VAD nor modulated speech-band energy hears anything worth transcribing. */
  skip: boolean;
  /** Decode directly without TinyASR's internal VAD compressor (murottal, or low-quality audio where VAD collapsed). */
  direct: boolean;
  /** Per-frame modulated voice mask for [from, to), aligned with `speech.slice(from, to)`. */
  voice: Uint8Array;
}

/** Decides whether a block is silent, needs VAD-free direct decoding, or can use standard VAD-based transcription. */
export function blockActivity(
  speech: ArrayLike<number>,
  energy: ArrayLike<number>,
  from: number,
  to: number,
  recited: boolean,
): BlockActivity {
  const voice = acousticVoice(energy, from, to);
  let vadStrong = 0;
  let vadSoft = 0;
  let voiceFrames = 0;
  for (let i = from; i < to; i++) {
    const p = speech[i] ?? 0;
    if (p > 0.5) vadStrong++;
    if (p > 0.35) vadSoft++;
    voiceFrames += voice[i - from];
  }
  const hasVad = vadStrong * SPEECH_STEP > MIN_VAD_SECONDS;
  const hasVoice = voiceFrames * SPEECH_STEP > MIN_VOICE_SECONDS;
  if (!hasVad && !hasVoice) return { skip: true, direct: false, voice };
  if (recited) return { skip: false, direct: true, voice };
  const vadCollapsed =
    hasVoice && (!hasVad || (voiceFrames * SPEECH_STEP >= MIN_COVERAGE_SECONDS && vadSoft / voiceFrames < MIN_VAD_COVERAGE));
  return { skip: false, direct: vadCollapsed, voice };
}

/**
 * Finds the quietest acoustic valley in [lo, hi) (frame indices) using ~350 ms smoothed speech-band energy weighted by
 * Silero VAD. Cuts cleanly at breaths and verse pauses even when reverb fills the silence or VAD stays near zero.
 */
export function findValley(energy: ArrayLike<number>, speech: ArrayLike<number>, lo: number, hi: number): number {
  const start = Math.max(0, lo);
  const end = Math.min(energy.length, hi);
  if (end <= start) return start;
  const half = 5;
  let best = Math.floor((start + end) / 2);
  let bestScore = Infinity;
  let runStart = -1;
  let runLen = 0;
  let bestRunCenter = best;
  let bestRunLen = 0;
  for (let i = start; i < end; i++) {
    const a = Math.max(start, i - half);
    const b = Math.min(end, i + half + 1);
    let e = 0;
    let v = 0;
    for (let k = a; k < b; k++) {
      e += energy[k];
      v += speech[k] ?? 0;
    }
    const count = b - a;
    const score = (e / count) * (1 + 2 * (v / count));
    if (score < bestScore - 1e-6) {
      bestScore = score;
      best = i;
      runStart = i;
      runLen = 1;
      bestRunCenter = i;
      bestRunLen = 1;
    } else if (score <= bestScore + 1e-6) {
      if (runStart < 0) {
        runStart = i;
        runLen = 1;
      } else runLen++;
      if (runLen > bestRunLen) {
        bestRunLen = runLen;
        bestRunCenter = runStart + (runLen >> 1);
      }
    } else {
      runStart = -1;
      runLen = 0;
    }
  }
  return bestRunLen > 1 ? bestRunCenter : best;
}

/**
 * Splits [from, to) (32 ms frame indices) into balanced <= DECODE_MAX chunks at acoustic valleys so each piece fits
 * comfortably inside TinyASR's single-span `decode` window without leaving tiny trailing slivers.
 */
export function planDecodeChunks(
  energy: ArrayLike<number>,
  speech: ArrayLike<number>,
  from: number,
  to: number,
  minSeconds = DECODE_MIN,
  maxSeconds = DECODE_MAX,
): number[] {
  const minFrames = Math.round(minSeconds / SPEECH_STEP);
  const maxFrames = Math.round(maxSeconds / SPEECH_STEP);
  const cuts = [from];
  let pos = from;
  while (to - pos > maxFrames) {
    const remaining = to - pos;
    const lo = remaining <= 2 * maxFrames ? Math.max(pos + minFrames, to - maxFrames) : pos + minFrames;
    const hi = remaining <= 2 * maxFrames ? Math.min(pos + maxFrames, to - minFrames) : pos + maxFrames;
    const cut = hi > lo ? findValley(energy, speech, lo, hi) : Math.min(to, pos + maxFrames);
    cuts.push(cut);
    pos = cut;
  }
  cuts.push(to);
  return cuts;
}

/** Whether `next` duplicates `prev` across an overlapping decode seam rather than being a genuine repeated word. */
function isSeamDuplicate(prev: Pick<Word, "text" | "start" | "end">, next: Pick<Word, "text" | "start" | "end">): boolean {
  if (next.start - prev.start >= 0.6) return false;
  const a = plain(prev.text);
  const b = plain(next.text);
  if (!a || !b) return false;
  if (a === b) return true;
  // Overlapping edge fragments of the same word (e.g. a stem and its inflected form heard across a cut).
  return next.start < prev.end + 0.15 && Math.min(a.length, b.length) >= 2 && (a.includes(b) || b.includes(a));
}

export interface StitchOptions {
  /** Clip words before cuts[0] (when the first chunk was padded left into a previous block). */
  clipStart?: boolean;
  /** Clip words at or after cuts[cuts.length - 1] (when the last chunk was padded right into the next block). */
  clipEnd?: boolean;
}

/**
 * Merges words decoded from adjacent (possibly overlapping) chunks split at `cuts` (seconds). Each chunk owns words
 * whose midpoint lies inside its nominal [cuts[c], cuts[c + 1]) span, and duplicate seam words are collapsed.
 */
export function stitchWords<T extends HypWord | RawWord>(
  chunks: readonly (readonly T[])[],
  cuts: readonly number[],
  { clipStart = false, clipEnd = false }: StitchOptions = {},
): T[] {
  const out: T[] = [];
  for (let c = 0; c < chunks.length; c++) {
    const lo = c === 0 && !clipStart ? -Infinity : cuts[c];
    const hi = c === chunks.length - 1 && !clipEnd ? Infinity : cuts[c + 1];
    for (const w of chunks[c]) {
      const mid = (w.start + w.end) / 2;
      if (mid < lo || mid >= hi) continue;
      const prev = out.at(-1);
      if (prev && isSeamDuplicate(prev, w)) {
        if (w.conf > prev.conf) out[out.length - 1] = w;
        continue;
      }
      out.push(w);
    }
  }
  return out;
}

/** Drops a leading word of `block` if it duplicates the trailing word of `before` across an overlapping block seam. */
export function dropSeamDuplicate<T extends Pick<Word, "text" | "start" | "end">>(before: readonly T[], block: T[]): T[] {
  const prev = before.at(-1);
  if (!prev || block.length === 0) return block;
  let skip = 0;
  while (skip < block.length && isSeamDuplicate(prev, block[skip])) skip++;
  return skip > 0 ? block.slice(skip) : block;
}

/** Stretches inside [from, to) where modulated voice is audible for at least `minSeconds` yet `words` contains nothing. */
export function unheardVoiceGaps(
  words: readonly Pick<Word, "start" | "end">[],
  voice: Uint8Array,
  from: number,
  to: number,
  minSeconds = 1.4,
): { start: number; end: number }[] {
  const n = voice.length;
  if (n === 0) return [];
  const covered = new Uint8Array(n);
  const frameAt = (t: number) => Math.max(0, Math.min(n, Math.round((t - from) / SPEECH_STEP)));
  for (const w of words) {
    // Words are slightly longer than their timestamps say; pad around each heard word so normal word gaps aren't flagged.
    const a = frameAt(w.start - 0.35);
    const b = frameAt(w.end + 0.55);
    covered.fill(1, a, b);
  }
  const gaps: { start: number; end: number }[] = [];
  const minFrames = Math.ceil(minSeconds / SPEECH_STEP);
  const maxFrames = Math.floor(DECODE_MAX / SPEECH_STEP);
  const mergeFrames = Math.round(0.6 / SPEECH_STEP);
  let start = -1;
  let lastVoice = -1;
  let voiceCount = 0;
  const flush = () => {
    if (start >= 0 && voiceCount >= minFrames) {
      const a = Math.max(from, from + start * SPEECH_STEP - 0.2);
      const b = Math.min(to, from + (lastVoice + 1) * SPEECH_STEP + 0.2);
      if (b > a) gaps.push({ start: a, end: b });
    }
    start = lastVoice = -1;
    voiceCount = 0;
  };
  for (let i = 0; i < n; i++) {
    if (covered[i]) {
      flush();
      continue;
    }
    if (voice[i]) {
      if (start >= 0 && (i - lastVoice > mergeFrames || i - start >= maxFrames)) flush();
      if (start < 0) start = i;
      lastVoice = i;
      voiceCount++;
    }
  }
  flush();
  return gaps;
}

/**
 * Converts 16 kHz Int16 PCM to Float32, removes DC offset, and normalizes very quiet modulated recordings into the
 * acoustic model's healthy level range. Leaves normal-volume audio and flat room noise untouched.
 * Reuses `scratch` when large enough to avoid allocations in hot worker loops.
 */
export function conditionAudio(pcm: Int16Array, scratch?: Float32Array): Float32Array {
  const n = pcm.length;
  const out = scratch && scratch.length >= n ? scratch.subarray(0, n) : new Float32Array(n);
  if (n === 0) return out;
  const inv = 1 / 32768;
  let sum = 0;
  for (let i = 0; i < n; i++) sum += out[i] = pcm[i] * inv;
  const mean = sum / n;
  const removeDc = Math.abs(mean) > 1e-4;

  const frames = Math.floor(n / VAD_CHUNK);
  const rms = frames > 0 ? new Float32Array(frames) : null;
  for (let f = 0; f < frames; f++) {
    let s = 0;
    const base = f * VAD_CHUNK;
    for (let i = 0; i < VAD_CHUNK; i++) {
      const v = removeDc ? (out[base + i] -= mean) : out[base + i];
      s += v * v;
    }
    (rms as Float32Array)[f] = Math.sqrt(s / VAD_CHUNK);
  }
  if (removeDc) {
    for (let i = frames * VAD_CHUNK; i < n; i++) out[i] -= mean;
  }

  if (rms) {
    rms.sort();
    const p10 = rms[Math.floor(0.1 * frames)];
    const p99 = rms[Math.min(frames - 1, Math.floor(0.99 * frames))];
    if (p99 > QUIET_RMS_MIN && p99 < QUIET_RMS_MAX && p99 / (p10 + 1e-7) >= QUIET_DYNAMIC_MIN) {
      const gain = Math.min(TARGET_RMS / p99, MAX_GAIN);
      if (gain > 1.2) {
        for (let i = 0; i < n; i++) {
          const scaled = out[i] * gain;
          out[i] = scaled > MAX_SAMPLE ? MAX_SAMPLE : scaled < -MAX_SAMPLE ? -MAX_SAMPLE : scaled;
        }
      }
    }
  }
  return out;
}
