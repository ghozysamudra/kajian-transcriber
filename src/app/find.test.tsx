import { describe, expect, it } from "vitest";
import { isFound, partsOf, plain, wordsOf } from "./find.tsx";
import { inBoth, t, wordsFor, wordsForFeature } from "./i18n.ts";

describe("finding a setting", () => {
  it("doesn't mind capitals, accents and signs", () => {
    expect(plain("Ayat Al-Qur’an")).toBe("ayat al quran");
    expect(isFound(wordsOf("qur'an"), "Ayat Al-Qur’an")).toBe(true);
    expect(isFound(wordsOf("  UKURAN "), "Ukuran relatif")).toBe(true);
  });

  it("finds a word inside another, and wants all of them", () => {
    expect(isFound(wordsOf("tebal"), "Ketebalan")).toBe(true);
    expect(isFound(wordsOf("warna arab"), "Teks Arab: Warna tersendiri")).toBe(true);
    expect(isFound(wordsOf("warna inggris"), "Teks Arab: Warna tersendiri")).toBe(false);
  });

  it("knows the shapes of a video as they are written", () => {
    expect(isFound(wordsOf("9:16"), wordsFor("shape"))).toBe(true);
    expect(isFound(wordsOf("tiktok"), wordsFor("shape"))).toBe(true);
  });

  it("knows features by what people call them", () => {
    expect(isFound(wordsOf("unduh srt"), wordsForFeature("exportSrt"))).toBe(true);
    expect(isFound(wordsOf("download mp4"), wordsForFeature("exportVideo"))).toBe(true);
    expect(isFound(wordsOf("dark"), wordsForFeature("mode"))).toBe(true);
    expect(isFound(wordsOf("dark"), wordsForFeature("locale"))).toBe(false);
    for (const said of ["cadangan", "backup", "pindah"]) expect(isFound(wordsOf(said), wordsForFeature("exportBackup"))).toBe(true);
    for (const said of ["dua bahasa", "bilingual", "both languages"]) expect(isFound(wordsOf(said), wordsFor("bilingual"))).toBe(true);
    for (const said of ["keduanya", "both", "main", "utama"]) expect(isFound(wordsOf(said), wordsFor("meaning"))).toBe(true);
    for (const said of ["italic", "miring"]) expect(isFound(wordsOf(said), wordsFor("secondBelowItalic"))).toBe(true);
    for (const said of ["uthmani", "utsmani", "indopak", "kemenag", "tanzil", "mushaf", "harakat"]) expect(isFound(wordsOf(said), wordsFor("quranText"))).toBe(true);
    for (const said of ["waqaf", "waqf", "stop signs"]) expect(isFound(wordsOf(said), wordsFor("pauseMarks"))).toBe(true);
  });

  it("knows both languages, whichever is shown", () => {
    const text = inBoth(t().shadowLabel);
    expect(isFound(wordsOf("bayangan"), text)).toBe(true);
    expect(isFound(wordsOf("shadow"), text)).toBe(true);
  });

  it("marks what was found", () => {
    expect(partsOf("Ukuran relatif", ["ukur"])).toEqual(["", "Ukur", "an relatif"]);
    expect(partsOf("Warna garis tepi", wordsOf("tepi warna"))).toEqual(["", "Warna", " garis ", "tepi", ""]);
    expect(partsOf("Font", [])).toEqual(["Font"]);
    // Signs mean nothing here.
    expect(partsOf("Font (1)", ["(1"])).toEqual(["Font ", "(1", ")"]);
  });
});
