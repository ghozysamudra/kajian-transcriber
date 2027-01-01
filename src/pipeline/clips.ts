import { PEAKS_PER_SECOND } from "./recitation.ts";
import { refolded, unfolded } from "./repeats.ts";
import { isReference } from "./text.ts";
import type { Stretch, Word } from "./types.ts";

// A recording is cut without changing its file: a list says which parts of it are kept. These are played and saved one
// after the other. Everything that is shown has the times of what comes out; only what reads the file needs its own.

/** A part of the file that is kept (s). They are in order. Where two of them touch, the recording is only split. */
export type Clip = Stretch;

/** No part is shorter (s). */
const SHORTEST = 0.1;
/** Players and browsers round times: a part starts this much early (s). */
const ROUNDING = 1e-3;

/** How long the parts are together. */
export const secondsOf = (clips: readonly Clip[]) => clips.reduce((sum, { start, end }) => sum + end - start, 0);

/** When each part starts in what comes out. */
export function startsOf(clips: readonly Clip[]): number[] {
  let next = 0;
  return clips.map(({ start, end }) => {
    const at = next;
    next += end - start;
    return at;
  });
}

/** The part that is heard at `time` of what comes out. Where one ends and another starts, it's that one. */
export function clipAt(clips: readonly Clip[], time: number): number {
  const starts = startsOf(clips);
  let i = clips.length - 1;
  while (i > 0 && starts[i] - ROUNDING > time) i--;
  return i;
}

/** Where `time` of what comes out is in the file. */
export function toFile(clips: readonly Clip[], time: number): number {
  const i = clipAt(clips, time);
  const { start, end } = clips[i];
  return Math.min(end, start + Math.max(0, time - startsOf(clips)[i]));
}

/** Where `time` of the file is in what comes out; for what was cut away, where it was. */
export function fromFile(clips: readonly Clip[], time: number): number {
  let at = 0;
  for (const { start, end } of clips) {
    if (time < end) return at + Math.max(0, time - start);
    at += end - start;
  }
  return at;
}

/** Splits the part that is heard at `time`; null where one starts or ends already. */
export function splitAt(clips: readonly Clip[], time: number): Clip[] | null {
  // Players round times: without rounding them back, the last picture before the cut would be seen after it.
  const [i, at] = [clipAt(clips, time), Math.round(toFile(clips, time) * 1000) / 1000];
  const { start, end } = clips[i];
  if (at - start < SHORTEST || end - at < SHORTEST) return null;
  return [...clips.slice(0, i), { start, end: at }, { start: at, end }, ...clips.slice(i + 1)];
}

/** A part whose start (-1) or end (1) is moved by this much in the file, which has this length: up to the parts next to it, and to what is left of it. */
export function trimmed(clips: readonly Clip[], part: number, side: -1 | 1, by: number, duration: number): Clip {
  const { start, end } = clips[part];
  const limit = (time: number, min: number, max: number) => Math.round(Math.max(min, Math.min(max, time)) * 1000) / 1000;
  const [first, last] = [clips[part - 1]?.end ?? 0, clips[part + 1]?.start ?? duration];
  return side < 0 ? { start: start + by <= first ? first : limit(start + by, first, end - SHORTEST), end } : { start, end: end + by >= last ? last : limit(end + by, start + SHORTEST, last) };
}

/** Parts that touch, or are no further apart than `gap`, as one. */
export function joined(clips: readonly Clip[], gap = 0): Stretch[] {
  const parts: Stretch[] = [];
  for (const { start, end } of clips) {
    const last = parts.at(-1);
    if (last && start - last.end <= gap) last.end = end;
    else parts.push({ start, end });
  }
  return parts;
}

/** Around a part, this much more is heard, so that no word is cut off; those outside of it are left out later (s). */
const MARGIN = 0.5;

/** The parts of the file that are heard to transcribe these. */
export const partsToHear = (clips: readonly Clip[]) => joined(clips.map(({ start, end }) => ({ start: Math.max(0, start - MARGIN), end: end + MARGIN })), 1);

/** What was cut away from a file of this length. */
export function cutFrom(clips: readonly Clip[], duration: number): Stretch[] {
  const edges = [0, ...joined(clips).flatMap(({ start, end }) => [start, end]), duration];
  return edges.flatMap((start, i) => (i % 2 === 0 && edges[i + 1] > start ? [{ start, end: edges[i + 1] }] : []));
}

/** Brings back something that was cut away, as one with the parts next to it. */
export function withPart(clips: readonly Clip[], part: Stretch): Clip[] {
  const isNext = (clip: Clip) => clip.end === part.start || clip.start === part.end;
  const whole = { start: Math.min(part.start, ...clips.filter(isNext).map((c) => c.start)), end: Math.max(part.end, ...clips.filter(isNext).map((c) => c.end)) };
  return [...clips.filter((clip) => !isNext(clip)), whole].sort((a, b) => a.start - b.start);
}

/** The parts of the file that are heard between two times of what comes out. */
export function partsBetween(clips: readonly Clip[], from: number, to: number): Stretch[] {
  const starts = startsOf(clips);
  return joined(
    clips.flatMap(({ start, end }, i) => {
      const [a, b] = [start + Math.max(0, from - starts[i]), Math.min(end, start + to - starts[i])];
      return b > a ? [{ start: a, end: b }] : [];
    }),
  );
}

/** How loud it is in what comes out. */
export function peaksIn(peaks: Uint8Array<ArrayBuffer>, clips: readonly Clip[]): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(Math.round(secondsOf(clips) * PEAKS_PER_SECOND));
  let i = 0;
  startsOf(clips).forEach((at, k) => {
    const { start, end } = clips[k];
    for (; i < out.length && (i + 0.5) / PEAKS_PER_SECOND < at + end - start; i++) {
      out[i] = peaks[Math.floor((start - at) * PEAKS_PER_SECOND + i + 0.5)] ?? 0;
    }
  });
  return out;
}

/** The words that are heard in what comes out, and those that were cut away, which have the times of the file. */
export interface Cut {
  words: Word[];
  away: Word[];
}

const middleOf = ({ start, end }: Stretch) => (start + end) / 2;
const WHOLE: readonly Clip[] = [{ start: 0, end: Infinity }];

function movedBy(word: Word, by: number, from = -Infinity, to = Infinity): Word {
  const [start, end] = [word.start + by, word.end + by].map((time) => Math.min(to, Math.max(from, time)));
  return start === word.start && end === word.end ? word : { ...word, start, end };
}

/** Sorts words anew after the recording is cut in another way. A word is where its middle is; without clips, nothing is cut. */
export function recut({ words, away }: Cut, before: readonly Clip[] = WHOLE, after: readonly Clip[] = WHOLE): Cut {
  const [were, are] = [startsOf(before), startsOf(after)];
  /** Of two words next to each other, a reference stays with the verse before it: nobody says it. */
  let home = 0;
  // What a reciter says again may be in another part than what it repeats.
  const inFile = unfolded(words).map((w, i) => {
    if (i === 0 || !isReference(w)) home = clipAt(before, middleOf(w));
    return movedBy(w, before[home].start - were[home]);
  });

  const all: Word[] = [];
  let next = 0;
  for (const w of inFile) {
    while (next < away.length && middleOf(away[next]) < middleOf(w)) all.push(away[next++]);
    all.push(w);
  }
  all.push(...away.slice(next));

  const result: Cut = { words: [], away: [] };
  let para = false;
  home = -1;
  all.forEach((w, i) => {
    if (i === 0 || !isReference(w)) home = after.findIndex(({ start, end }) => middleOf(w) >= start && middleOf(w) < end);
    if (home < 0) {
      // A paragraph goes on without its first words.
      para ||= w.para === true;
      result.away.push(w);
      return;
    }
    const { start, end } = after[home];
    const moved = movedBy(w, are[home] - start, are[home], are[home] + end - start);
    result.words.push(para && !moved.para ? { ...moved, para } : moved);
    para = false;
  });
  return { ...result, words: refolded(result.words) };
}
