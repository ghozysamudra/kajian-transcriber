import { ayahsIn } from "../pipeline/ayahs.ts";
import { withoutRepeats } from "../pipeline/repeats.ts";
import { isReference, isUnsure, lengthOf } from "../pipeline/text.ts";
import type { Stretch, Word } from "../pipeline/types.ts";
import { type Reference, SURAH_LENGTHS, SURAH_NAMES } from "./surahs.ts";

// A recitation as a list of verses, and what somebody can change about them.

/** A verse that is recited, or something else that is said: words[from..to). */
export interface Row {
  from: number;
  to: number;
  /** The surah and the verse; verse 0 is the basmalah in front of the surah. */
  surah?: number;
  ayah?: number;
  /** Too much of it was heard as something else. */
  unsure?: boolean;
  /** Verses that would have to come before it, as the surah goes on after them. */
  missing?: Reference;
}

/** Lists what is recited in these words. */
export function rowsOf(words: Word[]): Row[] {
  const rows: Row[] = [];
  const others = (from: number, to: number) => {
    for (let i = from; i < to; i++) {
      if (i === from || words[i].para) rows.push({ from: i, to: i + 1 });
      else rows[rows.length - 1].to = i + 1;
    }
  };
  let at = 0;
  let last: { surah: number; ayah: number } | undefined;
  for (const { ref, from, to: end } of ayahsIn(words)) {
    others(at, from);
    // The reference to a verse stands after it.
    const to = words[end] && isReference(words[end]) ? end + 1 : end;
    const [surah, ayah] = ref.split(":").map(Number);
    const goesOn = last?.surah === surah && ayah > last.ayah + 1;
    rows.push({
      from,
      to,
      surah,
      ayah,
      ...(words.slice(from, end).some((w) => isUnsure(w) && !w.again) && { unsure: true }),
      ...(goesOn && last && { missing: { surah, ayah: last.ayah + 1, last: ayah - 1 } }),
    });
    at = to;
    last = { surah, ayah };
  }
  others(at, words.length);
  return rows;
}

/** Verses that are recited in one go, and the row they start with. */
export interface Passage extends Reference {
  first: Row;
}

/** Divides a recitation into passages. Somebody who recites a verse again doesn't start anew. */
export function passagesOf(rows: Row[]): Passage[] {
  const passages: Passage[] = [];
  /** The basmalah in front of a surah. */
  let opening: Row | undefined;
  for (const row of rows) {
    const { surah, ayah } = row;
    if (!surah) continue;
    if (!ayah) {
      opening = row;
      continue;
    }
    const last = passages.at(-1);
    if (last?.surah === surah && ayah <= last.last + 1 && ayah >= last.ayah) last.last = Math.max(last.last, ayah);
    // All that is said before the first verse goes with it.
    else passages.push({ surah, ayah, last: ayah, first: !last ? rows[0] : opening?.surah === surah ? opening : row });
    opening = undefined;
  }
  return passages;
}

/** "Al-Mulk 1–10", or only the name if it's all of the surah. */
export function passageName({ surah, ayah, last }: Reference): string {
  const name = SURAH_NAMES[surah - 1];
  if (ayah === 1 && last === SURAH_LENGTHS[surah - 1]) return name;
  return `${name} ${last > ayah ? `${ayah}–${last}` : ayah}`;
}

/** What is recited, in short: "Al-Fatihah, Al-Mulk 1–10". */
export const summaryOf = (rows: Row[]): { passages: string[]; count: number; unsure: number } => ({
  passages: passagesOf(rows).map(passageName),
  count: rows.filter(({ ayah }) => ayah).length,
  unsure: rows.filter(({ unsure }) => unsure).length,
});

/** The words of a verse, recited from `start` to `end`: longer ones take more of the time. */
export function versed(texts: string[], ref: string, start: number, end: number): Word[] {
  const total = texts.reduce((sum, text) => sum + lengthOf(text), 0);
  let time = start;
  return texts.map((text, i) => {
    const from = time;
    time = Math.min(end, from + ((end - start) * lengthOf(text)) / total);
    return { text, start: from, end: time, lang: "ar", conf: 0, quran: ref, guessed: true, ...(i === 0 && { para: true }) };
  });
}

/** Nobody recites a letter in less than this (s). */
const PACE = 0.05;

/** Words that go before words[row.from]: verses that weren't heard, by their references, with the text of each. */
export function filledIn(words: Word[], row: Row, refs: string[], texts: string[][]): { from: number; to: number; next: Word[] } {
  const before = words[row.from - 1];
  const need = texts.flat().reduce((sum, text) => sum + lengthOf(text) * PACE, 0);
  /** Lays the verses out one after the other. */
  const lay = (each: [ref: string, texts: string[]][], start: number, end: number) => {
    const total = each.reduce((sum, [, list]) => sum + lengthOf(list.join("")), 0);
    let time = start;
    return each.flatMap(([ref, list]) => {
      const from = time;
      time = from + ((end - start) * lengthOf(list.join(""))) / total;
      return versed(list, ref, from, time);
    });
  };
  const missing = refs.map((ref, i): [string, string[]] => [ref, texts[i]]);
  const [start, end] = [before?.end ?? 0, words[row.from].start];
  if (end - start >= need) return { from: row.from, to: row.from, next: lay(missing, start, end) };

  // Without a gap for them, they were taken for a part of the verse before or after: the times of all are looked for again.
  let first = row.from;
  while (first > 0 && before?.quran && words[first - 1].quran === before.quran) first--;
  const own = (from: number, to: number): [string, string[]][] => (to > from ? [[words[from].quran as string, words.slice(from, to).filter((w) => !isReference(w)).map((w) => w.text)]] : []);
  return { from: first, to: row.to, next: lay([...own(first, row.from), ...missing, ...own(row.from, row.to)], words[first].start, words[row.to - 1].end) };
}

/** A word lasts at least this long (s). */
const LEAST = 0.05;

/** Lets words start and end when somebody says. Those in between stay where they are, unless they don't fit any more. */
export function retimed(words: Word[], start: number, end: number): Word[] {
  const [first, last] = [words[0], words[words.length - 1]];
  const fits = words.length > 1 ? start < first.end - LEAST && end > last.start + LEAST : end > start;
  const scale = (end - start) / Math.max(LEAST, last.end - first.start);
  const moved = (time: Stretch): Stretch => ({ start: start + (time.start - first.start) * scale, end: start + (time.end - first.start) * scale });
  const next = fits
    ? withoutRepeats(words, (time) => time.start < start || time.start >= end)
    : words.map((w) => ({ ...w, ...moved(w), ...(w.repeats && { repeats: w.repeats.map(moved) }), timed: w.timed ?? false }));
  next[0] = { ...next[0], start, timed: "hand" };
  next[next.length - 1] = { ...next[next.length - 1], end, timed: "hand" };
  return next;
}

/** Between which times a verse may start and end: what is beside it can give way, but not disappear. */
export const limitsOf = (words: Word[], { from, to }: Row, duration: number) => ({
  min: words[from - 1] ? words[from - 1].start + LEAST : 0,
  max: words[to] ? words[to].end - LEAST : Math.max(duration, words[to - 1].end),
});

/** Lets words[row.from..row.to), or `own` in their place, start and end when somebody says, and what is beside them give way. */
export function withTimes(words: Word[], row: Row, start: number, end: number, own = words.slice(row.from, row.to)): { from: number; to: number; next: Word[] } {
  const [before, after] = [words[row.from - 1], words[row.to]];
  const [cutBefore, cutAfter] = [before && before.end > start, after && after.start < end];
  return {
    from: cutBefore ? row.from - 1 : row.from,
    to: cutAfter ? row.to + 1 : row.to,
    next: [...(cutBefore ? [{ ...before, end: start }] : []), ...retimed(own, start, end), ...(cutAfter ? [{ ...after, start: end }] : [])],
  };
}
