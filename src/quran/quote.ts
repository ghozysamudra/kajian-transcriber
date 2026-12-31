import type { Word } from "../pipeline/types.ts";
import type { Verse } from "./find.ts";
import { citation } from "./surahs.ts";

/** The language that references are written in: the one spoken around the verses. */
export function citationLang(words: Word[], fallback: "id" | "en"): "id" | "en" {
  const count = { id: 0, en: 0, ar: 0 };
  for (const w of words) if (!w.quran) count[w.lang]++;
  return count.id === count.en ? fallback : count.id > count.en ? "id" : "en";
}

/** What ends a phrase in Arabic, and the same in Latin letters. */
const MARKS: Record<string, string> = { "،": ",", "؛": ";", "؟": "?", "۔": "." };
/** A reference takes this long to read, where there is a pause for it (s). */
const READING = 1.5;

/**
 * The words that take the place of words[verse.from..verse.to): the text of the Qur'an as it is written, with the
 * times at which it was said, and the reference if one is wanted.
 */
export function quote(words: Word[], verse: Verse, place = verse.places[0], cite: "id" | "en" | null = null): Word[] {
  const old = words.slice(verse.from, verse.to);
  const result: Word[] = place.words.map(({ text, start, end, ayah }) => ({ text, start, end, lang: "ar", conf: 0, quran: `${place.surah}:${ayah}` }));

  // Paragraphs and subtitles that started at one of the old words start at the word that is there now.
  old.forEach(({ para, cue, start }, i) => {
    if (!para && !cue) return;
    const at = i === 0 ? 0 : result.findIndex((w) => w.start >= start - 0.01);
    if (at >= 0) result[at] = { ...result[at], ...(para && { para }), ...(cue && { cue }) };
  });

  if (cite) {
    const last = result[result.length - 1];
    const marks = /[.,!?،؛؟۔]*$/.exec(old[old.length - 1].text)?.[0] ?? "";
    const next = words[verse.to]?.start ?? Infinity;
    result.push({
      text: citation(place, cite) + [...marks].map((mark) => MARKS[mark] ?? mark).join(""),
      start: last.end,
      end: Math.max(last.end, Math.min(next, last.end + READING)),
      lang: cite,
      conf: 0,
      quran: last.quran,
    });
  }
  return result;
}
