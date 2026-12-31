import type { Facts } from "../pipeline/ayahs.ts";
import type { Word } from "../pipeline/types.ts";
import { readCorpus } from "./corpus.ts";
import { findVerses, findVersesIn, type Verse } from "./find.ts";
import { factsOf, readTranslation } from "./meaning.ts";
import source from "./quran-simple.txt?raw";
import { followRecitation, type ReciteOptions } from "./recite.ts";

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
  /** The language in which their meaning is wanted, if at all. */
  lang?: "id" | "en";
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

async function lookUp({ refs, lang }: FactsRequest): Promise<[string, Facts][]> {
  const facts = (all ??= factsOf(corpus));
  if (lang) read[lang] ??= readTranslation((await TRANSLATIONS[lang]()).default);
  return refs.flatMap((ref) => {
    // The basmalah in front of a surah is written like the first verse of the Qur'an, and means the same.
    const own = ref.endsWith(":0") ? BASMALAH : ref;
    const found = facts.get(own);
    return found ? [[ref, { ...found, meaning: lang ? { [lang]: read[lang]?.get(own) } : {} }]] : [];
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
