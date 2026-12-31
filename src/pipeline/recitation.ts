import { isReference } from "./text.ts";
import type { Stretch, Word } from "./types.ts";

// Reciters hold their notes for seconds and draw breath in the middle of a verse. The models only time the letters of a
// word: a note that goes on after them would look like a pause, and one that is held before them, as in "innnna", like a
// silence. How loud the recording is tells when the voice sets in and how long it goes on.

/** Loudness values a second. */
export const PEAKS_PER_SECOND = 20;

/** What subtitles have to know about the recitation in a recording, in order of time. */
export interface Recitation {
  /** After a silence, the voice sets in this long before an Arabic word is timed to start. */
  early: Stretch[];
  /** Notes that go on after the end of an Arabic word. */
  held: Stretch[];
  /** Verses of the Qur'an, each for as long as the voice is heard. */
  verses: Stretch[];
}

export const NO_RECITATION: Recitation = { early: [], held: [], verses: [] };

/** No note is longer, and no breath within a verse (s). */
export const LONGEST = 10;
/** The voice may be this quiet for a moment, as before a "q" (s). */
const DIP = 0.35;
/** Where it sets in again, this much is a breath already (s). */
const BREATH = 0.15;
/** Where it is heard for longer than this before a word, somebody said something else first (s). */
const OPENING = 3;
/** What is quiet and what is loud is judged by the sound this far around a word (s). */
const AROUND = 15;
/** The voice is this far above the quietest moments, on the way to the loudest. Echo stays below. */
const VOICE = 0.3;

/** Loudness above which somebody is reciting, around peaks[from..to), which hold a word. */
function voiceLevel(peaks: Uint8Array, from: number, to: number): number {
  const [first, last] = [Math.max(0, from - AROUND * PEAKS_PER_SECOND), Math.min(peaks.length, to + AROUND * PEAKS_PER_SECOND)];
  const count = new Uint16Array(256);
  for (let i = first; i < last; i++) count[peaks[i]]++;
  const rank = (part: number) => {
    let [level, left] = [0, part * (last - first)];
    while (level < 255 && (left -= count[level]) > 0) level++;
    return level;
  };
  const quiet = rank(0.05);
  let loud = rank(0.95);
  for (let i = from; i < Math.min(to, last); i++) loud = Math.max(loud, peaks[i]);
  return quiet + VOICE * (loud - quiet);
}

/** When the voice that says `word` falls silent, at most at `limit`. */
function voiceEnd(peaks: Uint8Array, word: Stretch, limit: number): number {
  const [from, to] = [Math.round(word.start * PEAKS_PER_SECOND), Math.round(word.end * PEAKS_PER_SECOND)];
  const last = Math.min(peaks.length, Math.round(limit * PEAKS_PER_SECOND));
  if (to >= last) return word.end;
  const level = voiceLevel(peaks, from, to);
  let end = to;
  for (let i = to; i < last && i - end < DIP * PEAKS_PER_SECOND; i++) if (peaks[i] > level) end = i + 1;
  return Math.min(limit, Math.max(word.end, end / PEAKS_PER_SECOND));
}

/** When the voice falls silent within the time of `word`, which may go on into the echo; without that, when the word ends. */
export function voiceUntil(peaks: Uint8Array, word: Stretch): number {
  const [from, to] = [Math.floor(word.start * PEAKS_PER_SECOND), Math.ceil(word.end * PEAKS_PER_SECOND)];
  if (to > peaks.length) return word.end;
  const level = voiceLevel(peaks, from, to);
  for (let i = to - 1; i >= from; i--) if (peaks[i] > level) return Math.min(word.end, (i + 1) / PEAKS_PER_SECOND);
  return word.end;
}

/** When the voice that says `word` sets in after a silence, which is after `limit`; without one, when the word starts. */
function voiceStart(peaks: Uint8Array, word: Stretch, limit: number): number {
  const [from, to] = [Math.round(word.start * PEAKS_PER_SECOND), Math.round(word.end * PEAKS_PER_SECOND)];
  const first = Math.max(0, Math.round(limit * PEAKS_PER_SECOND), from - OPENING * PEAKS_PER_SECOND);
  if (from <= first || from >= peaks.length) return word.start;
  const level = voiceLevel(peaks, from, to);
  let start = from;
  for (let i = from - 1; i >= first; i--) {
    if (peaks[i] > level) start = i;
    else if (start - i > BREATH * PEAKS_PER_SECOND) return Math.min(word.start, start / PEAKS_PER_SECOND);
  }
  return word.start;
}

/** Finds when verses and held notes in a transcript are heard, by the loudness of its recording. */
export function findRecitation(words: Word[], peaks: Uint8Array): Recitation {
  const [early, held, verses]: Stretch[][] = [[], [], []];
  /** A reference is only read, not said. */
  const spoken = words.flatMap((w, i) => (isReference(w) ? [] : [i]));
  const starts = spoken.map((i, k) => (words[i].lang === "ar" && words[i].timed !== "hand" ? voiceStart(peaks, words[i], words[spoken[k - 1]]?.end ?? 0) : words[i].start));
  spoken.forEach((i, k) => {
    const w = words[i];
    if (w.lang !== "ar") return;
    const [start, next] = [starts[k], spoken[k + 1] ?? words.length];
    if (start < w.start) early.push({ start, end: w.start });
    const end = w.timed === "hand" ? w.end : voiceEnd(peaks, w, Math.min(starts[k + 1] ?? Infinity, w.end + LONGEST));
    if (end > w.end) held.push({ start: w.end, end });
    if (!w.quran) return;
    const over = Math.max(end, words[next - 1].end);
    const before = words[i - 1];
    if (before?.quran === w.quran && !isReference(before)) verses[verses.length - 1].end = over;
    else verses.push({ start, end: over });
  });
  return { early, held, verses };
}
