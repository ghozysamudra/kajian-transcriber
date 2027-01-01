import { isArabic, isReference, plain, tokensOf } from "./text.ts";
import type { Lang, Stretch, Word } from "./types.ts";

/**
 * Gives edited text the times of the words it replaces: words that are still there keep theirs, and new ones share the
 * time of what they replaced (or the pause they were typed into) by length.
 */
export function retime(old: Word[], text: string): Word[] {
  const tokens = tokensOf(text);
  if (tokens.length === 0 || old.length === 0) return [];

  // longest common subsequence of old words and tokens
  const same = (i: number, j: number) => old[i].text === tokens[j] || (plain(old[i].text) !== "" && plain(old[i].text) === plain(tokens[j]));
  const [n, m] = [old.length, tokens.length];
  const length = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      length[i][j] = same(i, j) ? length[i + 1][j + 1] + 1 : Math.max(length[i + 1][j], length[i][j + 1]);
    }
  }

  const words: Word[] = [];
  let [i, j] = [0, 0];
  while (i < n || j < m) {
    if (i < n && j < m && same(i, j)) {
      words.push(old[i].text === tokens[j] ? old[i] : { ...old[i], text: tokens[j] });
      i++;
      j++;
      continue;
    }
    const [i0, j0] = [i, j];
    while ((i < n || j < m) && !(i < n && j < m && same(i, j))) {
      if (j >= m || (i < n && length[i + 1][j] >= length[i][j + 1])) i++;
      else j++;
    }
    if (j > j0) words.push(...spread(old, i0, i, tokens.slice(j0, j)));
  }

  // What the first word stood for stays with whatever is first now.
  const { para, cue } = old[0];
  return words.map((w, k) => {
    if (k === 0) return w.para === para && w.cue === cue ? w : { ...w, para, cue };
    return w.para ? { ...w, para: undefined } : w;
  });
}

/** New tokens in the place of old[from..to). */
function spread(old: Word[], from: number, to: number, tokens: string[]): Word[] {
  let [start, end] = from < to ? [old[from].start, old[to - 1].end] : [old[from - 1]?.end ?? old[from].start, old[from]?.start ?? old[from - 1].end];
  if (end - start < 0.08 * tokens.length) {
    // Typed between two words without a pause: take some time from the word before, or after.
    const next = old[to];
    const room = from === to && from > 0 ? old[from - 1] : undefined;
    if (room) start = Math.max(room.start, start - 0.08 * tokens.length);
    else if (next) end = Math.min(next.end, start + 0.08 * tokens.length);
  }
  const near = old[from] ?? old[from - 1];
  const latin = (near.lang !== "ar" ? near : [...old.slice(0, from).reverse(), ...old.slice(from)].find((w) => w.lang !== "ar"))?.lang ?? "id";
  // A word that is corrected in a verse of the Qur'an still belongs to it, as does one that was missing.
  const [first, last] = from < to ? [old[from], old[to - 1]] : [old[from - 1], old[from]];
  const quran = first?.quran === last?.quran && first && !isReference(first) ? first.quran : undefined;
  const total = tokens.reduce((sum, t) => sum + t.length + 1, 0);
  /** Shares a time among them, by length. */
  const shares = (start: number, end: number): Stretch[] => {
    let at = start;
    return tokens.map((text) => ({ start: at, end: (at += ((end - start) * (text.length + 1)) / total) }));
  };
  const own = shares(start, end);
  // A reciter who went back to all that they take the place of says them again too.
  const [count, isOne] = [first?.repeats?.length, to - from === tokens.length];
  const isAgain = quran && from < to && count && old.slice(from, to).every(({ repeats }) => repeats?.length === count);
  const again = isAgain ? (first.repeats ?? []).map((time, k) => shares(time.start, last.repeats?.[k].end ?? time.end)) : [];
  return tokens.map((text, k) => {
    const lang: Lang = isArabic(text) ? "ar" : /\p{L}/u.test(text) ? latin : near.lang;
    const place = isOne ? old[from + k].at : undefined;
    return {
      text,
      ...own[k],
      lang,
      conf: 0,
      ...(quran && lang === "ar" && { quran }),
      ...(place !== undefined && { at: place }),
      ...(again.length > 0 && { repeats: again.map((times) => times[k]) }),
    };
  });
}
