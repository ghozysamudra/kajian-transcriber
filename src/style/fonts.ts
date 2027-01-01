import { isUthmani, type Writing } from "../quran/writing.ts";

export interface Font {
  /** The family name, also the one an installed copy of the font has. */
  name: string;
  /** What the self-hosted copy is called in CSS. */
  css: string;
  weights: readonly number[];
  /** Ascent and descent by the font's Windows metrics, in em. ASS renderers take their sum for the font size. */
  win: readonly [number, number];
  /** Characters that are blank in it. Where the font isn't the app's own copy, they have to be written in another one. */
  blank?: RegExp;
  /** How a text has to be written for it, where it doesn't draw everything as it is written elsewhere. */
  written?: (text: string) => string;
  /** What it has of the signs that the Simple text of the Qur'an does without: pause marks, or those and all that the Uthmani text has. */
  signs?: "pauses" | "all";
  /** How far apart the lines of a verse are, in em, if its vowel signs need more room than those of other fonts. */
  verseLine?: number;
}

const ALL = [400, 500, 600, 700, 800];

/** The number of a verse in brackets, which an ornament takes the place of. */
const NUMBER = /\uFD3F([\u0660-\u0669]+)\uFD3E/g;

/**
 * The font of the Mushaf of Madinah has places of its own for some signs: what is the ring over a silent letter elsewhere is
 * the sign for no vowel there, and so on. With these changes, a word of Tanzil's text has the signs that the King Fahd Complex
 * itself writes it with.
 */
const IN_HAFS: readonly [RegExp, string][] = [
  [/\u0622/g, "\u0627\u0653"],
  // One vowel sign and a small meem, where others write two signs and the meem.
  [/\u064D(?=\u06ED)/g, "\u0650"],
  [/\u064B(?=\u06E2)/g, "\u064E"],
  [/\u064C(?=\u06E2)/g, "\u064F"],
  [/\u06EB/g, "\u06EC"],
  [/\u06EA/g, "\u065C"],
  [/\u0640(?=[\u064B-\u0653\u0670])/g, ""],
  [/\u0652/g, "\u06E1"],
  [/\u06DF/g, "\u0652"],
  // Pause marks stand over the end of the word; a second mark stays beside the first instead of covering it.
  [/([^\u06D6-\u06DC])\u00A0(?=[\u06D6-\u06DC])/g, "$1"],
  [NUMBER, "\u06DD$1"],
];

export const LATIN_FONTS: readonly Font[] = [
  { name: "Plus Jakarta Sans", css: "Plus Jakarta Sans Variable", weights: ALL, win: [1.296, 0.356] },
  { name: "Inter", css: "Inter Variable", weights: ALL, win: [1.1079, 0.3223] },
  { name: "Montserrat", css: "Montserrat Variable", weights: ALL, win: [1.109, 0.453] },
  { name: "Poppins", css: "Poppins", weights: ALL, win: [1.135, 0.627] },
  { name: "Oswald", css: "Oswald Variable", weights: [400, 500, 600, 700], win: [1.325, 0.377] },
  { name: "Lora", css: "Lora Variable", weights: [400, 500, 600, 700], win: [1.206, 0.294] },
];

export const ARABIC_FONTS: readonly Font[] = [
  { name: "KFGQPC Uthman Taha Naskh", css: "KFGQPC Uthman Taha Naskh", weights: [400, 700], win: [1.123, 0.5615], blank: /(\u061E+)/ },
  {
    name: "KFGQPC Hafs V3",
    css: "KFGQPC Hafs V3",
    weights: [400],
    win: [1.1719, 0.5859],
    blank: /([\u0606-\u061B\u061D-\u0620\u063B-\u063F\u0658-\u065B\u065D\u065F\u066A-\u066D\u066F\u0672-\u06D5\u06DF\u06EA\u06EB\u06EE-\u06FF]+)/,
    written: (text) => IN_HAFS.reduce((all, [sign, own]) => all.replace(sign, own), text),
    signs: "all",
  },
  { name: "LPMQ Isep Misbah", css: "LPMQ Isep Misbah", weights: [400], win: [1.5625, 0.7036], blank: /([،؛؟٪٫٬٭]+)/, written: (text) => text.replace(NUMBER, "$1"), signs: "pauses", verseLine: 1.65 },
  { name: "Noto Naskh Arabic", css: "Noto Naskh Arabic Variable", weights: [400, 500, 600, 700], win: [1.405, 0.634], signs: "all" },
  { name: "Amiri", css: "Amiri", weights: [400, 700], win: [1.85, 0.91], signs: "all" },
  { name: "Scheherazade New", css: "Scheherazade New", weights: [400, 700], win: [1.4082, 1.0254], signs: "all" },
  { name: "Cairo", css: "Cairo Variable", weights: ALL, win: [1.312, 0.571] },
];

/** Verses are shown in it wherever the look of the subtitles doesn't matter, */
export const QURAN_FONT = ARABIC_FONTS[0];

export const latinFont = (name: string) => LATIN_FONTS.find((f) => f.name === name) ?? LATIN_FONTS[0];
export const arabicFont = (name: string) => ARABIC_FONTS.find((f) => f.name === name) ?? ARABIC_FONTS[0];

/** What is blank in another font is written in this one. */
export const SPARE_FONT = arabicFont("Noto Naskh Arabic");

/** and in this one, if they are written with signs that the other doesn't have. */
export const HAFS_FONT = arabicFont("KFGQPC Hafs V3");

/** Whether a font has all signs that verses are written with. */
export const canWrite = ({ signs }: Font, writing: Writing) => signs === "all" || (!isUthmani(writing) && (signs === "pauses" || !writing.pauseMarks));

/** The font for verses wherever the look of the subtitles doesn't matter. */
export const quranFont = (writing: Writing) => (canWrite(QURAN_FONT, writing) ? QURAN_FONT : HAFS_FONT);

/** A text as it is written in a font: "﴿٢﴾" is "٢" where numbers have an ornament around them already. */
export const writtenIn = (font: Font, text: string) => font.written?.(text) ?? text;

/** The weight a font has that comes closest. */
export const nearestWeight = (font: Font, weight: number) =>
  font.weights.reduce((best, w) => (Math.abs(w - weight) < Math.abs(best - weight) ? w : best));
