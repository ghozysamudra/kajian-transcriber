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
  /** Numbers are drawn in the ornament that ends a verse, which takes the place of brackets. */
  ornaments?: true;
  /** How far apart the lines of a verse are, in em, if its vowel signs need more room than those of other fonts. */
  verseLine?: number;
}

const ALL = [400, 500, 600, 700, 800];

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
  { name: "LPMQ Isep Misbah", css: "LPMQ Isep Misbah", weights: [400], win: [1.5625, 0.7036], blank: /([،؛؟٪٫٬٭]+)/, ornaments: true, verseLine: 1.65 },
  { name: "Noto Naskh Arabic", css: "Noto Naskh Arabic Variable", weights: [400, 500, 600, 700], win: [1.405, 0.634] },
  { name: "Amiri", css: "Amiri", weights: [400, 700], win: [1.85, 0.91] },
  { name: "Scheherazade New", css: "Scheherazade New", weights: [400, 700], win: [1.4082, 1.0254] },
  { name: "Cairo", css: "Cairo Variable", weights: ALL, win: [1.312, 0.571] },
];

/** Verses are shown in it wherever the look of the subtitles doesn't matter. */
export const QURAN_FONT = ARABIC_FONTS[0];

export const latinFont = (name: string) => LATIN_FONTS.find((f) => f.name === name) ?? LATIN_FONTS[0];
export const arabicFont = (name: string) => ARABIC_FONTS.find((f) => f.name === name) ?? ARABIC_FONTS[0];

/** What is blank in another font is written in this one. */
export const SPARE_FONT = arabicFont("Noto Naskh Arabic");

/** A text as it is written in a font: "﴿٢﴾" is "٢" where numbers have an ornament around them already. */
export const writtenIn = (font: Font, text: string) => (font.ornaments ? text.replace(/\uFD3F([\u0660-\u0669]+)\uFD3E/g, "$1") : text);

/** The weight a font has that comes closest. */
export const nearestWeight = (font: Font, weight: number) =>
  font.weights.reduce((best, w) => (Math.abs(w - weight) < Math.abs(best - weight) ? w : best));
