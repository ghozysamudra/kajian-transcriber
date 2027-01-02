import { citation, type Reference } from "../quran/surahs.ts";
import type { Cue, CueOptions } from "./cues.ts";
import { endsClause, endsSentence, isReference, lengthOf, tokensOf } from "./text.ts";
import type { Word } from "./types.ts";

// Verses of the Qur'an in subtitles: each has one of its own, that ends with its number, and below it stands what it
// means and where it is from.

/** One time that a verse is recited, or a part of it: words[from..to), without a reference after it. */
export interface Ayah {
  /** The surah and the verse, as "2:183"; "2:0" is the basmalah in front of the surah. */
  ref: string;
  from: number;
  to: number;
}

/** What there is to know about a verse, apart from the transcript. */
export interface Facts {
  /** How it is written, and how many letters it has: these tell whether all of it is recited, or which part. */
  words: string[];
  letters: number;
  /** What it means, in the languages in which that was looked up. */
  meaning: { id?: string; en?: string };
  /** How each of the words is written in other ways, by their names; "": the word before it says that one too. */
  written?: Partial<Record<string, string[]>>;
}

/** What subtitles say about verses. */
export interface Commentary {
  /** The language of the references, and of the main translation. */
  lang: "id" | "en";
  /** Whether a translation is wanted. */
  translated: boolean;
  /** A second translation shown below the main one, when both Indonesian and English are wanted. */
  secondLang?: "id" | "en";
  /** By the surah and the verse, as far as they are known. */
  facts: ReadonlyMap<string, Facts>;
}

export const NO_COMMENTARY: Commentary = { lang: "id", translated: false, facts: new Map() };

/** Whoever says so many words of a verse again from its start says it once more; fewer occur twice in some verses. */
const AGAIN = 5;

/** Finds the verses in a transcript. */
export function ayahsIn(words: Word[]): Ayah[] {
  const ayahs: Ayah[] = [];
  const isOf = (ref: string, i: number) => words[i]?.quran === ref && !isReference(words[i]);
  for (let i = 0; i < words.length; ) {
    const [from, ref] = [i, words[i].quran];
    i++;
    if (!ref || !isOf(ref, from)) continue;
    /** How many of the first words so far are said again from words[at] on. */
    const again = (at: number) => {
      let count = 0;
      while (count < Math.min(AGAIN, i - from) && isOf(ref, at + count) && words[at + count].text === words[from + count].text) count++;
      return count;
    };
    const startsAnew = () => {
      const all = Math.min(AGAIN, i - from);
      if (all > 1 && again(i) === all) return true;
      if (!words[i].para) return false;
      // Somebody who started in the middle of it went back further than that, and gets there again later, if the recording does.
      for (let at = i + 1; isOf(ref, at) && !words[at].para; at++) {
        const count = again(at);
        if (count === all || (count > 1 && !isOf(ref, at + count))) return true;
      }
      return false;
    };
    while (isOf(ref, i) && !startsAnew()) i++;
    ayahs.push({ ref, from, to: i });
  }
  return ayahs;
}

/** "﴿٢﴾" */
export const numberOf = (ayah: number) => `\uFD3F${[...String(ayah)].map((digit) => String.fromCharCode(0x660 + Number(digit))).join("")}\uFD3E`;

const lettersIn = (words: Word[], from: number, to: number) => {
  let n = 0;
  for (let i = from; i < to; i++) n += lengthOf(words[i].text);
  return n;
};

/** What it costs to divide a translation after a word, in letters that the parts are longer or shorter than they should be. */
const divisionCost = (word: string) => (endsSentence(word) ? 0 : /[;:]["”’»)]*$/.test(word) ? 5 : endsClause(word) ? 10 : 40);

/** A translation that leaves something out of what is recited is this much worse than one that says more. */
const MISSING = 3;
/** Where something of a translation is left out. It stays with the word next to it. */
const [OMITTED, NBSP] = ["…", "\u00A0"];

/**
 * Divides a translation where the verse is divided: `at` says after which part of its letters, from 0 to 1. Of a verse that is
 * recited only from one part of its letters to another, it says only that; but it starts and ends where a clause does.
 */
export function divideMeaning(text: string, at: number[], from = 0, to = 1): string[] {
  const words = tokensOf(text);
  /** After how many letters each word starts, and the last one ends. */
  const starts = [0];
  for (const word of words) starts.push(starts[starts.length - 1] + word.length + 1);
  const all = starts[words.length];
  /** The cheapest place between two others. */
  const best = (first: number, last: number, costOf: (place: number) => number) => {
    let [place, least] = [first, Infinity];
    for (let i = first; i <= last; i++) {
      const cost = costOf(i);
      if (cost < least) [place, least] = [i, cost];
    }
    return place;
  };
  /** What it costs to start (1) or end (-1) there. Verse and translation don't say everything in the same order, so that rather too much is shown. */
  const edgeCost = (place: number, share: number, side: 1 | -1) => {
    if (place === 0 || place === words.length) return Math.abs(starts[place] - share * all);
    if (!endsClause(words[place - 1])) return Infinity;
    const missing = side * (starts[place] - share * all);
    return (missing > 0 ? MISSING * missing : -missing) + divisionCost(words[place - 1]);
  };
  const first = from > 0 ? best(0, words.length - 1, (place) => edgeCost(place, from, 1)) : 0;
  const end = to < 1 ? best(first + 1, words.length, (place) => edgeCost(place, to, -1)) : words.length;

  const parts: string[] = [];
  let next = first;
  at.forEach((share, k) => {
    // A word is left for every part that is still to come.
    const last = end - (at.length - k);
    const place = last > next ? best(next + 1, last, (i) => Math.abs(starts[i] - share * all) + divisionCost(words[i - 1])) : next;
    parts.push(words.slice(next, place).join(" "));
    next = place;
  });
  parts.push(words.slice(next, end).join(" "));
  if (first > 0) parts[0] = `${OMITTED}${NBSP}${parts[0]}`;
  if (end < words.length) parts[parts.length - 1] += `${NBSP}${OMITTED}`;
  return parts;
}

/** So many words at the start and the end of what is recited tell where in the verse that is. */
const TELLING = 8;

/** The part of a verse that is recited: from which to which of its words. One that was changed by hand counts as what it stands for. */
function partOf(verse: string[], said: string[]): [from: number, to: number] {
  const count = Math.min(TELLING, said.length);
  /** The place where most of them are the same, above all those at the edge; of several, the one that is nearest to where it would be. */
  const find = (part: string[], first: number, usual: number, weightOf: (k: number) => number) => {
    let [place, most] = [first, -1];
    for (let at = first; at < verse.length; at++) {
      const same = part.reduce((sum, text, k) => sum + (verse[at + k] === text ? weightOf(k) : 0), 0);
      if (same > most || (same === most && Math.abs(at - usual) < Math.abs(place - usual))) [place, most] = [at, same];
    }
    return place;
  };
  const from = find(said.slice(0, count), 0, 0, (k) => count - k);
  const ending = find(said.slice(-count), from, from + said.length - count, (k) => k + 1);
  return [from, Math.min(verse.length, ending + count)];
}

/** Somebody who recites this much of a verse, or more, says all that its translation says. */
const WHOLE = 0.9;
const lettersOf = (texts: string[]) => texts.reduce((sum, text) => sum + lengthOf(text), 0);

/** What a recited verse is known to say. */
function knownOf(words: Word[], { ref, from, to }: Ayah, { lang, secondLang, translated, facts }: Commentary) {
  const said = lettersIn(words, from, to);
  const known = facts.get(ref);
  const text = translated ? known?.meaning[lang] : undefined;
  const secondText = translated && secondLang ? known?.meaning[secondLang] : undefined;
  const isWhole = !known || said >= WHOLE * known.letters;
  const [first, last] = isWhole ? [0, 0] : partOf(known.words, words.slice(from, to).map((w) => w.text));
  const [start, end] = isWhole ? [0, 1] : [lettersOf(known.words.slice(0, first)) / known.letters, lettersOf(known.words.slice(0, last)) / known.letters];
  const divide = (value: string | undefined) =>
    value === undefined ? undefined : (cuts: number[]) => divideMeaning(value, cuts.map((n) => start + (n / said) * (end - start)), start, end);
  return {
    said,
    /** Its end is recited. */
    isOver: isWhole || last === known.words.length,
    /** What it means, divided after so many of the letters that are recited; undefined: that isn't known, or not wanted. */
    meaning: divide(text),
    /** The same in the second language, when both are shown. */
    secondMeaning: divide(secondText),
  };
}

/** A verse with more letters than this is divided, if it's shown as one subtitle, */
const LONG_VERSE = 100;
/** and so is one whose translation is longer than this, which would cover much of an upright video. */
const LONG_MEANING = 240;

/** How many letters of a verse go with one part of its translation, with the spaces between its words. */
export function limitOf(words: Word[], ayah: Ayah, commentary: Commentary, /** They are also shown together. */ isShown: boolean): number {
  const { said, meaning, secondMeaning } = knownOf(words, ayah, commentary);
  const longest = Math.max(meaning?.([])[0].length ?? 0, secondMeaning?.([])[0].length ?? 0);
  const parts = Math.ceil(longest / LONG_MEANING);
  const most = isShown ? LONG_VERSE : Infinity;
  // The parts are not equally long, as they end where a word does, and best where the reciter breathes.
  return parts > 1 ? Math.min(most, (1.2 * (said + ayah.to - ayah.from)) / parts) : most;
}

/** The part of a verse that one subtitle holds. */
interface Piece {
  /** What this part means; empty: that is not shown. */
  meaning: string;
  /** What it means in the second language; empty: that is not shown. */
  secondMeaning: string;
  /** Which verse this part belongs to, except a basmalah in front of a surah, which has no number or reference. */
  verse?: { surah: number; ayah: number };
  /** Set on the last part, except that of a basmalah in front of a surah, which has no number. */
  end?: { surah: number; ayah: number; word: number; /** The verse itself ends there too. */ complete: boolean };
}

/** Adds the numbers, the translation and the references to subtitles that hold verses. */
export function withAyahs(words: Word[], cues: Cue[], ayahs: Ayah[], options: CueOptions, commentary: Commentary): Cue[] {
  const pieces: Piece[][] = cues.map(() => []);
  let first = 0;
  for (const recited of ayahs) {
    const { ref, from, to } = recited;
    while (cues[first].to <= from) first++;
    let last = first;
    /** After which letters the verse is divided. */
    const cuts: number[] = [];
    for (; cues[last].to < to; last++) cuts.push(lettersIn(words, from, cues[last].to));
    const { isOver, meaning, secondMeaning } = knownOf(words, recited, commentary);
    const parts = meaning?.(cuts) ?? [];
    const secondParts = secondMeaning?.(cuts) ?? [];
    const [surah, ayah] = ref.split(":").map(Number);
    const end = { surah, ayah, word: to - 1, complete: isOver };
    for (let c = first; c <= last; c++) {
      pieces[c].push({
        meaning: parts[c - first] ?? "",
        secondMeaning: secondParts[c - first] ?? "",
        ...(ayah > 0 && { verse: { surah, ayah } }),
        ...(c === last && ayah > 0 && { end }),
      });
    }
    first = last;
  }
  return cues.map((cue, c) => (pieces[c].length ? { ...cue, verse: quoted(pieces[c], options, commentary.lang, commentary.secondLang) } : cue));
}

function referencesOf(verses: { surah: number; ayah: number }[]): Reference[] {
  const list: Reference[] = [];
  for (const { surah, ayah } of verses) {
    const last = list.at(-1);
    if (last?.surah === surah && ayah >= last.ayah && ayah <= last.last + 1) last.last = Math.max(last.last, ayah);
    else list.push({ surah, ayah, last: ayah });
  }
  return list;
}

function quoted(pieces: Piece[], { numbers, references }: CueOptions, lang: "id" | "en", secondLang?: "id" | "en"): NonNullable<Cue["verse"]> {
  // Verses that follow each other have one reference, after the last of them.
  const passages: { meanings: string[]; secondMeanings: string[]; cited?: Reference }[] = [];
  for (const { meaning, secondMeaning, end } of pieces) {
    const last = passages.at(-1);
    const cited = last?.cited;
    const goesOn = cited && end?.surah === cited.surah && end.ayah === cited.last + 1;
    const passage = last && goesOn ? last : { meanings: [], secondMeanings: [] };
    if (passage !== last) passages.push(passage);
    if (meaning) passage.meanings.push(meaning);
    if (secondMeaning) passage.secondMeanings.push(secondMeaning);
    if (end) passage.cited = { surah: end.surah, ayah: goesOn ? cited.ayah : end.ayah, last: end.ayah };
  }
  const meaning = passages.flatMap(({ meanings }) => meanings).join(" ");
  const secondMeaning = passages.flatMap(({ secondMeanings }) => secondMeanings).join(" ");
  const reference = references
    ? referencesOf(pieces.flatMap(({ verse }) => (verse ? [verse] : [])))
        .map((r) => citation(r, lang))
        .join(" ")
    : "";
  return {
    numbers: numbers ? pieces.flatMap(({ end }) => (end?.complete ? [{ word: end.word, text: numberOf(end.ayah) }] : [])) : [],
    below: passages.flatMap(({ meanings, cited }) => [...meanings, ...(references && cited ? [citation(cited, lang)] : [])]).join(" "),
    meaning,
    ...(secondMeaning && secondLang && { secondMeaning, secondLang }),
    reference,
    lang,
  };
}
