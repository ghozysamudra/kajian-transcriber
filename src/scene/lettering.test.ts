import { describe, expect, test } from "vitest";
import { STYLE_DEFAULTS } from "../style/style.ts";
import { LETTERING, linesOf, styleOf, titleOf } from "./lettering.ts";

const lines = (content: string) => linesOf({ content }).map((line) => line.map(({ text }) => text).join("|"));

describe("what a text says", () => {
  test("has the lines that were written, and the words in them", () => {
    expect(lines("Adab Menuntut Ilmu\nUstadz  Ahmad ")).toEqual(["Adab|Menuntut|Ilmu", "Ustadz|Ahmad"]);
    // No-break spaces, as in text from other pages.
    expect(lines("Adab\u00A0Menuntut\u00A0Ilmu")).toEqual(["Adab|Menuntut|Ilmu"]);
  });

  test("keeps lines free that were left free, except at the end", () => {
    expect(lines("\nsatu\n\ndua\n\n ")).toEqual(["\u200B", "satu", "\u200B", "dua"]);
    expect(lines("")).toEqual(["\u200B"]);
  });

  test("is called by its first line", () => {
    expect(titleOf({ content: "\n  Adab \nUstadz Ahmad" })).toBe("Adab");
    expect(titleOf({ content: " \n " })).toBe("");
  });
});

test("a text looks like a subtitle in its style, and is as wide as it was made", () => {
  const style = styleOf({ x: 10, y: 20, text: { ...LETTERING, content: "Adab", size: 8 } });
  expect(style).toMatchObject({ x: 10, y: 20, width: 92, isFixed: false, isAnchored: true, size: 8, lineHeight: 1.2, highlight: "none", fadeIn: 0 });
  expect(style).not.toHaveProperty("content");
  expect(Object.keys(STYLE_DEFAULTS).every((key) => key in style)).toBe(true);
  expect(styleOf({ x: 0, y: 0, text: { ...LETTERING, width: 40 } })).toMatchObject({ width: 40, isFixed: true });
});
