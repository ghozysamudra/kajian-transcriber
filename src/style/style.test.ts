import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { ARABIC_FONTS, arabicFont, QURAN_FONT, writtenIn } from "./fonts.ts";
import { matchesPreset, PRESETS, STYLE_DEFAULTS, upToDate } from "./style.ts";

test("the Qur'an is written in the font of its own, unless somebody chooses another", () => {
  expect(QURAN_FONT.name).toBe("LPMQ Isep Misbah");
  expect(STYLE_DEFAULTS.arabicFont).toBe(QURAN_FONT.name);
  expect(arabicFont("no such font")).toBe(QURAN_FONT);
});

test("every font that a preset uses can be chosen and loaded", () => {
  const css = readFileSync(new URL("../fonts.css", import.meta.url), "utf8");
  for (const { look } of PRESETS) expect(ARABIC_FONTS.map((f) => f.name)).toContain(look.arabicFont);
  const [, file] = css.match(/font-family: "LPMQ Isep Misbah";[^}]*url\("?([^")]+)"?\)/) ?? [];
  expect(readFileSync(new URL(`../${file.replace(/^\.\//, "")}`, import.meta.url)).subarray(0, 4).toString()).toBe("wOF2");
});

test("a font that draws its own ornament around the number of a verse gets no brackets", () => {
  const verse = "أَحَدٌ \uFD3F١٢\uFD3E";
  expect(writtenIn(QURAN_FONT, verse)).toBe("أَحَدٌ ١٢");
  expect(writtenIn(arabicFont("Amiri"), verse)).toBe(verse);
});

test("the characters that are blank in it come from another font", () => {
  const css = readFileSync(new URL("../fonts.css", import.meta.url), "utf8");
  const ranges = (css.match(/unicode-range: ([^;]+)/)?.[1] ?? "").split(", ").map((range) => range.slice(2).split("-").map((code) => Number.parseInt(code, 16)));
  for (const sign of "،؛؟٪٫٬٭") {
    const code = sign.charCodeAt(0);
    expect(ranges.some(([first, last = first]) => code >= first && code <= last)).toBe(true);
    expect(QURAN_FONT.blank?.test(sign)).toBe(true);
  }
  expect(QURAN_FONT.blank?.test("قُلْ هُوَ اللَّهُ أَحَدٌ ١")).toBe(false);
});

test("a preset that was chosen in an earlier version gets the new font, but no other choice is changed", () => {
  const mushaf = PRESETS.find((p) => p.name === "Mushaf")?.look;
  const before = { ...STYLE_DEFAULTS, ...mushaf, arabicFont: "Amiri", arabicScale: 1.5 };
  expect(mushaf && matchesPreset({ ...before, ...upToDate(before) }, mushaf)).toBe(true);
  const own = { arabicFont: "Amiri", arabicScale: 1.6 };
  expect(upToDate(own)).toEqual(own);
});
