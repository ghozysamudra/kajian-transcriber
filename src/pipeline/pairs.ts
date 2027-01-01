import { endsClause, endsSentence, isArabic, plain } from "./text.ts";
import type { Word } from "./types.ts";

// A text and its translation, side by side. Both have the times of the recording, but the translation only roughly: a
// sentence of it starts when what it translates does, and the words in it share its time. They also don't say everything in
// the same order. So for each part of the text, its translation is looked for around the same time, and divided where that
// reads best.

/** Words that belong to the one after them; a line that ends with one reads badly. */
const LEANS_ON_NEXT = new Set(
  `di ke dari yang dan dengan untuk pada oleh atau bahwa para si sang tidak tak akan sudah telah sedang adalah ialah sebuah seorang setiap semua
   lebih paling sangat dalam antara sebagai karena jika kalau maka agar supaya bagi tentang kepada daripada tanpa hingga sampai serta juga bukan belum
   the a an of to in on at for and or but with from by is are was were be that this these those my your his her its our their as if not no
   في من على إلى عن أن إن لا ما و ثم أو لم لن قد كل بين هذا هذه ذلك يا الذي التي`
    .split(/\s+/)
    .filter(Boolean),
);

/** Whether a word reads badly at the end of a line. */
export const leansOnNext = (text: string) => LEANS_ON_NEXT.has(plain(text).replace(/\p{M}/gu, ""));

/** Some words of a text that follow each other: words[from..to). */
export interface Part {
  from: number;
  to: number;
}

/** A word that starts this close to a part starts with it: both have the time of the same word (s). */
const TOGETHER = 0.005;
/** What is this far away from a part isn't said there any more, as when that was deleted only in one of the texts (s). */
const FAR = 2;

/** What it costs to divide a translation after a word, in seconds that the place is away from where it should be. */
const divisionCost = (text: string) => (endsSentence(text) ? 0 : endsClause(text) ? 0.2 : leansOnNext(text) ? 1.2 : 0.8);

/** When each word starts, but never later than one after it. Many words in little time go beyond the end of their sentence. */
function startsOf(words: readonly Word[]): Float64Array {
  const starts = new Float64Array(words.length + 1).fill(Infinity);
  for (let i = words.length - 1; i >= 0; i--) starts[i] = Math.min(words[i].start, starts[i + 1]);
  return starts;
}

/** Divides another version of `words` among parts of them, which follow each other. */
export function pairUp(words: readonly Word[], parts: readonly Part[], others: readonly Word[]): Part[] {
  const [starts, otherStarts] = [startsOf(words), startsOf(others)];
  const middles = others.map(({ start, end }, i) => Math.min((start + end) / 2, otherStarts[i + 1] - 2 * TOGETHER));
  /** With which word each part would start going only by the times. */
  const natural: number[] = [];
  for (const { from } of parts) {
    let at = natural.at(-1) ?? 0;
    while (natural.length > 0 && at < others.length && middles[at] < starts[from] - TOGETHER) at++;
    natural.push(at);
  }
  natural.push(others.length);

  /** What it costs to divide the others before others[i], if that is to be at this time. In a pause, any time is as good. */
  const costOf = (i: number, time: number) => {
    const early = i > 0 ? Math.min(others[i - 1].end, otherStarts[i]) - time : 0;
    return Math.max(0, early, time - otherStarts[i]) + (i > 0 && i < others.length ? divisionCost(others[i - 1].text) : 0);
  };
  const edges = [0];
  for (let k = 1; k < parts.length; k++) {
    const [time, at, last] = [starts[parts[k].from], natural[k], edges[k - 1]];
    // No part loses all that is said in it.
    const first = at > natural[k - 1] ? last + 1 : last;
    const end = natural[k + 1] > at ? natural[k + 1] - 1 : at;
    let [place, least] = [at, Math.abs(otherStarts[at] - time) <= TOGETHER ? 0 : costOf(at, time)];
    for (let i = first; i <= end; i++) if (costOf(i, time) < least) [place, least] = [i, costOf(i, time)];
    edges.push(place);
  }
  edges.push(others.length);

  return parts.map((part, k) => {
    let [from, to] = [edges[k], edges[k + 1]];
    const [start, end] = [starts[part.from] - FAR, (words[part.to - 1]?.end ?? 0) + FAR];
    while (from < to && (middles[from] < start || middles[from] > end)) from++;
    while (to > from && (middles[to - 1] < start || middles[to - 1] > end)) to--;
    return { from, to };
  });
}

/** The one language that these words are in, if it's only one. */
function languageOf(words: readonly Word[]): string | undefined {
  const langs = new Set(words.filter(({ text }) => /\p{L}/u.test(text)).map(({ text, lang }) => (isArabic(text) ? "ar" : lang)));
  return langs.size === 1 ? [...langs][0] : undefined;
}

/** Whether there is no need to show both: what was said in the language of the translation is the same there. */
export function isSaidAlready(words: readonly Word[], others: readonly Word[]): boolean {
  const textOf = (list: readonly Word[]) => list.map(({ text }) => plain(text)).join(" ").trim();
  const lang = languageOf(words);
  return (lang !== undefined && lang === languageOf(others)) || textOf(words) === textOf(others);
}

/** What another track says in the place of some words: others[from..from + words.length). */
export interface Second {
  from: number;
  words: Word[];
}

/** What another version of `words` says in each of these parts, where it says something else. */
export const secondsIn = (words: readonly Word[], parts: readonly Part[], others: readonly Word[]): (Second | undefined)[] =>
  pairUp(words, parts, others).map(({ from, to }, k) => {
    const said = others.slice(from, to);
    return said.length === 0 || isSaidAlready(words.slice(parts[k].from, parts[k].to), said) ? undefined : { from, words: said };
  });
