import type { Stretch, Word } from "./types.ts";

// Reciters go back within a verse, to take it up again after a breath. The verse is written only once: its words know when
// else they are said, so that what is marked as spoken goes back with the reciter.

/** One time that a word is said. */
export interface Saying extends Stretch {
  /** Which word it is. */
  index: number;
  /** It isn't the time that the word itself has. */
  again?: true;
}

/** Everything that is said in words[from..to), in order of time, also what a reciter goes back to. */
export function sayingsOf(words: readonly Word[], from = 0, to = words.length): Saying[] {
  const own: Saying[] = [];
  const again: Saying[] = [];
  for (let index = from; index < to; index++) {
    const { start, end, repeats } = words[index];
    own.push({ index, start, end });
    for (const time of repeats ?? []) again.push({ index, start: time.start, end: time.end, again: true });
  }
  if (again.length === 0) return own;
  again.sort((a, b) => a.start - b.start);
  const all: Saying[] = [];
  let next = 0;
  for (const saying of own) {
    while (next < again.length && again[next].start < saying.start) all.push(again[next++]);
    all.push(saying);
  }
  return [...all, ...again.slice(next)];
}

/** The words as they are said, one after the other: what is said again is in there again, and marked so. */
export function unfolded(words: Word[]): Word[] {
  if (!words.some((w) => w.repeats)) return words;
  return sayingsOf(words).map(({ index, start, end, again }) => {
    if (!words[index].repeats) return words[index];
    const { repeats: _, ...word } = words[index];
    if (!again) return word;
    const { para: _para, cue: _cue, timed, ...rest } = word;
    // Nobody set these times by hand, and by now it's known whether they can be found.
    return { ...rest, start, end, again, timed: Boolean(timed) };
  });
}

/** Leaves out the words that are said again. Those that they repeat know when that is. */
export const folded = (words: Word[]): Word[] =>
  inVerses(words, (said) => together(said.filter((w) => !w.again), said.filter((w) => w.again)));

/**
 * The same after the recording was cut in another way. What is said again takes the place of what it repeats, if that is
 * gone. Where the times of a verse are still to be found, nothing changes.
 */
export const refolded = (words: Word[]): Word[] =>
  inVerses(words, (said) => {
    if (said.some((w) => w.again && w.timed === undefined)) return said;
    const shown = new Set<Word>(shownOf(said.filter(hasPlace)));
    const isShown = (w: Word) => (hasPlace(w) ? shown.has(w) : !w.again);
    return together(said.filter(isShown), said.filter((w) => !isShown(w)));
  });

/** Forgets that words are said again at times that are `gone`. */
export const withoutRepeats = (words: Word[], isGone: (time: Stretch) => boolean): Word[] =>
  words.map((w) => {
    if (!w.repeats?.some(isGone)) return w;
    const { repeats, ...word } = w;
    const rest = repeats.filter((time) => !isGone(time));
    return rest.length > 0 ? { ...word, repeats: rest } : word;
  });

type Placed = Word & { at: number };
const hasPlace = (w: Word): w is Placed => w.at !== undefined;

/** Whether a word is said again, or comes after one that is further on in the verse. */
const goesBack = ({ at = Infinity, again }: Word, i: number, words: Word[]) => again === true || at <= (words[i - 1]?.at ?? -1);

/** Goes through each time that a verse is recited in which something is said again. */
function inVerses(words: Word[], change: (said: Word[]) => Word[]): Word[] {
  if (!words.some(goesBack)) return words;
  const result: Word[] = [];
  for (let from = 0, to = 0; from < words.length; from = to) {
    const first = words[from];
    /** It starts anew with its first word, or where somebody who started in the middle goes back further. */
    const startsAnew = ({ at, para }: Word) => (hasPlace(first) && at !== undefined ? at < first.at || (para && at === first.at) : para);
    for (to = from + 1; to < words.length && words[to].quran === first.quran && !startsAnew(words[to]); ) to++;
    const said = words.slice(from, to);
    const isAnew = from > 0 && first.quran !== undefined && words[from - 1].quran === first.quran;
    if (!said.some(goesBack)) result.push(...said);
    else result.push(...change(isAnew && !first.para ? [{ ...first, para: true }, ...said.slice(1)] : said));
  }
  return result;
}

/** The words that are shown, with the times of those that are said again. */
function together(shown: Word[], again: Word[]): Word[] {
  const times = new Map<number, Stretch[]>();
  for (const { at, start, end } of again) if (at !== undefined) times.set(at, [...(times.get(at) ?? []), { start, end }]);
  return shown.map(({ again: _, ...w }) => {
    const repeats = w.at === undefined ? undefined : times.get(w.at);
    return repeats ? { ...w, repeats } : w;
  });
}

/**
 * Which of the words that are said in one verse are shown: each place once, and in the order of the text. `at` is their place
 * in it; the first one that is said comes before all others.
 */
export function shownOf<W extends { at: number }>(said: readonly W[]): W[] {
  let shown: W[] = [];
  for (let from = 0, to = 0; from < said.length; from = to) {
    for (to = from + 1; to < said.length && said[to].at === said[to - 1].at + 1; ) to++;
    const go = said.slice(from, to);
    const [reached, last] = [shown.at(-1)?.at ?? -1, go[go.length - 1].at];
    const wasLeftOut = ({ at }: W) => at < reached && !shown.some((w) => w.at === at);
    /** From there on, the words of this time are shown. */
    let since = reached + 1;
    // The verse is over when its end was said for the last time. Its start stays where that was said first.
    if (last === reached && to === said.length) since = Math.max(go[0].at, shown[0].at + 1);
    // Words that were left out before come with all that is after them, or the times would be out of order.
    else if (last >= reached) since = go.find(wasLeftOut)?.at ?? since;
    shown = [...shown.filter(({ at }) => at < since), ...go.filter(({ at }) => at >= since)];
  }
  return shown;
}
