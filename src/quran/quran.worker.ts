import type { Facts } from "../pipeline/ayahs.ts";
import type { Word } from "../pipeline/types.ts";
import { readCorpus } from "./corpus.ts";
import { findVerses, findVersesIn, type Verse } from "./find.ts";
import { factsOf, readTranslation } from "./meaning.ts";
import source from "./quran-simple.txt?raw";
import { followRecitation, type ReciteOptions } from "./recite.ts";
import { type QuranText, readText, type Writing, writingOf, type Written, writtenOut } from "./writing.ts";

// Looks for quotations from the Qur'an, follows recitations, and looks up what verses mean, apart from the page, so that
// it stays responsive.

export interface FindRequest {
  words: Word[];
  /** The part in which somebody says that there is a quotation; none: look through all of it. */
  within?: [from: number, to: number];
}

export interface ReciteRequest extends ReciteOptions {
  /** What was heard in a recitation. */
  recited: Word[];
}

export interface TextRequest {
  /** Verses, as "2:183", of which the words are wanted. */
  texts: string[];
}

export interface FactsRequest {
  /** Verses, as "2:183". */
  refs: string[];
  /** The languages in which their meaning is wanted, if at all. */
  langs?: ("id" | "en")[];
  /** How they are to be written. */
  writing?: Writing;
}

export type Request = FindRequest | ReciteRequest | TextRequest | FactsRequest;
export type QuranRequest = { id: number } & Request;

export type QuranReply = { id: number } & ({ verses: Verse[] } | { words: Word[] } | { texts: string[][] } | { facts: [ref: string, facts: Facts][] } | { error: string });

const corpus = readCorpus(source);

/** Only loaded when they are asked for. */
const TRANSLATIONS = {
  id: () => import("./indonesian_affairs_v1.0.1.csv?raw"),
  en: () => import("./english_saheeh_v1.1.2.csv?raw"),
};
const read: Partial<Record<"id" | "en", Map<string, string>>> = {};
let all: Map<string, Facts> | undefined;

const TEXTS: Record<QuranText, () => Promise<{ default: string }>> = {
  simple: async () => ({ default: source }),
  "simple-plain": () => import("./quran-simple-plain.txt?raw"),
  "simple-min": () => import("./quran-simple-min.txt?raw"),
  "simple-clean": () => import("./quran-simple-clean.txt?raw"),
  uthmani: () => import("./quran-uthmani.txt?raw"),
  "uthmani-min": () => import("./quran-uthmani-min.txt?raw"),
  indopak: () => import("./quran-indopak.txt?raw"),
};
/** Texts that carry their own pause marks; the rest borrow them from Uthmani. */
const HAS_MARKS = new Set<QuranText>(["uthmani", "indopak"]);
const MARKED: QuranText = "uthmani";
const texts: Partial<Record<QuranText, Map<string, Written>>> = {};
const textIn = async (text: QuranText) => (texts[text] ??= readText((await TEXTS[text]()).default));

/** Says how the words of a verse are written in the way that is wanted. */
async function writerOf(writing: Writing): Promise<(ref: string, simple: string[]) => Facts["written"]> {
  const name = writingOf(writing);
  if (name === null) return () => undefined;
  const [own, marked] =
    writing.pauseMarks && HAS_MARKS.has(writing.quranText)
      ? await textIn(writing.quranText).then((loaded) => [loaded, loaded] as const)
      : await Promise.all([textIn(writing.quranText), writing.pauseMarks ? textIn(MARKED) : undefined]);
  return (ref, simple) => {
    const verse = own.get(ref);
    return verse && { [name]: writtenOut(simple, verse, marked?.get(ref)) };
  };
}

async function lookUp({ refs, langs = [], writing }: FactsRequest): Promise<[string, Facts][]> {
  const facts = (all ??= factsOf(corpus));
  await Promise.all(
    langs.map(async (lang) => {
      read[lang] ??= readTranslation((await TRANSLATIONS[lang]()).default);
    }),
  );
  const write = writing && (await writerOf(writing));
  return refs.flatMap((ref) => {
    // The basmalah in front of a surah is written like the first verse of the Qur'an, and means the same.
    const own = ref.endsWith(":0") ? BASMALAH : ref;
    const found = facts.get(own);
    if (!found) return [];
    const meaning: Facts["meaning"] = {};
    for (const lang of langs) meaning[lang] = read[lang]?.get(own);
    return [[ref, { ...found, meaning, written: write?.(own, found.words) }]];
  });
}
const BASMALAH = "1:1";

function textOf(ref: string): string[] {
  const [surah, ayah] = (ref.endsWith(":0") ? BASMALAH : ref).split(":").map(Number);
  return corpus.words.filter((_, i) => corpus.surah[i] === surah && corpus.ayah[i] === ayah);
}

onmessage = async ({ data }: MessageEvent<QuranRequest>) => {
  const { id } = data;
  let reply: QuranReply;
  try {
    if ("refs" in data) reply = { id, facts: await lookUp(data) };
    else if ("texts" in data) reply = { id, texts: data.texts.map(textOf) };
    else if ("recited" in data) reply = { id, words: followRecitation(corpus, data.recited, data) };
    else reply = { id, verses: data.within ? findVersesIn(corpus, data.words, ...data.within) : findVerses(corpus, data.words) };
  } catch (error) {
    reply = { id, error: error instanceof Error ? error.message : String(error) };
  }
  postMessage(reply);
};
