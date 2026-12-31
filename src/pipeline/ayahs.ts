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
  /** How many letters it has, and its last word: these tell whether all of it is recited, or its end. */
  letters: number;
  ending: string;
  /** What it means, in the languages in which that was looked up. */
  meaning: { id?: string; en?: string };
}

/** What subtitles say about verses. */
export interface Commentary {
  /** The language of the references, and of the translation. */
  lang: "id" | "en";
  /** Whether a translation is wanted. */
  translated: boolean;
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
    const again = () => {
      const count = Math.min(AGAIN, i - from);
      for (let k = 0; k < count; k++) if (!isOf(ref, i + k) || words[i + k].text !== words[from + k].text) return false;
      return count > 1;
    };
    while (isOf(ref, i) && !again()) i++;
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

/** Divides a translation where the verse is divided: `at` says after which part of its letters, from 0 to 1. */
export function divideMeaning(text: string, at: number[]): string[] {
  const words = tokensOf(text);
  const ends: number[] = [];
  for (const word of words) ends.push((ends.at(-1) ?? 0) + word.length + 1);
  const parts: string[] = [];
  let from = 0;
  at.forEach((share, k) => {
    // A word is left for every part that is still to come.
    const last = words.length - (at.length - k);
    let [to, least] = [from, Infinity];
    for (let i = from + 1; i <= last; i++) {
      const cost = Math.abs(ends[i - 1] - share * (ends.at(-1) ?? 0)) + divisionCost(words[i - 1]);
      if (cost < least) [to, least] = [i, cost];
    }
    parts.push(words.slice(from, to).join(" "));
    from = to;
  });
  return [...parts, words.slice(from).join(" ")];
}

/** Somebody who recites less of a verse than this does not say all that its translation says. */
const WHOLE = 0.9;
const bare = (text: string) => text.replace(/\p{M}/gu, "");

/** What a recited verse is known to say; it has a meaning only where all of it is recited, and that is wanted. */
function knownOf(words: Word[], { ref, from, to }: Ayah, { lang, translated, facts }: Commentary) {
  const said = lettersIn(words, from, to);
  const known = facts.get(ref);
  const isWhole = known !== undefined && said >= WHOLE * known.letters;
  return { said, isWhole, ending: known?.ending, meaning: translated && isWhole ? known.meaning[lang] : undefined };
}

/** A verse with more letters than this is divided, */
const LONG_VERSE = 100;
/** and so is one whose translation is longer than this, which would cover much of an upright video. */
const LONG_MEANING = 240;

/** How many letters of a verse one subtitle may hold, with the spaces between its words. */
export function limitOf(words: Word[], ayah: Ayah, commentary: Commentary): number {
  const { said, meaning } = knownOf(words, ayah, commentary);
  const parts = Math.ceil((meaning?.length ?? 0) / LONG_MEANING);
  // The parts are not equally long, as they end where a word does, and best where the reciter breathes.
  return parts > 1 ? Math.min(LONG_VERSE, (1.2 * (said + ayah.to - ayah.from)) / parts) : LONG_VERSE;
}

/** The part of a verse that one subtitle holds. */
interface Piece {
  /** What this part means; empty: that is not shown. */
  meaning: string;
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
    const { said, isWhole, ending, meaning } = knownOf(words, recited, commentary);
    const parts = meaning ? divideMeaning(meaning, cuts.map((n) => n / said)) : [];
    const [surah, ayah] = ref.split(":").map(Number);
    const end = { surah, ayah, word: to - 1, complete: isWhole || !ending || bare(ending) === bare(words[to - 1].text) };
    for (let c = first; c <= last; c++) pieces[c].push({ meaning: parts[c - first] ?? "", ...(c === last && ayah > 0 && { end }) });
    first = last;
  }
  return cues.map((cue, c) => (pieces[c].length ? { ...cue, verse: quoted(pieces[c], options, commentary.lang) } : cue));
}

function quoted(pieces: Piece[], { numbers, references }: CueOptions, lang: "id" | "en"): NonNullable<Cue["verse"]> {
  // Verses that follow each other have one reference, after the last of them.
  const passages: { meanings: string[]; cited?: Reference }[] = [];
  for (const { meaning, end } of pieces) {
    const last = passages.at(-1);
    const cited = last?.cited;
    const goesOn = cited && end?.surah === cited.surah && end.ayah === cited.last + 1;
    const passage = last && goesOn ? last : { meanings: [] };
    if (passage !== last) passages.push(passage);
    if (meaning) passage.meanings.push(meaning);
    if (end) passage.cited = { surah: end.surah, ayah: goesOn ? cited.ayah : end.ayah, last: end.ayah };
  }
  return {
    numbers: numbers ? pieces.flatMap(({ end }) => (end?.complete ? [{ word: end.word, text: numberOf(end.ayah) }] : [])) : [],
    below: passages.flatMap(({ meanings, cited }) => [...meanings, ...(references && cited ? [citation(cited, lang)] : [])]).join(" "),
    lang,
  };
}
