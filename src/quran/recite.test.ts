import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { ayahsIn } from "../pipeline/ayahs.ts";
import { buildCues, CUE_DEFAULTS, cueLines, cueStats, spokenAt, spokenIn, withoutReturns } from "../pipeline/cues.ts";
import { folded } from "../pipeline/repeats.ts";
import { isArabic } from "../pipeline/text.ts";
import type { Word } from "../pipeline/types.ts";
import { readCorpus } from "./corpus.ts";
import { followRecitation } from "./recite.ts";
import { filledIn, limitsOf, retimed, rowsOf, summaryOf, versed, withTimes } from "./rows.ts";
import { SURAH_LENGTHS, SURAH_NAMES } from "./surahs.ts";

const corpus = readCorpus(readFileSync(new URL("./quran-simple.txt", import.meta.url), "utf8"));
const textsOf = (ref: string) => {
  const [surah, ayah] = ref.split(":").map(Number);
  // Verse 0 is the basmalah.
  const [s, a] = ayah === 0 ? [1, 1] : [surah, ayah];
  return corpus.words.filter((_, i) => corpus.surah[i] === s && corpus.ayah[i] === a);
};
const bare = (text: string) => text.replace(/\p{M}/gu, "");

/** What is heard when these are recited one after the other, two words a second: verses as "112:1", or other words. */
function hear(...parts: string[]): Word[] {
  const texts = parts.flatMap((part) => (/^\d+:\d+$/.test(part) ? textsOf(part).map(bare) : part.split(" ")));
  return texts.map((text, i) => ({ text, start: i / 2, end: i / 2 + 0.45, lang: isArabic(text) ? "ar" : "id", conf: -0.1 }));
}
const refs = (words: Word[]) => words.map((w) => w.quran ?? "-").filter((ref, i, all) => ref !== all[i - 1]);
const textOf = (words: Word[], ref: string) => words.filter((w) => w.quran === ref && !w.again).map((w) => w.text);

describe("following a recitation", () => {
  test("puts every verse of a surah in place, with its exact text", () => {
    const verses = ["112:0", "112:1", "112:2", "112:3", "112:4"];
    const words = followRecitation(corpus, hear(...verses));
    expect(refs(words)).toEqual(verses);
    for (const ref of verses) expect(textOf(words, ref)).toEqual(textsOf(ref));
    // Each starts anew.
    expect(words.filter((w) => w.para).length).toBe(verses.length);
  });

  test("goes from one surah to the next", () => {
    const verses = ["1:1", "1:2", "1:3", "1:4", "1:5", "1:6", "1:7", "108:0", "108:1", "108:2", "108:3"];
    expect(refs(followRecitation(corpus, hear(...verses)))).toEqual(verses);
  });

  test("a word that was heard wrong, twice or not at all doesn't change the text", () => {
    const heard = hear("97:0", "97:1", "97:2", "97:3", "97:4", "97:5");
    const wrong = heard.flatMap((w, i) => (i === 7 ? [] : i === 12 ? [{ ...w, text: "كتاب" }] : [w]));
    const words = followRecitation(corpus, wrong);
    for (const ref of ["97:1", "97:2", "97:3", "97:4", "97:5"]) expect(textOf(words, ref)).toEqual(textsOf(ref));
  });

  test("what is recited again is no verse of its own", () => {
    const [first, ...others] = ["67:1", "67:2", "67:3"];
    const heard = hear(first, textsOf("67:2").slice(0, 6).map(bare).join(" "), ...others);
    const words = followRecitation(corpus, heard);
    expect(refs(words)).toEqual(["67:1", "67:2", "67:3"]);
    expect(textOf(words, "67:2")).toEqual(textsOf("67:2"));
    expect(words.some((w) => w.again)).toBe(true);
  });

  test("what is said around it stays as it was heard", () => {
    const words = followRecitation(corpus, hear("اعوذ بالله من الشيطان الرجيم", "112:0", "112:1", "112:2", "112:3", "112:4", "صدق الله العظيم"));
    expect(refs(words)).toEqual(["-", "112:0", "112:1", "112:2", "112:3", "112:4", "-"]);
  });

  test("follows a surah that somebody chose, also where the same verse is in another one", () => {
    const verse = "77:19";
    expect(textsOf("83:10")).toEqual(textsOf(verse));
    expect(refs(followRecitation(corpus, hear(verse), { surah: 83 }))).toEqual(["83:10"]);
    expect(refs(followRecitation(corpus, hear(verse), { surah: 77 }))[0]).toMatch(/^77:/);
  });

  test("finds no verses in a talk", () => {
    const talk = hear("jadi para ulama menjelaskan bahwa ilmu itu cahaya yang diberikan kepada hati orang yang bertakwa");
    expect(followRecitation(corpus, talk).map((w) => w.text)).toEqual(talk.map((w) => w.text));
    expect(refs(followRecitation(corpus, talk))).toEqual(["-"]);
  });
});

describe("a reciter who goes back within a verse", () => {
  /** What is heard of a verse: its words from one number to another, one a second, and a breath of two seconds after each part. */
  function goes(ref: string, ...parts: [from: number, to?: number][]) {
    const all = textsOf(ref).map(bare);
    let at = 0;
    const heard = parts.flatMap(([from, to = all.length]) => {
      const part = Array.from({ length: to - from }, (_, k) => ({ place: from + k, start: at + k }));
      at += part.length + 2;
      return part;
    });
    const words = followRecitation(corpus, heard.map(({ place, start }): Word => ({ text: all[place], start, end: start + 0.8, lang: "ar", conf: -0.1 })));
    return { heard, words: folded(words.map(({ guessed: _, ...w }): Word => ({ ...w, timed: true }))) };
  }
  const textIn = (words: Word[], from: number, to: number) => words.slice(from, to).map((w) => w.text);

  test("says the words again that are there already, and the mark goes back to them", () => {
    const { heard, words } = goes("2:185", [0, 9], [5, 14]);
    expect(words.map((w) => w.text)).toEqual(textsOf("2:185").slice(0, 14));
    expect(words.map((w) => w.repeats?.length ?? 0)).toEqual(Array.from({ length: 14 }, (_, i) => (i >= 5 && i < 9 ? 1 : 0)));
    const cues = buildCues(words, CUE_DEFAULTS);
    expect(cues).toHaveLength(1);
    expect(heard.map(({ start }) => spokenAt(words, cues[0], start + 0.4))).toEqual(heard.map(({ place }) => place));
    // While the reciter breathes, it stays on the last word.
    expect(spokenAt(words, cues[0], 10)).toBe(8);
  });

  test("gets a subtitle back that was there before", () => {
    const { heard, words } = goes("2:185", [0, 9], [3, 20]);
    const options = { ...CUE_DEFAULTS, ayahs: false, maxWords: 4 };
    const cues = buildCues(words, options);
    expect(cues.some((cue) => cue.again)).toBe(true);
    cues.slice(1).forEach((cue, i) => expect(cue.start).toBeGreaterThanOrEqual(cues[i].end));
    for (const { place, start } of heard) {
      const shown = cues.find((cue) => cue.start <= start + 0.4 && cue.end > start + 0.4);
      expect(shown && spokenAt(words, shown, start + 0.4)).toBe(place);
    }
    // Each is there once in a list, in the order of the text, and counts once.
    const list = withoutReturns(cues);
    expect(list.flatMap(({ from, to }) => textIn(words, from, to))).toEqual(words.map((w) => w.text));
    expect(cueStats(words, cues).count).toBe(list.length);
    expect(list.length).toBeLessThan(cues.length);
  });

  test("is followed as often as that happens, also at the end", () => {
    const { heard, words } = goes("67:2", [0, 6], [2, 6], [2], [8]);
    expect(words.map((w) => w.text)).toEqual(textsOf("67:2"));
    const [cue, ...others] = buildCues(words, CUE_DEFAULTS);
    expect(others).toEqual([]);
    expect(spokenIn(words, cue).map(({ index }) => index)).toEqual(heard.map(({ place }) => place));
  });

  test("is in the verse that it turns out to be, though others begin alike", () => {
    expect(textsOf("8:15").slice(0, 4)).toEqual(textsOf("8:45").slice(0, 4));
    const { heard, words } = goes("8:45", [0, 4], [2]);
    expect(refs(words)).toEqual(["8:45"]);
    expect(heard.map(({ start }) => spokenAt(words, buildCues(words, CUE_DEFAULTS)[0], start + 0.4))).toEqual(heard.map(({ place }) => place));
  });

  test("starts the verse anew if that is further back than the recording goes", () => {
    const { words } = goes("2:185", [6, 12], [2, 20]);
    expect(ayahsIn(words).map(({ from, to }) => textIn(words, from, to))).toEqual([textsOf("2:185").slice(6, 12), textsOf("2:185").slice(2, 20)]);
    words.slice(1).forEach((w, i) => expect(w.start).toBeGreaterThan(words[i].start));
  });
});

test("the length of every surah is that of its text", () => {
  expect(SURAH_LENGTHS.length).toBe(SURAH_NAMES.length);
  expect(SURAH_LENGTHS).toEqual(SURAH_NAMES.map((_, i) => corpus.ayah[corpus.surah.lastIndexOf(i + 1)]));
});

describe("the list of verses", () => {
  const verses = ["97:1", "97:2", "97:3", "97:4", "97:5"];
  const words = verses.flatMap((ref, i) => versed(textsOf(ref), ref, i * 10, i * 10 + 8)).map(({ guessed: _, ...w }): Word => ({ ...w, timed: true }));
  const without = (...missing: string[]) => words.filter((w) => !missing.includes(w.quran as string));

  test("has a row for each, and says what is missing between them", () => {
    expect(rowsOf(words).map((r) => `${r.surah}:${r.ayah}`)).toEqual(verses);
    const rows = rowsOf(without("97:2", "97:3"));
    expect(rows.map((r) => r.missing)).toEqual([undefined, { surah: 97, ayah: 2, last: 3 }, undefined]);
  });

  test("is told in short", () => {
    expect(summaryOf(rowsOf(words))).toEqual({ passages: ["Al-Qadr"], count: 5, unsure: 0 });
    expect(summaryOf(rowsOf(without("97:1", "97:5"))).passages).toEqual(["Al-Qadr 2–4"]);
    const unsure = words.map((w) => (w.quran === "97:3" ? { ...w, conf: -2 } : w));
    expect(summaryOf(rowsOf(unsure)).unsure).toBe(1);
  });

  test("a verse that was not heard is put into the gap", () => {
    const rest = without("97:3");
    const { from, to, next } = filledIn(rest, rowsOf(rest)[2], ["97:3"], [textsOf("97:3")]);
    expect(from).toBe(to);
    expect(next.map((w) => w.text)).toEqual(textsOf("97:3"));
    expect([next[0].start, next.at(-1)?.end]).toEqual([18, 30]);
    // When it is recited has to be found in the sound.
    expect(next.every((w) => w.guessed && w.timed === undefined)).toBe(true);
  });

  test("without a gap, the verses beside it make room", () => {
    const rest = without("97:3").map((w) => (w.start >= 30 ? { ...w, start: w.start - 12, end: w.end - 12 } : w));
    const { from, to, next } = filledIn(rest, rowsOf(rest)[2], ["97:3"], [textsOf("97:3")]);
    const all = [...rest.slice(0, from), ...next, ...rest.slice(to)];
    expect(rowsOf(all).map((r) => `${r.surah}:${r.ayah}`)).toEqual(verses);
    for (const ref of verses) expect(textOf(all, ref)).toEqual(textsOf(ref));
    all.slice(1).forEach((w, i) => expect(w.start).toBeGreaterThanOrEqual(all[i].start));
  });

  test("times that somebody set stay, and what is beside them gives way", () => {
    const row = rowsOf(words)[2];
    expect(limitsOf(words, row, 60).min).toBeLessThan(18);
    const { from, to, next } = withTimes(words, row, 17, 29);
    expect([from, to]).toEqual([row.from - 1, row.to]);
    expect(next[0].end).toBe(17);
    expect([next[1].start, next[1].timed, next.at(-1)?.end, next.at(-1)?.timed]).toEqual([17, "hand", 29, "hand"]);
  });

  test("words that don't fit into new times are laid out anew", () => {
    const own = words.filter((w) => w.quran === "97:3");
    const next = retimed(own, 40, 44);
    expect([next[0].start, next.at(-1)?.end]).toEqual([40, 44]);
    next.slice(1).forEach((w, i) => expect(w.start).toBeCloseTo(next[i].end));
  });

  test("what is said again in a verse moves with it, or is forgotten where it isn't in there any more", () => {
    const own = words.filter((w) => w.quran === "97:3").map((w, i, all): Word => (i === 1 ? { ...w, repeats: [{ start: all[3].start, end: all[3].start + 0.5 }] } : w));
    const [start, end] = [own[0].start, own[own.length - 1].end];
    // The same, ten seconds later and twice as long.
    const again = retimed(own, start + 10, start + 10 + 2 * (end - start))[1].repeats;
    expect(again?.[0].start).toBeCloseTo(start + 10 + 2 * (own[3].start - start));
    expect(again && again[0].end - again[0].start).toBeCloseTo(1);
    expect(retimed(own, start - 1, end)[1].repeats).toEqual(own[1].repeats);
    const late = own.map((w, i): Word => (i === 1 ? { ...w, repeats: [{ start: end + 1, end: end + 2 }] } : w));
    expect(retimed(late, start, end + 0.1)[1].repeats).toBeUndefined();
  });

  test("the basmalah in front of a surah is a subtitle without a number", () => {
    const opened = [...versed(textsOf("97:0"), "97:0", 0, 4), ...versed(textsOf("97:1"), "97:1", 5, 12)];
    const texts = buildCues(opened, CUE_DEFAULTS).map((cue) => cueLines(opened, cue)[0].map((w) => w.text).join(" "));
    expect(texts.length).toBe(2);
    expect(texts[0]).not.toContain("\uFD3F");
    expect(texts[1]).toContain("\uFD3F١\uFD3E");
  });
});
