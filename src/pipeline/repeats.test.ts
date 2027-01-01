import { describe, expect, test } from "vitest";
import { folded, refolded, sayingsOf, shownOf, unfolded } from "./repeats.ts";
import type { Word } from "./types.ts";

/** Words that are said one a second. Each is named by its place in the verse, "a" being the first: "c'" is said again. */
const said = (text: string, at = 0): Word[] =>
  text.split(" ").map((t, i) => ({
    text: t[0],
    start: at + i,
    end: at + i + 0.8,
    lang: "ar",
    conf: 0,
    quran: "2:1",
    at: t.charCodeAt(0) - 97,
    timed: true,
    ...(i === 0 && { para: true }),
    ...(t.endsWith("'") && { again: true }),
  }));
/** When each word is said, and when else. */
const times = (words: Word[]) => words.map(({ text, start, para, repeats }) => `${para ? "¶" : ""}${text}${start}${repeats ? `+${repeats.map((r) => r.start).join("+")}` : ""}`).join(" ");

describe("what is said again within a verse", () => {
  test("is kept as the times of the words it repeats", () => {
    const words = folded(said("a b c d b' c' d' e f"));
    expect(times(words)).toBe("¶a0 b1+4 c2+5 d3+6 e7 f8");
    expect(words.every((w) => w.again === undefined)).toBe(true);
    expect(words[1].repeats).toEqual([{ start: 4, end: 4.8 }]);
  });

  test("also if it is the end, which is over when it was said for the last time", () => {
    expect(times(folded(said("a b c' d' c d")))).toBe("¶a0 b1 c4+2 d5+3");
  });

  test("however often a reciter goes back", () => {
    expect(times(folded(said("a b c b' c' b' c' b' c' a' b' c' d")))).toBe("¶a0+9 b1+3+5+7+10 c2+4+6+8+11 d12");
  });

  test("leaves everything else as it is", () => {
    const words = said("a b c");
    expect(folded(words)).toBe(words);
    expect(unfolded(words)).toBe(words);
    const two = [...said("a b"), ...said("c d c' d' e", 10).map((w) => ({ ...w, quran: "2:2" }))];
    const next = folded(two);
    expect(next[0]).toBe(two[0]);
    expect(times(next)).toBe("¶a0 b1 ¶c10+12 d11+13 e14");
    // A verse that is recited once more is another one, which its first word says.
    expect(times(folded([...said("a b a' b' c"), ...said("a b c b' c' d", 10)]))).toBe("¶a0+2 b1+3 c4 ¶a10 b11+13 c12+14 d15");
    // What was corrected in the meantime is not put back in.
    expect(times(folded(said("a b c b' c' d").filter((_, i) => i !== 1)))).toBe("¶a0 c2+4 d5");
  });

  test("can be listed in order of time, and put together again", () => {
    const words = folded(said("a b c d b' c' d' e f").map((w, i) => (i === 1 ? { ...w, cue: "new" as const, timed: "hand" as const } : w)));
    expect(sayingsOf(words).map(({ index, start, again }) => `${index}@${start}${again ? "'" : ""}`).join(" ")).toBe("0@0 1@1 2@2 3@3 1@4' 2@5' 3@6' 4@7 5@8");
    expect(sayingsOf(words, 2, 4).map(({ index }) => index)).toEqual([2, 3, 2, 3]);
    const list = unfolded(words);
    expect(list.map((w) => `${w.text}${w.again ? "'" : ""}`).join(" ")).toBe("a b c d b' c' d' e f");
    expect(list.some((w) => w.repeats)).toBe(false);
    expect(list[0]).toBe(words[0]);
    // Only the word itself was set by hand.
    expect([1, 4].map((i) => [list[i].cue, list[i].timed])).toEqual([["new", "hand"], [undefined, true]]);
    expect(folded(list)).toEqual(words);
    expect(refolded(list)).toEqual(words);
  });
});

describe("which words are shown", () => {
  const shown = (text: string) => shownOf(said(text).map((w) => ({ at: w.at as number, name: `${w.text}${w.start}` }))).map(({ name }) => name).join(" ");

  test("each once, and in the order of the text", () => {
    expect(shown("a b c d")).toBe("a0 b1 c2 d3");
    expect(shown("a b c b c d e")).toBe("a0 b1 c2 d5 e6");
    expect(shown("a b c d a b")).toBe("a0 b1 c2 d3");
  });

  test("the end as it was said last, and the start as it was said first", () => {
    expect(shown("a b c d c d")).toBe("a0 b1 c4 d5");
    expect(shown("a b c a b c")).toBe("a0 b4 c5");
    expect(shown("a b c b c b c d")).toBe("a0 b1 c2 d7");
  });

  test("words that were left out the first time, with all that is after them", () => {
    expect(shown("a b e f a b c d e f g")).toBe("a0 b1 c6 d7 e8 f9 g10");
    // They can't be shown if what is after them isn't said again.
    expect(shown("a b e f b c d g")).toBe("a0 b1 e2 f3 g7");
  });
});

describe("after the recording was cut in another way", () => {
  /** Leaves out what is said from one time to another, as cutting does. */
  const without = (words: Word[], from: number, to: number) => {
    const list = unfolded(words).filter(({ start }) => start < from || start >= to);
    return refolded(list.map((w, i) => (i === 0 && !w.para ? { ...w, para: true } : w)));
  };
  const words = folded(said("a b c d b' c' d' e f"));

  test("what is said again takes the place of what is gone", () => {
    expect(times(without(words, 1, 4))).toBe("¶a0 b4 c5 d6 e7 f8");
    expect(times(without(words, 4, 7))).toBe("¶a0 b1 c2 d3 e7 f8");
    expect(times(without(words, 2, 4))).toBe("¶a0 b1+4 c5 d6 e7 f8");
  });

  test("a verse that lost its start begins again where the reciter goes back further", () => {
    expect(times(without(words, 0, 2))).toBe("¶c2 d3 ¶b4 c5 d6 e7 f8");
  });

  test("it's as it was when everything is back", () => {
    const list = unfolded(words);
    const [cut, rest] = [list.filter((_, i) => i < 2 || i > 3), list.slice(2, 4)];
    const back = [...unfolded(refolded(cut)), ...rest].sort((a, b) => a.start - b.start);
    expect(times(refolded(back))).toBe(times(words));
  });

  test("where the times are still to be found, nothing changes", () => {
    const list = said("a b c b' c' d").map(({ timed: _, ...w }) => w);
    expect(refolded(list)).toEqual(list);
  });
});
