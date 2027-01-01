import type { Facts } from "../pipeline/ayahs.ts";
import { lengthOf } from "../pipeline/text.ts";
import type { Corpus } from "./corpus.ts";

// What the verses mean, as QuranEnc.com publishes it.

/** The translations in the app, as they have to be named. */
export const EDITIONS = {
  id: { name: "Kementerian Agama RI", version: "1.0.1" },
  en: { name: "Saheeh International (Noor International Center)", version: "1.1.2" },
} as const;

/** The fields of a CSV file, row by row. */
function* rowsOf(csv: string): Generator<string[]> {
  // A field in quotes may hold commas, line ends, and quotes that are written twice.
  const field = /("[^"]*(?:""[^"]*)*"|[^,\r\n]*)(,|\r?\n|$)/g;
  let row: string[] = [];
  for (let match = field.exec(csv); match && field.lastIndex <= csv.length; match = field.exec(csv)) {
    const [all, text, end] = match;
    row.push(text.startsWith('"') ? text.slice(1, -1).replaceAll('""', '"') : text);
    if (end !== ",") {
      yield row;
      row = [];
    }
    if (all === "" || end === "") return;
  }
}

/** The translation by the surah and the verse, "2:183", without the signs of its footnotes, which are not shown. */
export function readTranslation(csv: string): Map<string, string> {
  const texts = new Map<string, string>();
  for (const [id, surah, ayah, text] of rowsOf(csv)) {
    if (/^\d+$/.test(id) && text) texts.set(`${surah}:${ayah}`, text.replace(/\[\d+\]|\u00AD/g, "").trim());
  }
  return texts;
}

/** Every verse by its number, "2:183", still without its meaning. */
export function factsOf(corpus: Corpus): Map<string, Facts> {
  const facts = new Map<string, Facts>();
  corpus.words.forEach((word, i) => {
    const ref = `${corpus.surah[i]}:${corpus.ayah[i]}`;
    const verse = facts.get(ref) ?? { words: [], letters: 0, meaning: {} };
    verse.words.push(word);
    verse.letters += lengthOf(word);
    facts.set(ref, verse);
  });
  return facts;
}
