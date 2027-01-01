import { isLikelyArabic } from "./odds.ts";
import { consonants } from "./sound.ts";
import type { HypWord, Lang, Word } from "./types.ts";

/** The words of a text. No-break spaces hold a word together, as in the reference after a verse. */
export const tokensOf = (text: string) => text.split(/[^\S\u00A0]+/).filter(Boolean);

/** A word without case and punctuation, for comparing. */
export const plain = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}\s]/gu, "")
    .trim();

const TRAILING = /[^\p{L}\p{M}\p{N}]*$/u;

/** A word with the punctuation that another one ends with, in the form its own script has for it. */
export function withPunctuationOf(text: string, other: string): string {
  const marks = TRAILING.exec(other)?.[0] ?? "";
  const pairs = [",،", ";؛", "?؟"];
  const own = isArabic(text) ? 1 : 0;
  return text.replace(TRAILING, "") + [...marks].map((m) => pairs.find((p) => p.includes(m))?.[own] ?? m).join("");
}

type Timed = { text: string; start: number; end: number };
/** How long it takes to say a word, going by its letters; and digits, which are whole words (s). */
export const usualLength = (text: string) => 0.14 + 0.075 * plain(text).length + 0.2 * (text.match(/\d/g)?.length ?? 0);
const longestEnd = (w: Timed) => Math.min(w.end, w.start + 2 * usualLength(w.text));

/**
 * When a word is over. The models only time its letters roughly: they stop short of the end of long words, and when they
 * lose track of the speech, the last word before that seems to go on until they are back.
 */
export function spokenEnd(w: Timed, next?: { start: number }): number {
  const usual = w.start + usualLength(w.text);
  return Math.max(longestEnd(w), next ? Math.min(usual, next.start) : usual);
}

/** The middle of a word: whatever holds it holds the word. */
export const middle = (w: Timed) => (w.start + longestEnd(w)) / 2;

/** Formulas that the Indonesian model often shortens, in its own spelling, and how fast they are said (s per letter). */
const FORMULAS: Record<string, string> = { saw: "sallallahu alaihi wasallam", swt: "Subhanahu wa Ta'ala" };
const RATTLED_OFF = 0.055;

/**
 * Writes them out again. "SAW" is timed as short as it is written, so the rest of the formula would look like speech
 * that the Indonesian model missed, and be heard a second time in Arabic. When another Arabic phrase begins right after
 * the formula, it stops before that.
 */
export function spelledOut(words: HypWord[], arabic: HypWord[] = []): HypWord[] {
  return words.flatMap((w, i) => {
    const formula = FORMULAS[plain(w.text)];
    if (!formula) return [w];
    const other = arabic.find((a) => a.start >= w.end && isLikelyArabic(a) && !consonants(formula).includes(consonants(a.text)));
    const length = Math.max(
      w.end - w.start,
      Math.min(RATTLED_OFF * formula.length, Math.min(words[i + 1]?.start ?? Infinity, other?.start ?? Infinity) - w.start),
    );
    let start = w.start;
    return withPunctuationOf(formula, w.text)
      .split(" ")
      .map((text, n) => {
        const from = start;
        start += (length * (text.length + 1)) / (formula.length + 1);
        return { ...w, text, start: from, end: start, formula: n };
      });
  });
}

/** Worth a second look by the reader: the model gave it less than an even chance. */
export const isUnsure = (w: { conf: number }) => w.conf < -0.7;

export const isArabic = (text: string) => /\p{Script=Arabic}/u.test(text);
export const endsSentence = (text: string) => /[.?!…؟۔]["”’»)\]]*$/.test(text);
export const endsClause = (text: string) => /[.?!…؟۔,;:،؛]["”’»)\]]*$/.test(text);

/** Whether a word is the reference after a verse of the Qur'an: "(QS Al-Baqarah: 183)". It belongs to the verse. */
export const isReference = (w: { text: string; quran?: string }) => w.quran !== undefined && !isArabic(w.text);

/** How many letters somebody has to read: the vowel signs above and below them don't take any room or time. */
export const lengthOf = (text: string) => text.replace(/\p{M}/gu, "").length;

/** Whether a line of these words reads from right to left. */
export function readsRightToLeft(words: { text: string; quran?: string }[]): boolean {
  let [arabic, all] = [0, 0];
  for (const w of words) {
    if (isReference(w)) continue;
    all += w.text.length;
    if (isArabic(w.text)) arabic += w.text.length;
  }
  return arabic * 2 > all;
}

/** Whether a word is in Arabic script. Numbers and signs go with the language they were spoken in, or with the word before. */
export const isInArabic = (w: { text: string; lang?: Lang }, before = false) => (/\p{L}/u.test(w.text) ? isArabic(w.text) : w.lang ? w.lang === "ar" : before);

/** Runs of neighbouring words in Arabic script or not. */
export function scriptRuns<T extends { text: string; lang?: Lang }>(words: T[]): { arabic: boolean; words: T[] }[] {
  const runs: { arabic: boolean; words: T[] }[] = [];
  for (const w of words) {
    const last = runs.at(-1);
    const arabic = isInArabic(w, last?.arabic);
    if (last && last.arabic === arabic) last.words.push(w);
    else runs.push({ arabic, words: [w] });
  }
  return runs;
}

const RLM = "\u200F";

/**
 * An Arabic phrase for a line that reads from left to right. There, a full stop or comma at its edge would jump to its other
 * side; an invisible right-to-left mark keeps it in place.
 */
export const heldInPlace = (phrase: string) => (/^[^\p{L}\p{N}]/u.test(phrase) ? RLM : "") + phrase + (/[^\p{L}\p{M}\p{N}]$/u.test(phrase) ? RLM : "");

/** The words as they are shown: verses can be written in another way than in the transcript. */
export const asWritten = <W extends { text: string; written?: string }>(words: W[]): W[] =>
  words.some(({ written }) => written !== undefined) ? words.flatMap((w) => (w.written === "" ? [] : [w.written === undefined ? w : { ...w, text: w.written }])) : words;

/** The words as one line of text, for players and editors that lay out every line from left to right. */
export function lineText(words: Pick<Word, "text" | "lang" | "written">[]): string {
  return scriptRuns(asWritten(words))
    .map((run) => {
      const text = run.words.map((w) => w.text).join(" ");
      return run.arabic ? heldInPlace(text) : text;
    })
    .join(" ");
}
