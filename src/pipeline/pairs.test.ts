import { describe, expect, test } from "vitest";
import { projectTranslatedWords, segmentForTranslation } from "../translate/segment.ts";
import { buildCues, CUE_DEFAULTS, cueLines, readingSpeed } from "./cues.ts";
import { isSaidAlready, pairUp, secondsIn } from "./pairs.ts";
import type { Lang, Word } from "./types.ts";

/** Words of half a second each, one after the other. */
const say = (text: string, { from = 0, lang = "id" as Lang, each = 0.5 } = {}): Word[] =>
  text.split(" ").map((word, i) => ({ text: word, start: from + i * each, end: from + (i + 1) * each, lang, conf: -0.1 }));

/** A translation as the app makes it, sentence by sentence. */
function translated(words: Word[], sentences: string[], lang: Lang): Word[] {
  const segments = segmentForTranslation(words, lang);
  expect(segments).toHaveLength(sentences.length);
  return segments.flatMap((segment, i) => projectTranslatedWords(segment, sentences[i], lang, words));
}

const textOf = (words: readonly { text: string }[]) => words.map(({ text }) => text).join(" ");
const shown = (words: Word[], parts: { from: number; to: number }[], others: Word[]) =>
  pairUp(words, parts, others).map(({ from, to }) => textOf(others.slice(from, to)));

describe("a translation beside the text", () => {
  const words = [...say("Ilmu itu cahaya."), ...say("Maka carilah ia sampai akhir hayat.", { from: 2 })];

  test("starts a sentence with the one it translates, however long it is", () => {
    const others = translated(words, ["Knowledge is, as all of them used to say to us again and again, a light.", "So seek it."], "en");
    expect(shown(words, [{ from: 0, to: 3 }, { from: 3, to: 9 }], others)).toEqual(["Knowledge is, as all of them used to say to us again and again, a light.", "So seek it."]);
  });

  test("stays with its sentence when it takes more time than that has", () => {
    const quick = [...say("Ya."), ...say("Baik, kita mulai.", { from: 0.5 })];
    const others = translated(quick, ["Yes, of course, that is how it is, as I said.", "Good, let us begin."], "en");
    expect(Math.max(...others.slice(0, 11).map(({ end }) => end))).toBeGreaterThan(0.9);
    expect(shown(quick, [{ from: 0, to: 1 }, { from: 1, to: 4 }], others)).toEqual(["Yes, of course, that is how it is, as I said.", "Good, let us begin."]);
  });

  test("is divided where it reads well, near the same time", () => {
    const sentence = say("Barang siapa menempuh jalan untuk mencari ilmu, Allah mudahkan baginya jalan menuju surga.");
    const others = translated(sentence, ["Whoever takes a path to seek some knowledge, Allah makes easy for him a path to Paradise."], "en");
    expect(shown(sentence, [{ from: 0, to: 6 }, { from: 6, to: 13 }], others)).toEqual(["Whoever takes a path to seek some knowledge,", "Allah makes easy for him a path to Paradise."]);
  });

  test("has something for every part in which something of it is said", () => {
    const sentence = say("satu dua tiga empat lima enam");
    const others = translated(sentence, ["one, two three"], "en");
    const parts = sentence.map((_, i) => ({ from: i, to: i + 1 }));
    const found = shown(sentence, parts, others);
    expect(found.join(" ").split(" ").filter(Boolean)).toEqual(["one,", "two", "three"]);
  });

  test("is only there as far as it goes, and not for what was deleted", () => {
    const parts = [{ from: 0, to: 3 }, { from: 3, to: 9 }];
    expect(shown(words, parts, say("Knowledge is light.", { lang: "en" }))).toEqual(["Knowledge is light.", ""]);
    expect(shown(words, parts, [])).toEqual(["", ""]);
    const late = say("Selesai.", { from: 60 });
    expect(shown(late, [{ from: 0, to: 1 }], [...say("Deleted there.", { from: 30, lang: "en" }), ...say("Done.", { from: 60, lang: "en" })])).toEqual(["Done."]);
  });

  test("isn't shown where it says the same", () => {
    expect(isSaidAlready(say("The same."), say("the same", { lang: "en" }))).toBe(true);
    expect(isSaidAlready(say("It was corrected.", { lang: "en" }), say("It is corrected.", { lang: "en" }))).toBe(true);
    expect(isSaidAlready(say("Kata الصلاة"), say("The word الصلاة", { lang: "en" }))).toBe(false);
    expect(secondsIn(words, [{ from: 0, to: 3 }], words)).toEqual([undefined]);
  });
});

describe("subtitles in two languages", () => {
  const words = [...say("Ilmu itu cahaya."), ...say("Maka carilah ia.", { from: 2 })];
  const others = translated(words, ["Knowledge is light.", "So seek it."], "en");

  test("have the other one below", () => {
    const cues = buildCues(words, CUE_DEFAULTS, undefined, undefined, others);
    expect(cues.map((cue) => cueLines(words, cue).map(textOf))).toEqual([
      ["Ilmu itu cahaya.", "Knowledge is light."],
      ["Maka carilah ia.", "So seek it."],
    ]);
    const [top, below] = cueLines(words, cues[1]);
    expect(top.every((w) => !w.below && w.index >= 0)).toBe(true);
    expect(below.every((w) => w.below && w.index === -1 && w.lang === "en")).toBe(true);
    expect(cues[1].second?.from).toBe(3);
  });

  test("are divided as they would be in one", () => {
    const placesOf = (others?: Word[]) => buildCues(words, CUE_DEFAULTS, undefined, undefined, others).map(({ from, to, start, end }) => [from, to, start, end]);
    expect(placesOf(others)).toEqual(placesOf());
  });

  test("are as fast as the longer of the two", () => {
    const long = translated(words, ["Knowledge is a light that shows everybody the way that they should go.", "So seek it."], "en");
    const [cue] = buildCues(words, CUE_DEFAULTS, undefined, undefined, long);
    expect(readingSpeed(words, cue)).toBeGreaterThan(3 * readingSpeed(words, { ...cue, second: undefined }));
  });

  test("keep to the translation that a verse has already", () => {
    const verse: Word[] = [...say("قُلْ هُوَ", { lang: "ar" }).map((w) => ({ ...w, quran: "112:1" }))];
    const [cue] = buildCues(verse, CUE_DEFAULTS, undefined, undefined, say("Say: He is", { lang: "en", each: 0.33 }));
    expect(cue.verse).toBeDefined();
    expect(cue.second).toBeUndefined();
  });
});
