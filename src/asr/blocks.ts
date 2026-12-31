import { SPEECH_STEP } from "../pipeline/second-look.ts";

/** A recording is transcribed in blocks of about a minute, cut at pauses: results come in as it goes on. */
const SHORTEST = 45;
const LONGEST = 75;
const QUIET = 0.35;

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
): number | null {
  const frames = (seconds: number) => Math.round(seconds / SPEECH_STEP);
  if (final && known - from <= frames(longest)) return known;
  if (known - from < frames(longest)) return null;

  // the longest pause in the window, or at least its quietest moment
  let [cut, best] = [from + frames(longest), -Infinity];
  let run = 0;
  for (let i = from + frames(shortest); i < from + frames(longest); i++) {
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
