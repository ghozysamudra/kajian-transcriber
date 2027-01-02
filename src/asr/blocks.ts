import { SPEECH_STEP } from "../pipeline/second-look.ts";
import { findValley } from "./audio.ts";

/** A recording is transcribed in blocks of about a minute, cut at pauses: results come in as it goes on. */
const SHORTEST = 45;
const LONGEST = 75;
const QUIET = 0.35;

export interface BlockEndOptions {
  /** Per-32ms speech-band RMS aligned with `speech`, used to cut at acoustic valleys when VAD collapses or in murottal. */
  energy?: ArrayLike<number>;
  /** Always cut at the quietest energy+VAD valley (and balance the last split), rather than trusting VAD pauses alone. */
  preferValley?: boolean;
  /** Extra audio to wait for beyond `longest` before cutting (s), so an overlap pad is already decoded. */
  headroom?: number;
}

/**
 * Where the block that starts at value `from` of the speech probabilities ends; null: cannot be said before more of the
 * recording is known.
 */
export function blockEnd(
  speech: ArrayLike<number>,
  from: number,
  known: number,
  final: boolean,
  shortest = SHORTEST,
  longest = LONGEST,
  { energy, preferValley = false, headroom = 0 }: BlockEndOptions = {},
): number | null {
  const frames = (seconds: number) => Math.round(seconds / SPEECH_STEP);
  if (final && known - from <= frames(longest)) return known;
  if (!final && known - from < frames(longest + headroom)) return null;

  let lo = from + frames(shortest);
  let hi = from + frames(longest);
  if (final && preferValley && known - from <= frames(2 * longest)) {
    lo = Math.max(lo, known - frames(longest));
    hi = Math.min(hi, known - frames(shortest));
    if (hi <= lo) return Math.min(known, from + frames(longest));
  }

  if (energy && energy.length >= hi) {
    let hasActiveVad = false;
    if (!preferValley) {
      for (let i = lo; i < hi; i++) {
        if (speech[i] >= QUIET) {
          hasActiveVad = true;
          break;
        }
      }
    }
    if (preferValley || !hasActiveVad) return findValley(energy, speech, lo, hi);
  }

  // the longest pause in the window, or at least its quietest moment
  let [cut, best] = [hi, -Infinity];
  let run = 0;
  for (let i = lo; i < hi; i++) {
    run = speech[i] < QUIET ? run + 1 : 0;
    const score = run > 0 ? run * SPEECH_STEP : -speech[i];
    if (score > best) [cut, best] = [run > 0 ? i - Math.floor(run / 2) : i, score];
    if (run * SPEECH_STEP > 2) break;
  }
  return cut;
}

/** Whether anybody speaks in this part. */
export function hasSpeech(speech: ArrayLike<number>, from: number, to: number): boolean {
  let frames = 0;
  for (let i = from; i < to; i++) if (speech[i] > 0.5) frames++;
  return frames * SPEECH_STEP > 0.25;
}
