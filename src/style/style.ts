/** How subtitles look. Lengths are relative, so the same style fits any video. */
export interface SubtitleStyle {
  font: string;
  weight: number;
  /** Font size, in percent of the shorter side of the picture. */
  size: number;
  uppercase: boolean;
  color: string;

  arabicFont: string;
  /** Size of Arabic letters next to Latin ones; they look smaller at the same font size. */
  arabicScale: number;
  /** null: like the other text. */
  arabicColor: string | null;

  /** Size of the translation below a verse of the Qur'an, next to that of other Latin text. */
  belowScale: number;
  /** null: like the other text. */
  belowColor: string | null;

  /** What marks the word being spoken. */
  highlight: "none" | "color" | "box";
  highlightColor: string;

  /** Outline and shadow, in percent of the font size. */
  outline: number;
  outlineColor: string;
  shadow: number;

  box: boolean;
  boxColor: string;
  boxOpacity: number;
  boxRadius: number;

  align: "left" | "center" | "right";
  /** Position in the picture in percent; 0 and 100 touch its edges. */
  x: number;
  y: number;
  /** Lines wrap at this share of the picture's width. */
  width: number;
}

export const STYLE_DEFAULTS: SubtitleStyle = {
  font: "Plus Jakarta Sans",
  weight: 700,
  size: 5.4,
  uppercase: false,
  color: "#ffffff",
  arabicFont: "LPMQ Isep Misbah",
  arabicScale: 1.35,
  arabicColor: null,
  belowScale: 0.75,
  belowColor: null,
  highlight: "none",
  highlightColor: "#ffd23f",
  outline: 7,
  outlineColor: "#101010",
  shadow: 45,
  box: false,
  boxColor: "#000000",
  boxOpacity: 0.72,
  boxRadius: 22,
  align: "center",
  x: 50,
  y: 92,
  width: 84,
};

type Look = Omit<SubtitleStyle, "x" | "y" | "align" | "width">;
const { x: _x, y: _y, align: _align, width: _width, ...LOOK } = STYLE_DEFAULTS;

/** Presets change the look and leave the subtitles where they are. */
export const PRESETS: readonly { name: string; look: Look }[] = [
  { name: "Classic", look: LOOK },
  { name: "Box", look: { ...LOOK, weight: 600, outline: 0, shadow: 0, box: true } },
  {
    name: "Spoken word",
    look: { ...LOOK, font: "Montserrat", weight: 800, size: 6.6, arabicFont: "Cairo", arabicScale: 1.15, highlight: "color", outline: 11, shadow: 60 },
  },
  {
    name: "Marker",
    look: { ...LOOK, font: "Poppins", weight: 700, size: 6, arabicFont: "Cairo", arabicScale: 1.15, highlight: "box", highlightColor: "#f6821f", outline: 0, shadow: 55 },
  },
  {
    name: "Mushaf",
    look: { ...LOOK, font: "Lora", weight: 500, size: 5.2, color: "#fbf6ea", arabicScale: 1.55, arabicColor: "#f0cf7a", outline: 3, shadow: 70 },
  },
  {
    name: "Recitation",
    look: { ...LOOK, font: "Poppins", weight: 500, size: 5.6, arabicScale: 1.75, belowColor: "#f3ead2", outline: 0, shadow: 70 },
  },
  { name: "Quiet", look: { ...LOOK, font: "Inter", weight: 500, size: 4.2, color: "#f2f2f2", outline: 0, shadow: 70 } },
];

/** What the Arabic looked like in the presets of earlier versions, and how large it is now. */
const FORMERLY: readonly [font: string, scale: number, now: number][] = [
  ["Noto Naskh Arabic", 1.25, LOOK.arabicScale],
  ["Amiri", 1.5, 1.55],
  ["Amiri", 1.7, 1.75],
];

/** Gives a style that was chosen in an earlier version the font that its preset has now, unless the Arabic was changed. */
export function upToDate(style: Partial<SubtitleStyle>): Partial<SubtitleStyle> {
  const now = FORMERLY.find(([font, scale]) => style.arabicFont === font && style.arabicScale === scale)?.[2];
  return now ? { ...style, arabicFont: LOOK.arabicFont, arabicScale: now } : style;
}

/** Whether the style still looks like a preset. */
export const matchesPreset = (style: SubtitleStyle, look: Look) =>
  (Object.keys(look) as (keyof Look)[]).every((key) => style[key] === look[key]);

/** Puts the point (x %, y %) of a subtitle on the point (x %, y %) of the picture, so that 0 and 100 touch its edges. */
export const placeOf = (style: SubtitleStyle) =>
  ({
    position: "absolute",
    width: "max-content",
    maxWidth: `${style.width}%`,
    left: `${style.x}%`,
    top: `${style.y}%`,
    translate: `${-style.x}% ${-style.y}%`,
  }) as const;

/** Black or white, whichever is easier to read on a colour. */
export function readableOn(hex: string): string {
  const channel = (i: number) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const light = 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
  return light > 0.36 ? "#101010" : "#ffffff";
}
