import type { Word } from "../pipeline/types.ts";
import { readCorpus } from "./corpus.ts";
import { findVerses, findVersesIn, type Verse } from "./find.ts";
import source from "./quran-simple.txt?raw";

// Looks for quotations from the Qur'an apart from the page, so that it stays responsive.

export interface QuranRequest {
  id: number;
  words: Word[];
  /** The part in which somebody says that there is a quotation; none: look through all of it. */
  within?: [from: number, to: number];
}

export type QuranReply = { id: number; verses: Verse[] } | { id: number; error: string };

const corpus = readCorpus(source);

onmessage = ({ data: { id, words, within } }: MessageEvent<QuranRequest>) => {
  let reply: QuranReply;
  try {
    reply = { id, verses: within ? findVersesIn(corpus, words, ...within) : findVerses(corpus, words) };
  } catch (error) {
    reply = { id, error: error instanceof Error ? error.message : String(error) };
  }
  postMessage(reply);
};
