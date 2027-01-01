import { isArabic } from "./text.ts";
import type { HypWord } from "./types.ts";

// The Arabic model writes down whatever it hears in Arabic letters: "kecuali" becomes كاتشوالي. Two things tell such
// words from real ones: how certain the model was, and whether Arabic has a word like that at all, and in that place.
// For the second, the engine says how usual a word is after the words before it (engine/src/phrases.rs).

/** How certain a model was of a word: 1 if entirely, 0 if it gave it about one chance in three, less below that. */
export const certainty = (conf: number) => Math.log(0.01 - Math.min(0, conf)) / Math.log(0.01);

/**
 * What certainty, a usual word, and every letter say. Rare words exist, and the model can be certain of them, so the last
 * two count less the more certain it was. Fitted to 96 minutes of kajian that were written down by hand, and to news and
 * recitation in Arabic.
 */
const ODDS = { base: -3.1, sure: 5.2, usual: 0.33, letter: 0.92 };
/** The same for a word that the engine said nothing about. */
const ODDS_BY_CERTAINTY = { base: -2.85, sure: 5.9 };

/**
 * How much likelier it is that an Arabic word was said than that it is another language in Arabic letters, as natural log
 * odds: 0 is an even chance. Long words are rarer than short ones, real or not, so each letter makes up for that.
 */
export function arabicOdds({ text, conf, lm }: HypWord): number {
  const sure = certainty(conf);
  if (lm === undefined) return ODDS_BY_CERTAINTY.base + ODDS_BY_CERTAINTY.sure * sure;
  const letters = text.replace(/[^\u0621-\u064a]/g, "").length;
  return ODDS.base + ODDS.sure * sure + (1 - sure) * (ODDS.usual * lm + ODDS.letter * letters);
}

/** Whether a word in Arabic letters is more likely real than not. */
export const isLikelyArabic = (w: HypWord) => isArabic(w.text) && arabicOdds(w) >= 0;
