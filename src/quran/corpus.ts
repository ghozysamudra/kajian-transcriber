import { consonants } from "../pipeline/sound.ts";
import { isArabic } from "../pipeline/text.ts";

// The text of the Qur'an, ready to be searched by what somebody heard.

/** Letters that sound alike, or that people and models mix up; the same digit means the same family. */
const FAMILY: Record<string, number> = {
  ...{ ت: 1, ط: 1, د: 1, ض: 1, س: 2, ص: 2, ث: 2, ز: 3, ذ: 3, ظ: 3, ه: 4, ح: 4, ق: 5, ك: 5, غ: 6, خ: 6 },
};
/** Written for long vowels and hamzas, which are heard and spelled least reliably. */
const WEAK = "اوي";
const ALPHABET = "ابتثجحخدذرزسشصضطظعغفقكلمنهوي";

/** Every letter as a number from 1. */
const CODE = new Map([...ALPHABET].map((letter, i) => [letter.charCodeAt(0), i + 1]));
for (const [variant, letter] of ["أا", "إا", "آا", "ٱا", "ىي", "ئي", "ؤو", "ةه", "یي", "کك"].map((pair) => [...pair])) {
  CODE.set(variant.charCodeAt(0), CODE.get(letter.charCodeAt(0)) as number);
}
/**
 * A word of a verse that was written in Latin letters ("husna" for الحسنى) has these consonants, each for any of the
 * Arabic letters it may stand for. They have numbers of their own, after those of the Arabic ones.
 */
const LATIN = ["بb", "تطt", "سصشثs", "جj", "حهh", "خx", "دضd", "زذظz", "رr", "غg", "فf", "قكk", "لl", "مm", "نn"];
const LETTERS = ALPHABET.length + 1;
const ALL = LETTERS + LATIN.length;
const LATIN_CODE = new Map(LATIN.map((group, i) => [group.charCodeAt(group.length - 1), LETTERS + i]));

/** What a letter counts for. */
export const WEIGHT = Float32Array.from({ length: ALL }, (_, code) => (code === 0 ? 0 : WEAK.includes(ALPHABET[code - 1]) ? 0.5 : 1));

/** What two letters in the same place are worth, by the numbers of both. */
const PAIR = new Float32Array(ALL * ALL);
const SAME = new Uint8Array(ALL * ALL);
for (let a = 1; a < ALL; a++) {
  for (let b = 1; b < LETTERS; b++) {
    const [x, y] = [ALPHABET[a - 1], ALPHABET[b - 1]];
    const same = a < LETTERS ? a === b : LATIN[a - LETTERS].includes(y);
    const alike = a < LETTERS && FAMILY[x] !== undefined && FAMILY[x] === FAMILY[y];
    const weight = Math.max(WEIGHT[a], WEIGHT[b]);
    SAME[a * ALL + b] = Number(same);
    PAIR[a * ALL + b] = same ? weight : alike ? 0.3 : -weight;
  }
}
/** What a letter that was heard is worth in the place of one of the Qur'an, and whether it stands for the same. */
export const pairOf = (heard: number, letter: number) => PAIR[heard * ALL + letter];
export const isSame = (heard: number, letter: number) => SAME[heard * ALL + letter] === 1;

/** The letters of a word as numbers, without vowel signs, hamzas on their own and punctuation. */
export function lettersOf(text: string): number[] {
  const codes: number[] = [];
  const script = isArabic(text) ? CODE : LATIN_CODE;
  const letters = isArabic(text) ? text : consonants(text);
  for (let i = 0; i < letters.length; i++) {
    const code = script.get(letters.charCodeAt(i));
    if (code) codes.push(code);
  }
  return codes;
}

/** How the letters that open some surahs are said, which is how they are heard: الم is "alif lam mim". */
const SPOKEN: Record<string, string> = {
  ...{ ا: "الف", ل: "لام", م: "ميم", ص: "صاد", ر: "را", ك: "كاف", ه: "ها", ي: "يا", ع: "عين", ط: "طا", س: "سين", ح: "حا", ق: "قاف", ن: "نون" },
};
/** Without Taha and Yasin, which are names that everybody writes as they stand. */
const OPENED_BY_LETTERS = new Set([2, 3, 7, 10, 11, 12, 13, 14, 15, 19, 26, 27, 28, 29, 30, 31, 32, 38, 40, 41, 42, 43, 44, 45, 46, 50, 68]);

export interface Corpus {
  /** Every word, as it is written. */
  words: string[];
  surah: Uint8Array;
  ayah: Uint16Array;
  /** Where the letters of each word start in `letters`; one more than there are words. */
  starts: Uint32Array;
  letters: Uint8Array;
  /** Where the letters of each surah start, by its number; one more than there are surahs. */
  surahStarts: Uint32Array;
  /** Which word each letter belongs to. */
  wordOf: Uint32Array;
  /** The same number for words of the same letters. */
  key: Uint32Array;
  /** How rare each word is, in bits. */
  rarity: Float32Array;
  /** Where each run of `GRAM` letters occurs: the first place, and from each place the next one. */
  first: Map<number, number>;
  next: Int32Array;
}

export const GRAM = 5;

/** Identifies the letters at `at`, or is -1 where they run out. */
export function gramAt(letters: ArrayLike<number>, at: number): number {
  if (at + GRAM > letters.length) return -1;
  let gram = 0;
  for (let i = at; i < at + GRAM; i++) gram = gram * ALL + letters[i];
  return gram;
}

const BASMALAH = 4;

interface VerseText {
  surah: number;
  ayah: number;
  /** `spoken`: the letters it is heard as, where they are not those it is written with. */
  words: { text: string; spoken?: string }[];
}

/** Reads the text as Tanzil publishes it: a line "surah|ayah|text" for each verse, then their notice. */
export function readCorpus(source: string): Corpus {
  const verses: VerseText[] = [];
  for (const line of source.split("\n")) {
    const [, s, a, text] = /^(\d+)\|(\d+)\|(.+)$/.exec(line.trimEnd()) ?? [];
    if (!text) continue;
    const [surah, ayah] = [Number(s), Number(a)];
    // The basmalah stands in front of the first verse of nearly every surah without being a part of it.
    const words = text.split(" ").slice(ayah === 1 && surah !== 1 && surah !== 9 ? BASMALAH : 0);
    verses.push({
      surah,
      ayah,
      words: words.map((word, i) => {
        const opening = (i === 0 && ayah === 1 && OPENED_BY_LETTERS.has(surah)) || word === "عسق";
        return { text: word, spoken: opening ? [...word].map((letter) => SPOKEN[letter] ?? "").join("") : undefined };
      }),
    });
  }
  return buildCorpus(verses);
}

/** Prepares texts for searching: the surahs have to be numbered from 1, and in order. */
export function buildCorpus(verses: VerseText[]): Corpus {
  const words: string[] = [];
  const [surahs, ayahs, starts, letters, wordOf]: number[][] = [[], [], [], [], []];
  const surahStarts = [0];
  const known = new Map<string, number>();
  const counts: number[] = [];
  const keys: number[] = [];
  for (const verse of verses) {
    surahStarts[verse.surah] ??= letters.length;
    for (const { text, spoken = text } of verse.words) {
      const codes = lettersOf(spoken);
      const id = codes.join();
      const key = known.get(id) ?? known.size;
      known.set(id, key);
      counts[key] = (counts[key] ?? 0) + 1;
      keys.push(key);
      starts.push(letters.length);
      for (const code of codes) {
        letters.push(code);
        wordOf.push(words.length);
      }
      words.push(text);
      surahs.push(verse.surah);
      ayahs.push(verse.ayah);
    }
  }
  starts.push(letters.length);
  surahStarts.push(letters.length);

  const first = new Map<number, number>();
  const next = new Int32Array(letters.length).fill(-1);
  for (let at = letters.length - GRAM; at >= 0; at--) {
    const gram = gramAt(letters, at);
    next[at] = first.get(gram) ?? -1;
    first.set(gram, at);
  }
  return {
    words,
    surah: Uint8Array.from(surahs),
    ayah: Uint16Array.from(ayahs),
    starts: Uint32Array.from(starts),
    letters: Uint8Array.from(letters),
    surahStarts: Uint32Array.from(surahStarts),
    wordOf: Uint32Array.from(wordOf),
    key: Uint32Array.from(keys),
    rarity: Float32Array.from(keys, (key) => Math.log2(words.length / counts[key])),
    first,
    next,
  };
}
