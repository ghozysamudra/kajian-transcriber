import { isReference } from "./text.ts";
import type { Stretch, Word } from "./types.ts";

// Reciters hold their notes for seconds and draw breath in the middle of a verse. The models end a word where its last
// letter is, so a note that goes on would look like a pause. How loud the recording is tells how long the voice goes on.

/** Loudness values a second. */
export const PEAKS_PER_SECOND = 20;

/** What subtitles have to know about the recitation in a recording, in order of time. */
export interface Recitation {
  /** Notes that go on after the end of an Arabic word. */
  held: Stretch[];
  /** Verses of the Qur'an, each from its first word to the end of the voice. */
  verses: Stretch[];
}

export const NO_RECITATION: Recitation = { held: [], verses: [] };

/** No note is longer, and no breath within a verse (s). */
export const LONGEST = 10;
/** The voice may be this quiet for a moment, as before a "q" (s). */
const DIP = 0.35;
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

/** Finds the held notes and the verses in a transcript, by the loudness of its recording. */
export function findRecitation(words: Word[], peaks: Uint8Array): Recitation {
  const held: Stretch[] = [];
  const verses: Stretch[] = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    if (w.lang !== "ar" || isReference(w)) continue;
    // A reference is only read, not said.
    let next = i + 1;
    while (next < words.length && isReference(words[next])) next++;
    const end = voiceEnd(peaks, w, Math.min(words[next]?.start ?? Infinity, w.end + LONGEST));
    if (end > w.end) held.push({ start: w.end, end });
    if (!w.quran) continue;
    const over = Math.max(end, words[next - 1].end);
    const before = words[i - 1];
    if (before?.quran === w.quran && !isReference(before)) verses[verses.length - 1].end = over;
    else verses.push({ start: w.start, end: over });
  }
  return { held, verses };
}
