import { describe, expect, test } from "vitest";
import { clipAt, type Clip, cutFrom, fromFile, joined, partsBetween, peaksIn, recut, secondsOf, splitAt, toFile, trimmed, withPart } from "./clips.ts";
import type { Word } from "./types.ts";

const word = (text: string, start: number, end = start + 0.5, more: Partial<Word> = {}): Word => ({ text, start, end, lang: "id", conf: 0, ...more });
/** 10 to 20 and 50 to 60 of a file of 100 seconds. */
const TWO: Clip[] = [
  { start: 10, end: 20 },
  { start: 50, end: 60 },
];

describe("times", () => {
  test("lead to the file and back", () => {
    expect(secondsOf(TWO)).toBe(20);
    for (const [out, file] of [[0, 10], [4.5, 14.5], [10, 50], [19, 59]]) {
      expect(toFile(TWO, out)).toBe(file);
      expect(fromFile(TWO, file)).toBe(out);
    }
    // what was cut away is where it was, and nothing is after the end
    expect([fromFile(TWO, 3), fromFile(TWO, 30), fromFile(TWO, 99)]).toEqual([0, 10, 20]);
    expect([toFile(TWO, 20), toFile(TWO, 25)]).toEqual([60, 60]);
  });

  test("where two parts meet, the second one starts, also when a player rounds the time", () => {
    expect([clipAt(TWO, 9.99), clipAt(TWO, 9.9995), clipAt(TWO, 10), clipAt(TWO, 30)]).toEqual([0, 1, 1, 1]);
  });

  test("give the parts of the file between them", () => {
    expect(partsBetween(TWO, 5, 12)).toEqual([{ start: 15, end: 20 }, { start: 50, end: 52 }]);
    expect(partsBetween(TWO, 11, 12)).toEqual([{ start: 51, end: 52 }]);
    expect(partsBetween([{ start: 0, end: 5 }, { start: 5, end: 9 }], 1, 8)).toEqual([{ start: 1, end: 8 }]);
  });
});

describe("parts", () => {
  test("are split, but not where they start or end", () => {
    expect(splitAt(TWO, 4)).toEqual([{ start: 10, end: 14 }, { start: 14, end: 20 }, TWO[1]]);
    expect([splitAt(TWO, 0), splitAt(TWO, 0.05), splitAt(TWO, 10), splitAt(TWO, 20)]).toEqual([null, null, null, null]);
  });

  test("start and end where they are dragged to, up to those next to them", () => {
    expect(trimmed(TWO, 0, -1, 3.0004, 100)).toEqual({ start: 13, end: 20 });
    expect(trimmed(TWO, 0, 1, 12, 100)).toEqual({ start: 10, end: 32 });
    expect(trimmed(TWO, 1, -1, -40, 100)).toEqual({ start: 20, end: 60 });
    expect(trimmed(TWO, 0, 1, 40, 100)).toEqual({ start: 10, end: 50 });
    // No further than the file goes, whose length isn't rounded, and something is always left.
    expect([trimmed(TWO, 0, -1, -90, 100), trimmed(TWO, 1, 1, 90, 99.98765)]).toEqual([{ start: 0, end: 20 }, { start: 50, end: 99.98765 }]);
    expect([trimmed(TWO, 0, -1, 90, 100), trimmed(TWO, 1, 1, -90, 100)]).toEqual([{ start: 19.9, end: 20 }, { start: 50, end: 50.1 }]);
    expect(trimmed([{ start: 0, end: 100 }], 0, 1, -7, 100)).toEqual({ start: 0, end: 93 });
  });

  test("that are cut away can come back", () => {
    expect(cutFrom(TWO, 100)).toEqual([{ start: 0, end: 10 }, { start: 20, end: 50 }, { start: 60, end: 100 }]);
    expect(withPart(TWO, { start: 20, end: 50 })).toEqual([{ start: 10, end: 60 }]);
    expect(withPart(TWO, { start: 60, end: 100 })).toEqual([TWO[0], { start: 50, end: 100 }]);
    expect(cutFrom([{ start: 0, end: 40 }, { start: 40, end: 100 }], 100)).toEqual([]);
  });

  test("close to each other are heard as one", () => {
    expect(joined([{ start: 0, end: 5 }, { start: 6, end: 9 }, { start: 15, end: 20 }], 2)).toEqual([{ start: 0, end: 9 }, { start: 15, end: 20 }]);
  });

  test("keep their loudness", () => {
    const peaks = Uint8Array.from({ length: 2000 }, (_, i) => i / 20);
    const cut = peaksIn(peaks, TWO);
    expect(cut).toHaveLength(400);
    expect([cut[0], cut[199], cut[200], cut[399]]).toEqual([10, 19, 50, 59]);
  });
});

describe("words", () => {
  const words = [word("satu", 5, 5.5, { para: true }), word("dua", 12), word("tiga", 30, 30.5, { para: true }), word("empat", 49.9), word("lima", 55)];

  test("move with their part, and the others are kept aside", () => {
    const cut = recut({ words, away: [] }, undefined, TWO);
    expect(cut.words.map((w) => [w.text, +w.start.toFixed(3), +w.end.toFixed(3)])).toEqual([["dua", 2, 2.5], ["empat", 10, 10.4], ["lima", 15, 15.5]]);
    expect(cut.away.map((w) => [w.text, w.start])).toEqual([["satu", 5], ["tiga", 30]]);
    // the paragraphs that lost their start still start
    expect(cut.words.map((w) => w.para)).toEqual([true, true, undefined]);
  });

  test("come back to their times", () => {
    const back = recut(recut({ words, away: [] }, undefined, TWO), TWO, undefined);
    expect(back.away).toEqual([]);
    expect(back.words.map((w) => w.text)).toEqual(["satu", "dua", "tiga", "empat", "lima"]);
    back.words.forEach((w, i) => i !== 3 && expect(w.start).toBeCloseTo(words[i].start, 9));
  });

  test("that don't move stay the same", () => {
    const cut = recut({ words, away: [] }, undefined, [{ start: 0, end: 40 }, { start: 52, end: 100 }]);
    expect(cut.words.slice(0, 3).every((w, i) => w === words[i])).toBe(true);
  });

  test("a reference stays with its verse", () => {
    const verse = [word("الحمد", 18, 20, { lang: "ar", quran: "1:2" }), word("(QS Al-Fatihah: 2)", 20, 21.5, { quran: "1:2" }), word("lalu", 21)];
    const cut = recut({ words: verse, away: [] }, undefined, [{ start: 0, end: 20 }]);
    expect(cut.words.map((w) => w.text)).toEqual(["الحمد", "(QS Al-Fatihah: 2)"]);
    expect(recut(cut, [{ start: 0, end: 20 }]).words.map((w) => w.text)).toEqual(["الحمد", "(QS Al-Fatihah: 2)", "lalu"]);
  });

  test("that are said again take the place of those that are cut away, and give it back", () => {
    const say = (text: string, start: number, at: number, more: Partial<Word> = {}) => word(text, start, start + 0.5, { lang: "ar", quran: "1:2", timed: true, at, ...more });
    const verse = [say("ا", 1, 0, { para: true }), say("ب", 2, 1, { repeats: [{ start: 12, end: 12.5 }] }), say("ت", 3, 2, { repeats: [{ start: 13, end: 13.5 }] }), say("ث", 14, 3)];
    const times = (words: Word[]) => words.map(({ text, start, repeats }) => [text, start, ...(repeats ?? []).map((time) => time.start)]);
    // The first time of the second word is gone, and everything after that is a second earlier. The third has to come after it.
    const without = [{ start: 0, end: 1.8 }, { start: 2.8, end: 100 }];
    const cut = recut({ words: verse, away: [] }, undefined, without);
    expect(times(cut.words)).toEqual([["ا", 1], ["ب", 11], ["ت", 12, 2], ["ث", 13]]);
    expect(times(recut(cut, without, undefined).words)).toEqual(times(verse));
    // Also if nothing is left that is said twice.
    const shorter = [{ start: 0, end: 1.8 }, { start: 3.8, end: 100 }];
    const once = recut({ words: verse, away: [] }, undefined, shorter);
    expect(times(once.words)).toEqual([["ا", 1], ["ب", 10], ["ت", 11], ["ث", 12]]);
    expect(times(recut(once, shorter, undefined).words)).toEqual(times(verse));
  });
});
