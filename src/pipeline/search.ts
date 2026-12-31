import type { Word } from "./types.ts";

const pattern = (query: string) => new RegExp(query.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+"), "giu");

/** Where `query` occurs in the transcript, also inside words and across them, as ranges of whole words. */
export function search(words: Word[], query: string): { from: number; to: number }[] {
  if (!query.trim()) return [];
  const ends: number[] = [];
  let length = 0;
  for (const w of words) ends.push((length += w.text.length + 1));
  const text = words.map((w) => w.text).join(" ");

  const found: { from: number; to: number }[] = [];
  let word = 0;
  for (const match of text.matchAll(pattern(query))) {
    while (ends[word] <= match.index) word++;
    let to = word;
    while (ends[to] < match.index + match[0].length) to++;
    const last = found.at(-1);
    if (last && last.to > word) last.to = to + 1;
    else found.push({ from: word, to: to + 1 });
  }
  return found;
}

/** The text of some words with every occurrence of `query` replaced. */
export const replaced = (words: Word[], query: string, by: string) =>
  words
    .map((w) => w.text)
    .join(" ")
    .replace(pattern(query), () => by);
