import { createContext, useContext } from "react";

// Looking for something by what it's called.

/** Without capitals, accents and signs, which nobody types to find something: "Al-Qur’an" → "al quran" */
export const plain = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\p{M}’'`]/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}:]+/gu, " ")
    .trim();

/** What was typed, word by word. */
export const wordsOf = (query: string) => plain(query).split(" ").filter(Boolean);

/** Whether all of the words are somewhere in a text, also within others: "tebal" is in "Ketebalan". */
export function isFound(words: readonly string[], text: string) {
  const all = plain(text);
  return words.every((word) => all.includes(word));
}

/** A text in parts, every other one of them (the 2nd, the 4th…) being one of the words. */
export function partsOf(text: string, words: readonly string[]): string[] {
  if (!words.length) return [text];
  const sought = words.toSorted((a, b) => b.length - a.length).map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
  return text.split(new RegExp(`(${sought.join("|")})`, "iu"));
}

/** The words that are being looked for, for those who show what they were found in. */
export const SoughtContext = createContext<readonly string[]>([]);

/** A name, with what was looked for marked in it. */
export function Marked({ children }: { children: string }) {
  const sought = useContext(SoughtContext);
  const parts = partsOf(children, sought);
  if (parts.length === 1) return children;
  return parts.map((part, i) => (i % 2 ? <mark key={i} className="rounded-xs bg-kumo-brand/20 text-inherit">{part}</mark> : part));
}
