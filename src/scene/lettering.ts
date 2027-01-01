import { sizeOf, STYLE_DEFAULTS, type SubtitleStyle } from "../style/style.ts";

// A text that was added to the picture, such as a title. It is laid out and drawn as subtitles are: so it can look like
// them, Arabic words in it have a font and a size of their own, and a saved video shows what the preview did.

type Look = Pick<
  SubtitleStyle,
  | "font"
  | "weight"
  | "size"
  | "uppercase"
  | "color"
  | "arabicFont"
  | "arabicScale"
  | "align"
  | "outline"
  | "outlineColor"
  | "shadow"
  | "box"
  | "boxColor"
  | "boxOpacity"
  | "boxRadius"
  | "boxPadX"
  | "boxPadY"
>;

export interface Lettering extends Look {
  /** With line breaks where it has them. */
  content: string;
  /** From one line to the next, next to the font size. */
  lineHeight: number;
  /** Added between letters, in percent of the font size. Arabic letters stay joined. */
  letterSpacing: number;
  /** How wide it is, in percent of the frame. null: as wide as its longest line. */
  width: number | null;
}

/** So wide a text gets by itself (% of the frame): a little less than what there is. */
export const WIDEST = 92;
/** Font sizes that a text can have (px in 1080p). */
export const LETTER_SIZES = { min: 12, max: 400 } as const;

/** What a text looks like at first. */
export const LETTERING: Lettering = {
  content: "",
  font: STYLE_DEFAULTS.font,
  weight: 700,
  size: sizeOf(72),
  uppercase: false,
  color: "#ffffff",
  arabicFont: STYLE_DEFAULTS.arabicFont,
  arabicScale: STYLE_DEFAULTS.arabicScale,
  align: "center",
  lineHeight: 1.2,
  letterSpacing: 0,
  outline: 0,
  outlineColor: STYLE_DEFAULTS.outlineColor,
  shadow: STYLE_DEFAULTS.shadow,
  box: false,
  boxColor: STYLE_DEFAULTS.boxColor,
  boxOpacity: STYLE_DEFAULTS.boxOpacity,
  boxRadius: STYLE_DEFAULTS.boxRadius,
  boxPadX: STYLE_DEFAULTS.boxPadX,
  boxPadY: STYLE_DEFAULTS.boxPadY,
  width: null,
};

/** Takes up a line, and shows nothing. */
const EMPTY = "\u200B";

/** The words of each line. Lines without any count, except at the end. Any space can end a line: what is pasted is full of no-break spaces. */
export const linesOf = ({ content }: Pick<Lettering, "content">): { text: string }[][] =>
  content
    .trimEnd()
    .split("\n")
    .map((line) => line.split(/\s+/).filter(Boolean))
    .map((words) => (words.length > 0 ? words : [EMPTY]).map((text) => ({ text })));

/** Its first line, which is what it's called. Nothing, if it says nothing. */
export const titleOf = ({ content }: Pick<Lettering, "content">) => content.trim().split("\n")[0].trim();

/** A text in the style of a subtitle. Its place is that of the side that its lines are aligned to. */
export function styleOf({ x, y, text }: { x: number; y: number; text: Lettering }): SubtitleStyle {
  const { content: _, width, ...look } = text;
  return { ...STYLE_DEFAULTS, ...look, x, y, width: width ?? WIDEST, isFixed: width !== null, isAnchored: true };
}
