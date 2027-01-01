import { languageTrack } from "./fuse.ts";
import type { Lexicon } from "./lexicon.ts";
import { pickWords } from "./pick.ts";
import { polish } from "./polish.ts";
import { doubtfulStretches, mergeSecondLook, withoutMadeUp } from "./second-look.ts";
import { echoPairs } from "./sound.ts";
import { spelledOut } from "./text.ts";
import type { Hypotheses, HypWord, Lang, Stretch, Word } from "./types.ts";

export interface Block {
  start: number;
  end: number;
  /** P(speech) for every 32 ms of it. */
  speech: Float32Array;
}

/** Lets one model hear short stretches on their own, as one phrase each. */
export type Listen = (lang: Lang, stretches: Stretch[]) => Promise<HypWord[][]>;

/** Turns what each model heard in a block into one transcript. */
export async function combine(first: Hypotheses, block: Block, lexicon: Lexicon, listen: Listen): Promise<Word[]> {
  const langs = Object.keys(first) as Lang[];
  const inFull = (lang: Lang, words: HypWord[] = [], arabic?: HypWord[]) => (lang === "id" ? spelledOut(words, arabic) : words);
  let hypotheses: Hypotheses = Object.fromEntries(langs.map((lang) => [lang, withoutMadeUp(inFull(lang, first[lang], first.ar))]));
  let pair = hypotheses.id && hypotheses.ar ? echoPairs(hypotheses.id, hypotheses.ar) : undefined;
  let spans = languageTrack(hypotheses, lexicon, block.start, block.end, undefined, pair);
  const stretches = langs.length > 1 ? doubtfulStretches(hypotheses, spans, block.speech, lexicon, block.start, block.end) : [];
  if (stretches.length > 0) {
    const again = await Promise.all(langs.map((lang) => listen(lang, stretches)));
    const looks = stretches.map((stretch, i) => ({
      stretch,
      words: Object.fromEntries(langs.map((lang, l) => [lang, inFull(lang, again[l][i], again[langs.indexOf("ar")]?.[i])])),
    }));
    const merged = mergeSecondLook(hypotheses, looks, lexicon);
    const idArChanged = merged.id !== hypotheses.id || merged.ar !== hypotheses.ar;
    hypotheses = merged;
    if (idArChanged && hypotheses.id && hypotheses.ar) pair = echoPairs(hypotheses.id, hypotheses.ar);
    spans = languageTrack(hypotheses, lexicon, block.start, block.end, undefined, pair);
  }
  return polish(pickWords(hypotheses, spans, lexicon, pair), lexicon);
}
