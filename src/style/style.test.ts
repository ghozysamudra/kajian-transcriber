import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { ARABIC_FONTS, arabicFont, canWrite, HAFS_FONT, MISBAH_FONT, QURAN_FONT, quranFont, SPARE_FONT, writtenIn } from "./fonts.ts";
import { colorOf, fadesOf, leastGap, makeRoom, matchesPreset, type Part, partsOf, PRESETS, presenceAt, referenceApart, secondBelowGap, STYLE_DEFAULTS, takenApart, upToDate, verseGap } from "./style.ts";

const css = readFileSync(new URL("../fonts.css", import.meta.url), "utf8");
/** The rules that load a font of our own, each with what is in it. */
const facesOf = (name: string) => (css.match(/@font-face \{[^}]*\}/g) ?? []).filter((face) => face.includes(`font-family: "${name}"`));
const MISBAH = MISBAH_FONT;
const DIGITAL_KHATT = arabicFont("DigitalKhatt IndoPak");

test("the Qur'an is written in the font of its own, unless somebody chooses another", () => {
  expect(QURAN_FONT.name).toBe("KFGQPC Uthman Taha Naskh");
  expect(STYLE_DEFAULTS.arabicFont).toBe(QURAN_FONT.name);
  expect(arabicFont("no such font")).toBe(QURAN_FONT);
  expect(SPARE_FONT.name).toBe("Noto Naskh Arabic");
});

test("every font that a preset uses can be chosen and loaded", () => {
  for (const { look } of PRESETS) expect(ARABIC_FONTS.map((f) => f.name)).toContain(look.arabicFont);
  const bytes = (face: string) => readFileSync(new URL(`../${face.match(/url\("\.\/([^"]+)"\)/)?.[1]}`, import.meta.url));
  const own = (name: string) => facesOf(name).filter((face) => !face.includes("unicode-range"));
  expect(own(MISBAH.name).map((face) => bytes(face).subarray(0, 4).toString())).toEqual(["wOF2"]);
  expect(own(QURAN_FONT.name).map((face) => Number(face.match(/font-weight: (\d+)/)?.[1]))).toEqual(QURAN_FONT.weights);
});

test("the fonts of the King Fahd Complex and DigitalKhatt IndoPak are as they came", () => {
  const sum = (file: string) => createHash("sha256").update(readFileSync(new URL(`../fonts/${file}`, import.meta.url))).digest("hex");
  expect(sum("naskh-regular-2.0.ttf")).toBe("f4a2b776261e390089ee108029d9a5f1ee862435ea52f571af2c5e0817c361ba");
  expect(sum("naskh-bold-2.0.ttf")).toBe("c881678c4f9628e20ee7411652fb8c0db457e22ea4b279bcfdd0763312a5ee38");
  expect(sum("hafs-3.0.ttf")).toBe("c9dd7e71a454565b13d89e5e6f2663a918acb0a20a23eea31eccb32a3aeec47a");
  expect(sum("digital-khatt-indopak.otf")).toBe("c846c9e9c9d84f2fb4b87b43fc6c2c343edece3697b3d48ea14fe093ba528329");
});

test("a font that draws its own ornament around the number of a verse gets no brackets", () => {
  const verse = "أَحَدٌ \uFD3F١٢\uFD3E";
  expect(writtenIn(MISBAH, verse)).toBe("أَحَدٌ ١٢");
  expect(writtenIn(QURAN_FONT, verse)).toBe(verse);
  expect(writtenIn(HAFS_FONT, "ب \uFD3F١٢\uFD3E")).toBe("ب \u06DD١٢");
  expect(writtenIn(DIGITAL_KHATT, "ب \uFD3F١٢\uFD3E")).toBe("ب \u06DD١٢");
});

test("verses are only written in fonts that have all of their signs", () => {
  const able = (quranText: "simple" | "simple-min" | "uthmani" | "uthmani-min" | "indopak", pauseMarks: boolean) =>
    ARABIC_FONTS.filter((font) => canWrite(font, { quranText, pauseMarks })).map(({ name }) => name);
  const all = ["KFGQPC Hafs V3", "DigitalKhatt IndoPak", "Noto Naskh Arabic", "Amiri", "Scheherazade New"];
  expect(able("simple", false)).toEqual(ARABIC_FONTS.map(({ name }) => name));
  expect(able("simple-min", true).sort()).toEqual([...all, MISBAH.name].sort());
  for (const pauseMarks of [false, true]) {
    expect(able("indopak", pauseMarks).sort()).toEqual([...all, MISBAH.name].sort());
    for (const text of ["uthmani", "uthmani-min"] as const) expect(able(text, pauseMarks)).toEqual(all);
  }
  expect([
    quranFont({ quranText: "simple-clean", pauseMarks: false }),
    quranFont({ quranText: "simple", pauseMarks: true }),
    quranFont({ quranText: "uthmani", pauseMarks: false }),
    quranFont({ quranText: "indopak", pauseMarks: false }),
    quranFont({ quranText: "indopak", pauseMarks: true }),
  ]).toEqual([QURAN_FONT, HAFS_FONT, HAFS_FONT, MISBAH, MISBAH]);
});

test("the font of the Mushaf of Madinah gets its own signs", () => {
  // Each of these is a word in Tanzil's text, and in that of the King Fahd Complex itself.
  for (const [tanzil, own] of [
    ["قُلْ", "قُلۡ"],
    ["ءَامَنُوا\u06DF", "ءَامَنُوا\u0652"],
    ["أَلِيمٌ\u06E2", "أَلِيمُ\u06E2"],
    ["كَافِرٍ\u06ED", "كَافِرِ\u06ED"],
    ["مَجْر\u06EAىٰهَا", "مَجۡر\u065Cىٰهَا"],
    ["رَيْبَ\u00A0\u06DB", "رَيۡبَ\u06DB"],
    ["مَّرْقَدِنَا\u00A0\u06DC\u00A0\u06D7", "مَّرۡقَدِنَا\u06DC\u00A0\u06D7"],
    ["آ", "ا\u0653"],
  ]) expect(writtenIn(HAFS_FONT, tanzil)).toBe(own);
  // Every sign that it's left with is one that the font has, for both Uthmani and IndoPak texts.
  for (const file of ["quran-uthmani.txt", "quran-indopak.txt"]) {
    const text = readFileSync(new URL(`../quran/${file}`, import.meta.url), "utf8").split("\n").filter((line) => /^\d/.test(line)).join(" ").replace(/[\d|]/g, "");
    expect(HAFS_FONT.blank?.test(writtenIn(HAFS_FONT, text))).toBe(false);
  }
  const uthmaniText = readFileSync(new URL("../quran/quran-uthmani.txt", import.meta.url), "utf8").split("\n").filter((line) => /^\d/.test(line)).join(" ").replace(/[\d|]/g, "");
  expect(HAFS_FONT.blank?.test(uthmaniText)).toBe(true);
});

test("DigitalKhatt IndoPak maps IndoPak and Quranic signs to its native codepoints", () => {
  for (const [source, own] of [
    ["الضَّا\u06E4لِّيْنَ", "الضَّا\u089Cلِّيْنَ"],
    ["اَنَا\u06E0", "اَنَا\u06DF"],
    ["بَص\u06E3ْطَةً", "بَص\u06DCْطَةً"],
    ["وَلِيِّ\u06E7َ", "وَلِيِّ\u06E6َ"],
    ["مَجْرٰ\u06EAىهَا", "مَجْرٰ\u0614ىهَا"],
    ["\u06E8الَّذِيْ", "ا\u08D9لَّذِيْ"],
    ["عُزَيْرُ \u06E8ِابْنُ", "عُزَيْرُ ا\u08D9بْنُ"],
    ["رَيْبَ\u00A0\u06DB", "رَيْبَ\u06DB"],
    ["قَبْلِكَ\u00A0\u06D7", "قَبْلِكَ\u00A0\u06D7"],
  ]) expect(writtenIn(DIGITAL_KHATT, source)).toBe(own);
  // Every word of the IndoPak text (without the fallback pause mark ۗ) uses only glyphs native to DigitalKhatt IndoPak.
  const indopakWords = readFileSync(new URL("../quran/quran-indopak.txt", import.meta.url), "utf8")
    .split("\n")
    .filter((line) => /^\d/.test(line))
    .join(" ")
    .replace(/[\d|]/g, "")
    .replace(/ [\u06D6-\u06DC](?= |$)/g, "");
  expect(DIGITAL_KHATT.blank?.test(writtenIn(DIGITAL_KHATT, indopakWords))).toBe(false);
});

test("the characters that are blank in a font come from another one", () => {
  for (const [font, blank, ok] of [
    [MISBAH, "،؛؟٪٫٬٭", "قُلْ هُوَ اللَّهُ أَحَدٌ ١"],
    [QURAN_FONT, "\u061E", "قُلْ هُوَ اللَّهُ أَحَدٌ ١"],
    [HAFS_FONT, "،؛؟٪\u06D4", "قُلْ هُوَ اللَّهُ أَحَدٌ ١"],
    [DIGITAL_KHATT, "،؛؟٪\u06D7\uFD3E\uFD3F", "قُلْ هُوَ اللَّهُ أَحَدٌ اَفَمَنْ يَّمْشِيْ عَلٰى وَجْهِهٖٓ لَهٗ \u06DD٢٢"],
  ] as const) {
    const spare = facesOf(font.css).filter((face) => face.includes("unicode-range"));
    expect(spare).toHaveLength(font.weights.length);
    for (const face of spare) {
      const ranges = (face.match(/unicode-range: ([^;]+)/)?.[1] ?? "").split(", ").map((range) => range.slice(2).split("-").map((code) => Number.parseInt(code, 16)));
      for (const sign of blank) expect(ranges.some(([first, last = first]) => sign.charCodeAt(0) >= first && sign.charCodeAt(0) <= last)).toBe(true);
    }
    for (const sign of blank) expect(font.blank?.test(sign)).toBe(true);
    expect(font.blank?.test(ok)).toBe(false);
  }
});

test("a preset that was chosen in an earlier version gets the new font, but no other choice is changed", () => {
  const [classic, mushaf, recitation] = ["Classic", "Mushaf", "Recitation"].map((name) => PRESETS.find((p) => p.name === name)?.look);
  const misbah = (arabicScale: number) => ({ arabicFont: MISBAH.name, arabicScale });
  for (const [look, before, format] of [
    [mushaf, { arabicFont: "Amiri", arabicScale: 1.5 }, undefined],
    [classic, misbah(1.35), 2],
    [mushaf, misbah(1.55), 2],
    [recitation, misbah(1.75), 2],
  ] as const) {
    const style = { ...STYLE_DEFAULTS, ...look, ...before };
    expect(look && matchesPreset({ ...style, ...upToDate(style, format) }, look)).toBe(true);
  }
  const own = { arabicFont: "Amiri", arabicScale: 1.6 };
  expect(upToDate(own)).toEqual(own);
  // Chosen since then.
  expect(upToDate({ arabicFont: "Amiri", arabicScale: 1.5 }, 2)).toEqual({ arabicFont: "Amiri", arabicScale: 1.5 });
  expect(upToDate(misbah(1.35), 3)).toEqual(misbah(1.35));
});

describe("a verse apart from its translation", () => {
  const verse: { text: string; quran?: string; reference?: boolean }[] = [{ text: "قُلْ", quran: "112:1:1" }, { text: "هُوَ", quran: "112:1:2" }];
  const below: typeof verse = [{ text: "Katakanlah" }, { text: "Dialah" }];
  const ref: typeof verse = [{ text: "(QS\u00A0Al-Ikhlas:\u00A01)", reference: true }];
  const versePlace = { align: "center", x: 50, y: 40, width: 70 } as const;
  const referencePlace = { align: "center", x: 50, y: 8, width: 84 } as const;
  const shown = (parts: Part<{ text: string }>[]) => parts.map(({ kind, lines, style: { y, width, size } }) => ({ kind, lines: lines.length, y, width, size }));

  test("is one part until it's taken apart", () => {
    expect(shown(partsOf([verse, below], STYLE_DEFAULTS))).toEqual([{ kind: "rest", lines: 2, y: 92, width: 84, size: 5.4 }]);
    expect(shown(partsOf([verse, below], { ...STYLE_DEFAULTS, versePlace }))).toEqual([
      { kind: "verse", lines: 1, y: 40, width: 70, size: 5.4 },
      { kind: "rest", lines: 1, y: 92, width: 84, size: 5.4 },
    ]);
  });

  test("leaves all that isn't a verse where it was", () => {
    const style = { ...STYLE_DEFAULTS, versePlace };
    expect(shown(partsOf([below], style))).toEqual([{ kind: "rest", lines: 1, y: 92, width: 84, size: 5.4 }]);
    expect(partsOf([verse], style).map(({ kind }) => kind)).toEqual(["verse"]);
    // "Allah berfirman: قُلْ" is something that is said, and a verse with a word of somebody in it is a verse.
    expect(partsOf([[...below, verse[0]]], style)[0].kind).toBe("rest");
    expect(partsOf([[below[0], ...verse]], style)[0].kind).toBe("verse");
  });

  test("can detach the reference on its own, or together with the verse", () => {
    expect(shown(partsOf([verse, below, ref], { ...STYLE_DEFAULTS, referencePlace }))).toEqual([
      { kind: "reference", lines: 1, y: 8, width: 84, size: 5.4 },
      { kind: "rest", lines: 2, y: 92, width: 84, size: 5.4 },
    ]);
    expect(shown(partsOf([verse, below, ref], { ...STYLE_DEFAULTS, versePlace, referencePlace }))).toEqual([
      { kind: "reference", lines: 1, y: 8, width: 84, size: 5.4 },
      { kind: "verse", lines: 1, y: 40, width: 70, size: 5.4 },
      { kind: "rest", lines: 1, y: 92, width: 84, size: 5.4 },
    ]);
  });

  test("stays there when another look is chosen", () => {
    for (const { look } of PRESETS) expect(Object.keys(look)).not.toEqual(expect.arrayContaining(["versePlace", "referencePlace"]));
    expect(matchesPreset({ ...STYLE_DEFAULTS, versePlace, referencePlace, x: 5 }, PRESETS[0].look)).toBe(true);
  });

  test("goes to the middle, and the rest away from there; a detached reference goes to the top", () => {
    expect(takenApart(STYLE_DEFAULTS)).toEqual({ versePlace: { align: "center", x: 50, y: 50, width: 84 }, y: 92 });
    expect([8, 50, 70, 80].map((y) => takenApart({ ...STYLE_DEFAULTS, y }).y)).toEqual([8, 92, 92, 80]);
    expect(referenceApart(STYLE_DEFAULTS)).toEqual({ referencePlace: { align: "center", x: 50, y: 8, width: 84 } });
    expect([8, 20, 50, 92].map((y) => referenceApart({ ...STYLE_DEFAULTS, y }).referencePlace?.y)).toEqual([92, 92, 8, 8]);
  });
});

describe("a subtitle that comes and goes slowly", () => {
  const cue = { start: 10, end: 14 };
  const fades = { fadeIn: 0.4, fadeOut: 0.8 };

  test("is there bit by bit, and gone at its end", () => {
    expect([9, 10, 10.2, 10.4, 12, 13.2, 13.6, 14, 15].map((time) => Number(presenceAt(cue, time, fades).toFixed(3)))).toEqual([0, 0, 0.5, 1, 1, 1, 0.5, 0, 0]);
  });

  test("is all there from the beginning to the end without that", () => {
    expect([10, 12, 14].map((time) => presenceAt(cue, time, STYLE_DEFAULTS))).toEqual([1, 1, 1]);
    expect([10, 14].map((time) => presenceAt(cue, time, { fadeIn: 0, fadeOut: 0.8 }))).toEqual([1, 0]);
  });

  test("is there for at least half of its time, however short that is", () => {
    expect(fadesOf(cue, fades)).toEqual([0.4, 0.8]);
    const [appearing, going] = fadesOf({ start: 1, end: 2.2 }, fades);
    expect([appearing, going].map((s) => Number(s.toFixed(3)))).toEqual([0.2, 0.4]);
    expect(presenceAt({ start: 1, end: 2.2 }, 1.5, fades)).toBe(1);
    expect(fadesOf({ start: 1, end: 1 }, fades)).toEqual([0, 0]);
  });

  test("still does so with another look", () => {
    for (const { look } of PRESETS) expect(Object.keys(look).filter((key) => key.startsWith("fade"))).toEqual([]);
    expect(matchesPreset({ ...STYLE_DEFAULTS, ...fades }, PRESETS[0].look)).toBe(true);
  });
});

test("a translation is as far from its verse as the letters need, until somebody says how far", () => {
  const boxed = { ...STYLE_DEFAULTS, highlight: "box" as const };
  expect(verseGap(STYLE_DEFAULTS)).toBe(leastGap(STYLE_DEFAULTS));
  expect(verseGap(boxed)).toBeGreaterThan(verseGap(STYLE_DEFAULTS));
  expect([verseGap({ ...STYLE_DEFAULTS, belowGap: 0 }), verseGap({ ...boxed, belowGap: 80 })]).toEqual([0, 0.8]);
  // A preset brings its own look, and with it its own distance.
  for (const { look } of PRESETS) {
    expect(look.belowGap).toBeNull();
    expect(look.secondBelowGap).toBeNull();
  }
});

test("a second Quran translation uses its own color, italic default, and gap, falling back to the main translation color", () => {
  expect(STYLE_DEFAULTS.secondBelowItalic).toBe(true);
  expect(colorOf(STYLE_DEFAULTS, { arabic: false, below: true, secondary: true })).toBe(STYLE_DEFAULTS.secondBelowColor);
  expect(colorOf({ ...STYLE_DEFAULTS, belowColor: "#f3ead2", secondBelowColor: null }, { arabic: false, below: true, secondary: true })).toBe("#f3ead2");
  expect(colorOf({ ...STYLE_DEFAULTS, belowColor: null, secondBelowColor: null }, { arabic: false, below: true, secondary: true })).toBe(STYLE_DEFAULTS.color);
  expect(secondBelowGap(STYLE_DEFAULTS)).toBeCloseTo(STYLE_DEFAULTS.belowScale * 0.12);
  expect(secondBelowGap({ ...STYLE_DEFAULTS, secondBelowGap: 25 })).toBe(0.25);

  type Line = { text: string; quran?: string; below?: boolean; secondary?: boolean; reference?: boolean }[];
  const verse: Line = [{ text: "وَخَلَقْنَاكُمْ", quran: "78:8" }];
  const main: Line = [{ text: "Dan", below: true }];
  const second: Line = [{ text: "And", below: true, secondary: true }];
  const ref: Line = [{ text: "(QS\u00A0An-Naba’:\u00A08)", below: true, reference: true }];
  const apart = partsOf([verse, main, second, ref], {
    ...STYLE_DEFAULTS,
    versePlace: { align: "center", x: 50, y: 40, width: 84 },
    referencePlace: { align: "center", x: 50, y: 8, width: 84 },
  });
  expect(apart.map(({ kind, lines }) => [kind, lines.length])).toEqual([
    ["reference", 1],
    ["verse", 1],
    ["rest", 2],
  ]);
});

describe("parts of a subtitle that would cover each other", () => {
  const frame = { width: 1000, height: 500 };
  const box = (y: number, height: number, x = 300) => ({ x, y, width: 400, height });
  /** Adding 0 makes 0 of −0. */
  const room = (verse: ReturnType<typeof box>, rest: ReturnType<typeof box>) => makeRoom([verse, rest], frame, 10).map((by) => by + 0);

  test("stay where they are if they don't", () => {
    expect(room(box(100, 100), box(400, 80))).toEqual([0, 0]);
    expect(room(box(100, 100, 0), box(150, 80, 500))).toEqual([0, 0]);
    expect(makeRoom([box(100, 100)], frame, 10)).toEqual([0]);
  });

  test("the verse gives way, up or down, as its translation is where the other subtitles are", () => {
    expect(room(box(150, 200), box(300, 150))).toEqual([-60, 0]);
    expect(room(box(150, 200), box(50, 120))).toEqual([30, 0]);
  });

  test("the translation moves only if the verse is at the edge", () => {
    expect(room(box(20, 300), box(280, 150))).toEqual([-20, 30]);
    expect(room(box(180, 300), box(60, 150))).toEqual([20, -20]);
  });

  test("what is too much for the frame is cut off at the edge, not written over", () => {
    const [verse, rest] = room(box(20, 400), box(280, 200));
    expect([verse, rest]).toEqual([-130, 20]);
    // There is still the gap of 10 between the two.
    expect(280 + rest - (20 + verse + 400)).toBe(10);
  });

  test("three parts make room without overlapping each other", () => {
    const three = (ref: ReturnType<typeof box>, verse: ReturnType<typeof box>, rest: ReturnType<typeof box>) =>
      makeRoom([ref, verse, rest], frame, 10).map((by) => by + 0);
    // Non-overlapping stays untouched.
    expect(three(box(20, 40), box(150, 100), box(380, 80))).toEqual([0, 0, 0]);
    // Verse moves up away from rest; ref moves up slightly to keep the gap.
    expect(three(box(20, 40), box(150, 280), box(350, 130))).toEqual([-10, -90, 0]);
    // Tight frame: ref hits the top edge, verse settles below it, rest moves to the bottom edge.
    const [r, v, t] = three(box(10, 40), box(150, 310), box(350, 130));
    expect([10 + r, 150 + v, 350 + t]).toEqual([0, 50, 370]);
  });
});
