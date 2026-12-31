export interface Font {
  /** The family name, also the one an installed copy of the font has. */
  name: string;
  /** What the self-hosted copy is called in CSS. */
  css: string;
  weights: readonly number[];
  /** Ascent and descent by the font's Windows metrics, in em. ASS renderers take their sum for the font size. */
  win: readonly [number, number];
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
  { name: "Noto Naskh Arabic", css: "Noto Naskh Arabic Variable", weights: [400, 500, 600, 700], win: [1.405, 0.634] },
  { name: "Amiri", css: "Amiri", weights: [400, 700], win: [1.85, 0.91] },
  { name: "Scheherazade New", css: "Scheherazade New", weights: [400, 700], win: [1.4082, 1.0254] },
  { name: "Cairo", css: "Cairo Variable", weights: ALL, win: [1.312, 0.571] },
];

export const latinFont = (name: string) => LATIN_FONTS.find((f) => f.name === name) ?? LATIN_FONTS[0];
export const arabicFont = (name: string) => ARABIC_FONTS.find((f) => f.name === name) ?? ARABIC_FONTS[0];

/** The weight a font has that comes closest. */
export const nearestWeight = (font: Font, weight: number) =>
  font.weights.reduce((best, w) => (Math.abs(w - weight) < Math.abs(best - weight) ? w : best));
