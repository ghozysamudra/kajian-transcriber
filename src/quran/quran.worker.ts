import type { Facts } from "../pipeline/ayahs.ts";
import type { Word } from "../pipeline/types.ts";
import { readCorpus } from "./corpus.ts";
import { findVerses, findVersesIn, type Verse } from "./find.ts";
import { factsOf, readTranslation } from "./meaning.ts";
import source from "./quran-simple.txt?raw";

// Looks for quotations from the Qur'an, and up what verses mean, apart from the page, so that it stays responsive.

export interface FindRequest {
  words: Word[];
  /** The part in which somebody says that there is a quotation; none: look through all of it. */
  within?: [from: number, to: number];
}

export interface FactsRequest {
  /** Verses, as "2:183". */
  refs: string[];
  /** The language in which their meaning is wanted, if at all. */
  lang?: "id" | "en";
}

export type QuranRequest = { id: number } & (FindRequest | FactsRequest);

export type QuranReply = { id: number } & ({ verses: Verse[] } | { facts: [ref: string, facts: Facts][] } | { error: string });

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
    const found = facts.get(ref);
    return found ? [[ref, { ...found, meaning: lang ? { [lang]: read[lang]?.get(ref) } : {} }]] : [];
  });
}

onmessage = async ({ data }: MessageEvent<QuranRequest>) => {
  const { id } = data;
  let reply: QuranReply;
  try {
    if ("refs" in data) reply = { id, facts: await lookUp(data) };
    else reply = { id, verses: data.within ? findVersesIn(corpus, data.words, ...data.within) : findVerses(corpus, data.words) };
  } catch (error) {
    reply = { id, error: error instanceof Error ? error.message : String(error) };
  }
  postMessage(reply);
};
