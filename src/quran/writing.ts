import { ayahsIn, type Facts } from "../pipeline/ayahs.ts";
import type { Word } from "../pipeline/types.ts";

// The ways in which the verses can be written: Tanzil's six texts and the Mushaf Standar Indonesia (IndoPak harakat) text.
// A transcript always holds the Simple text, which is what people hear, type and search for; the others only take its place
// where verses are shown.

export const QURAN_TEXTS = ["simple", "simple-plain", "simple-min", "simple-clean", "uthmani", "uthmani-min", "indopak"] as const;
export type QuranText = (typeof QURAN_TEXTS)[number];

/** What somebody wants verses to look like. */
export interface Writing {
  quranText: QuranText;
  /** With the signs that tell where a reciter may pause. */
  pauseMarks: boolean;
}

export const isUthmani = ({ quranText }: Writing) => quranText === "uthmani" || quranText === "uthmani-min";
export const isIndoPak = ({ quranText }: Writing) => quranText === "indopak";

/** A name for a way to write the verses; null: that is the text of the transcript itself. */
export const writingOf = ({ quranText, pauseMarks }: Writing): string | null => (quranText !== "simple" || pauseMarks ? `${quranText}${pauseMarks ? "+" : ""}` : null);

// Reading the texts

/** Stands after its word, with a space between them. */
const PAUSE = /^[\u06D6-\u06DC]$/;
/** A pause mark stays with its word at the end of a line. */
const NBSP = "\u00A0";
const BASMALAH = 4;

/** A verse in one of the texts. */
export interface Written {
  words: string[];
  /** The pause mark after each word, or "". */
  marks: string[];
}

/** Reads a text as Tanzil publishes it, by the surah and the verse: "2:183". */
export function readText(source: string): Map<string, Written> {
  const verses = new Map<string, Written>();
  for (const line of source.split("\n")) {
    const [, surah, ayah, text] = /^(\d+)\|(\d+)\|(.+)$/.exec(line.trimEnd()) ?? [];
    if (!text) continue;
    const verse: Written = { words: [], marks: [] };
    for (const token of text.split(" ")) {
      if (PAUSE.test(token)) {
        const last = verse.marks.length - 1;
        verse.marks[last] = verse.marks[last] ? `${verse.marks[last]}${NBSP}${token}` : token;
      } else {
        verse.words.push(token);
        verse.marks.push("");
      }
    }
    // The basmalah stands in front of the first verse of nearly every surah without being a part of it.
    const first = ayah === "1" && surah !== "1" && surah !== "9" ? BASMALAH : 0;
    verses.set(`${surah}:${ayah}`, { words: verse.words.slice(first), marks: verse.marks.slice(first) });
  }
  return verses;
}

// Matching them with the Simple text

/** The letters of a word, without all signs above and below them, and with every alif alike. */
const skeleton = (word: string) => word.normalize("NFD").replace(/[\p{M}\u0640]/gu, "").replace(/\u0671/g, "\u0627");

/** How many letters two words differ in. */
function distance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next.push(Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + Number(a[i - 1] !== b[j - 1])));
    row = next;
  }
  return row[b.length];
}

/** The Uthmani text writes up to three words of the Simple text as one: "يَا ابْنَ أُمَّ" is "يَبْنَؤُمَّ". */
const JOINED = 3;

/** How many words of the Simple text each word of another one stands for, in the same verse. */
export function joinsOf(simple: string[], other: string[]): number[] {
  const more = simple.length - other.length;
  if (more <= 0) return other.map(() => 1);
  const [letters, others] = [simple.map(skeleton), other.map(skeleton)];
  /** best[k][d]: the least that the first k words differ in, if they stand for k + d words; `taken`: how many the last of them stands for. */
  const best = Array.from({ length: other.length + 1 }, () => new Array<number>(more + 1).fill(Infinity));
  const taken = best.map(() => new Array<number>(more + 1).fill(1));
  best[0][0] = 0;
  for (let k = 1; k <= other.length; k++) {
    for (let d = 0; d <= more; d++) {
      for (let count = 1; count <= Math.min(JOINED, d + 1); count++) {
        const end = k + d;
        const cost = best[k - 1][d - count + 1] + distance(letters.slice(end - count, end).join(""), others[k - 1]);
        if (cost < best[k][d]) [best[k][d], taken[k][d]] = [cost, count];
      }
    }
  }
  const joins: number[] = [];
  for (let [k, d] = [other.length, more]; k > 0; k--) {
    joins.unshift(taken[k][d]);
    d -= taken[k][d] - 1;
  }
  return joins;
}

/**
 * How each word of a verse in the Simple text is written in `own`, another text; "": the word before it says this one too.
 * `marked` is a text that has the pause marks, if they are wanted: they are the same in all texts.
 */
export function writtenOut(simple: string[], own: Written, marked?: Written): string[] {
  const words = joinsOf(simple, own.words).flatMap((count, k) => [own.words[k], ...new Array<string>(count - 1).fill("")]);
  let end = 0;
  if (marked) {
    joinsOf(simple, marked.words).forEach((count, k) => {
      end += count;
      if (!marked.marks[k]) return;
      let host = end - 1;
      while (words[host] === "") host--;
      words[host] += NBSP + marked.marks[k];
    });
  }
  return words;
}

// Writing what was said

/** What it costs to go back in a verse, to leave something out, and to say something else. */
const [BACK, SKIP, OTHER] = [2, 1, 3];

/** Which word of a verse each word is that was said, or -1. Reciters start anywhere and go back, and people change words by hand. */
export function placesIn(verse: string[], said: string[]): number[] {
  if (said.length === verse.length && said.every((text, i) => text === verse[i])) return said.map((_, i) => i);
  const m = verse.length;
  let costs = new Float64Array(m);
  const from = said.map(() => new Int32Array(m).fill(-1));
  said.forEach((text, j) => {
    const next = new Float64Array(m);
    /** The cheapest place before each, and that after it. */
    const after = new Int32Array(m);
    for (let p = m - 1, least = m - 1; p >= 0; p--) {
      if (costs[p] <= costs[least]) least = p;
      after[p] = least;
    }
    for (let p = 0, before = 0; p < m; p++) {
      if (j > 0) {
        let [cost, origin] = [costs[after[p]] + BACK, after[p]];
        if (p > 0) {
          if (costs[p - 1] < costs[before]) before = p - 1;
          if (costs[before] + SKIP < cost) [cost, origin] = [costs[before] + SKIP, before];
          if (costs[p - 1] <= cost) [cost, origin] = [costs[p - 1], p - 1];
        }
        next[p] = cost;
        from[j][p] = origin;
      }
      if (verse[p] !== text) next[p] += OTHER;
    }
    costs = next;
  });
  let p = costs.indexOf(Math.min(...costs));
  const places = new Array<number>(said.length);
  for (let j = said.length - 1; j >= 0; j--) {
    places[j] = verse[p] === said[j] ? p : -1;
    p = from[j][p];
  }
  return places;
}

/** The words as they are shown, by those that they stand for: what shows them only changes where they do. */
const copies = new WeakMap<Word, Word>();
function copyOf(w: Word, written: string): Word {
  const old = copies.get(w);
  if (old?.written === written) return old;
  // A subtitle never starts within a word.
  const copy: Word = { ...w, written, ...(written === "" && { cue: "same" }) };
  copies.set(w, copy);
  return copy;
}

/** The words with their verses written in another way, as far as that was looked up. Those that were changed by hand stay as they are. */
export function inWriting(words: Word[], facts: ReadonlyMap<string, Facts>, writing: string): Word[] {
  let shown = words;
  for (const { ref, from, to } of ayahsIn(words)) {
    const known = facts.get(ref);
    const written = known?.written?.[writing];
    if (!known || !written) continue;
    const places = placesIn(known.words, words.slice(from, to).map((w) => w.text));
    if (shown === words) shown = [...words];
    for (let i = from; i < to; i++) {
      const place = places[i - from];
      if (place < 0) continue;
      let end = place + 1;
      while (written[end] === "") end++;
      const count = end - place;
      const isWhole = Array.from({ length: count - 1 }, (_, k) => i + k + 1).every((at) => at < to && places[at - from] === place + at - i && !words[at].para && words[at].cue !== "new");
      // Somebody starts or stops within a word of this text: then it's that of the transcript.
      if (written[place] === "" || !isWhole) continue;
      for (let k = 0; k < count; k++) shown[i + k] = copyOf(words[i + k], k === 0 ? written[place] : "");
      i += count - 1;
    }
  }
  return shown;
}
