import { isReference } from "../pipeline/text.ts";
import type { Word } from "../pipeline/types.ts";
import { readingTime } from "../quran/quote.ts";
import type { Heard, Said } from "./align.ts";

// Verses are timed a few words at a time, together with some of the words around them.

export interface Chunk {
  /** The words in it, by their places in the transcript, and those of them that are to be timed. */
  places: number[];
  wanted: Set<number>;
  /** When they are said within its sound, as far as it is known. */
  said: (Omit<Said, "ways"> & { text: string })[];
  /** The part of the recording it is in (s). */
  start: number;
  end: number;
}

/** So many words at a time, and seconds. */
const MOST = 24;
const LONGEST = 60;
/** So many words that belong to a verse are looked at on both sides, so that no other starts or ends in the middle of speech. */
const BESIDE = 3;
/** After a breath, a word can be recognized this much after it starts, and the last one goes on for this long (s). */
const LEAD = 3;
const TAIL = 4;
/** A word starts at most this long before the second one ahead of it was recognized, and ends at most this long after the next one (s). */
const [SOONER, LATER] = [0.5, 1];
/** Words that were timed already stay where they are, give or take this much (s). */
const NEAR = 0.3;

const isUntimed = (w: Word) => w.quran !== undefined && w.timed === undefined && !isReference(w);

/** How many words of verses haven't been timed yet. */
export const untimed = (words: Word[]) => words.reduce((sum, w) => sum + (isUntimed(w) ? 1 : 0), 0);

/** The first words of verses that haven't been timed yet. */
export function nextChunk(words: Word[]): Chunk | null {
  const first = words.findIndex(isUntimed);
  if (first < 0) return null;
  /** The nearest word that is said, before (-1) or after (1) a place; a reference is only read. */
  const beside = (place: number, step: 1 | -1) => {
    do place += step;
    while (words[place] && isReference(words[place]));
    return place;
  };
  const places = [first];
  const wanted = new Set(places);
  let last = first;
  for (let at = beside(first, 1); words[at]?.quran; at = beside(at, 1)) {
    if (words[at].timed === undefined && places.length < MOST && words[at].end - words[first].start < LONGEST) wanted.add((last = at));
    else if (places.length - places.indexOf(last) > BESIDE) break;
    places.push(at);
  }
  for (let i = 0, at = beside(first, -1); i < BESIDE && words[at]?.quran; i++, at = beside(at, -1)) places.unshift(at);

  const [opening, closing] = [words[places[0]], words[places[places.length - 1]]];
  const [before, after] = [words[beside(places[0], -1)], words[beside(places[places.length - 1], 1)]];
  const start = Math.max(0, opening.start - LEAD, before ? (before.quran ? before.start : before.end) : 0);
  const end = Math.max(closing.end + NEAR, Math.min(closing.end + TAIL, after?.start ?? Infinity));
  const said = places.map((place, i) => {
    const word = words[place];
    const [from, to] = word.timed
      ? [word.start - NEAR, word.end + NEAR]
      : [(words[places[i - 2]]?.start ?? start) - SOONER, (words[places[i + 1]]?.end ?? end) + LATER];
    return { text: word.text, from: from - start, to: to - start, ...(!word.guessed && { about: word.start - start }) };
  });
  return { places, wanted, said, start, end };
}

/**
 * The words of a chunk that weren't timed yet, and the references beside them, each with what takes its place.
 * `until`: when the voice falls silent in a word.
 */
export function timedBy(words: Word[], { places, wanted, start }: Chunk, heard: Heard[] | null, until: (word: Word) => number): Map<Word, Word> {
  const result = new Map<Word, Word>();
  if (!heard) {
    for (const place of wanted) result.set(words[place], { ...words[place], timed: false });
    return result;
  }
  places.forEach((place, i) => {
    if (!wanted.has(place)) return;
    const { guessed: _, ...word } = words[place];
    const found = { ...word, start: start + heard[i].start, end: start + heard[i].end, timed: true };
    // Unless the next word follows at once, it ends with the voice instead of its echo.
    const next = heard[i + 1] ? start + heard[i + 1].start : Infinity;
    const end = until(found);
    result.set(words[place], next - end > PAUSE ? { ...found, end } : found);
  });

  // A reference is read right after its verse, until something else is said.
  const now = (place: number): Word | undefined => result.get(words[place]) ?? words[place];
  for (const place of wanted) {
    for (const at of [place - 1, place + 1]) {
      const [reference, verse] = [words[at], now(at - 1)];
      if (reference && isReference(reference) && verse?.quran) result.set(reference, { ...reference, ...readingTime(verse.end, now(at + 1)?.start) });
    }
  }
  return result;
}

/** Shorter silences belong to the sounds of a word (s). */
const PAUSE = 0.15;
