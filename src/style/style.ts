import type { Stretch } from "../pipeline/types.ts";

/** Where text is in the picture. */
export interface Place {
  align: "left" | "center" | "right";
  /** Position in the picture in percent; 0 and 100 touch its edges. */
  x: number;
  y: number;
  /** Lines wrap at this share of the picture's width. */
  width: number;
  /** It is as wide as that, also if its lines are shorter. */
  isFixed?: boolean;
  /** `x` is where the side is that its lines are aligned to, or their middle: that stays there when they get longer. */
  isAnchored?: boolean;
}

/** Where something is, in the unit of whatever it is in. */
interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** How subtitles look, and where they are. Lengths are relative, so the same style fits any video. */
export interface SubtitleStyle extends Place {
  font: string;
  weight: number;
  /** Font size, in percent of the shorter side of the picture. */
  size: number;
  uppercase: boolean;
  color: string;
  /** From one line to the next, next to the font size, and what is added between letters, in percent of it. None: as the font has it. */
  lineHeight?: number;
  letterSpacing?: number;

  arabicFont: string;
  /** Size of Arabic letters next to Latin ones; they look smaller at the same font size. */
  arabicScale: number;
  /** null: like the other text. */
  arabicColor: string | null;

  /** Size of the translation below a verse of the Qur'an, or of a second language below the first, next to that of other text. */
  belowScale: number;
  /** null: like the other text. */
  belowColor: string | null;
  /** How far it is from what is above it, in percent of the font size. null: as far as the letters need it, and what marks them. */
  belowGap: number | null;

  /** Size of the second translation below the main one (when both Indonesian and English are shown), relative to the main translation. */
  secondBelowScale: number;
  /** null: like the main translation. */
  secondBelowColor: string | null;
  /** Whether the second translation is shown in italic. */
  secondBelowItalic: boolean;
  /** How far it is from the main translation above it, in percent of the font size. null: close enough to read together. */
  secondBelowGap: number | null;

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
  /** How round its corners are, and how far it goes beyond the text, in percent of the font size. */
  boxRadius: number;
  boxPadX: number;
  boxPadY: number;

  /** Where the verses of the Qur'an are, while their translation stays with the other subtitles. null: they are there too. */
  versePlace: Place | null;
  /** Where the references to verses of the Qur'an are, apart from the verse and its translation. null: they stay below the verse. */
  referencePlace: Place | null;

  /** How long a subtitle takes to appear, and to go (s). 0: it does so at once. */
  fadeIn: number;
  fadeOut: number;
}

export const STYLE_DEFAULTS: SubtitleStyle = {
  font: "Plus Jakarta Sans",
  weight: 700,
  size: 5.4,
  uppercase: false,
  color: "#ffffff",
  arabicFont: "KFGQPC Uthman Taha Naskh",
  arabicScale: 1.6,
  arabicColor: null,
  belowScale: 0.75,
  belowColor: null,
  belowGap: null,
  secondBelowScale: 0.75,
  secondBelowColor: "#f0c84b",
  secondBelowItalic: true,
  secondBelowGap: null,
  highlight: "none",
  highlightColor: "#ffd23f",
  outline: 7,
  outlineColor: "#101010",
  shadow: 45,
  box: false,
  boxColor: "#000000",
  boxOpacity: 0.72,
  boxRadius: 22,
  boxPadX: 60,
  boxPadY: 32,
  align: "center",
  x: 50,
  y: 92,
  width: 84,
  versePlace: null,
  referencePlace: null,
  fadeIn: 0,
  fadeOut: 0,
};

type Look = Omit<SubtitleStyle, keyof Place | "versePlace" | "referencePlace" | "fadeIn" | "fadeOut">;
const { x: _x, y: _y, align: _align, width: _width, versePlace: _versePlace, referencePlace: _referencePlace, fadeIn: _fadeIn, fadeOut: _fadeOut, ...LOOK } = STYLE_DEFAULTS;

/** Presets change the look, and neither where the subtitles are nor how they come and go. */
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
    look: { ...LOOK, font: "Lora", weight: 500, size: 5.2, color: "#fbf6ea", arabicScale: 1.85, arabicColor: "#f0cf7a", outline: 3, shadow: 70 },
  },
  {
    name: "Recitation",
    look: { ...LOOK, font: "Poppins", weight: 500, size: 5.6, arabicScale: 2.1, belowColor: "#f3ead2", outline: 0, shadow: 70 },
  },
  { name: "Quiet", look: { ...LOOK, font: "Inter", weight: 500, size: 4.2, color: "#f2f2f2", outline: 0, shadow: 70 } },
];

/** What the Arabic looked like in the presets of earlier versions, how large it is now, and the last format of the settings from then. */
const FORMERLY: readonly [font: string, scale: number, now: number, format: number][] = [
  ["Noto Naskh Arabic", 1.25, LOOK.arabicScale, 0],
  ["Amiri", 1.5, 1.85, 0],
  ["Amiri", 1.7, 2.1, 0],
  ["LPMQ Isep Misbah", 1.35, LOOK.arabicScale, 2],
  ["LPMQ Isep Misbah", 1.55, 1.85, 2],
  ["LPMQ Isep Misbah", 1.75, 2.1, 2],
];

/**
 * Gives a style that was chosen in an earlier version the font that its preset has now, unless the Arabic was changed.
 * What looks like an earlier preset in settings of a later format was chosen since, and stays.
 */
export function upToDate<T extends Partial<SubtitleStyle>>(style: T, format = 0): T {
  const now = FORMERLY.find(([font, scale, , last]) => style.arabicFont === font && style.arabicScale === scale && format <= last)?.[2];
  return now ? { ...style, arabicFont: LOOK.arabicFont, arabicScale: now } : style;
}

/** Font sizes are said in whole pixels of a video in 1080p, as other apps do. It is the same share of any other video. */
export const pixelsOf = (size: number) => Math.round(size * 10.8);
export const sizeOf = (pixels: number) => pixels / 10.8;

/** Whether the style still looks like a preset. */
export const matchesPreset = (style: SubtitleStyle, look: Look) =>
  (Object.keys(look) as (keyof Look)[]).every((key) => (key === "size" ? pixelsOf(style.size) === pixelsOf(look.size) : style[key] === look[key]));

/** Which point of something that is aligned like this is the one that stays (share of its width). */
export const ANCHORS = { left: 0, center: 0.5, right: 1 } as const;

/**
 * Puts the point (x %, y %) of a subtitle on the point (x %, y %) of the picture, so that 0 and 100 touch its edges. One
 * that is held by a side goes no further than to an edge.
 */
export const placeOf = ({ align, x, y, width, isFixed, isAnchored }: Place) =>
  ({
    position: "absolute",
    width: isFixed ? `${width}%` : "max-content",
    maxWidth: `${width}%`,
    left: isAnchored ? 0 : `${x}%`,
    top: `${y}%`,
    translate: `${isAnchored ? `clamp(0px, ${x}cqw - ${ANCHORS[align] * 100}%, 100cqw - 100%)` : `${-x}%`} ${-y}%`,
  }) as const;

/** Which part of a subtitle has a place of its own. */
export type PartKind = "reference" | "verse" | "rest";

/** What a subtitle shows in one place, with the style that puts it there. */
export interface Part<W> {
  kind: PartKind;
  lines: W[][];
  style: SubtitleStyle;
}

/** A subtitle in one part, or in more if the verses of the Qur'an or their references have places of their own. */
export function partsOf<W extends { quran?: string; reference?: boolean }>(lines: W[][], style: SubtitleStyle): Part<W>[] {
  const { versePlace, referencePlace } = style;
  const isReference = (line: W[]) => referencePlace !== null && line.length > 0 && line.every((w) => w.reference);
  /** A few other words can be among those of a verse, if somebody put them there. */
  const isVerse = (line: W[]) => versePlace !== null && !isReference(line) && line.filter((w) => w.quran).length * 2 > line.length;
  const parts: Part<W>[] = [
    { kind: "reference", lines: lines.filter(isReference), style: { ...style, ...referencePlace } },
    { kind: "verse", lines: lines.filter(isVerse), style: { ...style, ...versePlace } },
    { kind: "rest", lines: lines.filter((line) => !isReference(line) && !isVerse(line)), style },
  ];
  return parts.filter(({ lines }) => lines.length > 0);
}

/** The color of a word, by its script and by whether it stands below something else. */
export const colorOf = (
  { color, arabicColor, belowColor, secondBelowColor }: SubtitleStyle,
  { arabic, below, secondary }: { arabic: boolean; below?: boolean; secondary?: boolean },
) => (secondary ? secondBelowColor : null) ?? (below ? belowColor : null) ?? (arabic ? arabicColor : null) ?? color;

/** How far a verse has to be from what is below it, next to the font size. The box around a word needs more. */
export const leastGap = ({ arabicScale, highlight }: SubtitleStyle) => arabicScale * (highlight === "box" ? 0.3 : 0.12);

/** How far it is from its translation, where these aren't apart. */
export const verseGap = (style: SubtitleStyle) => (style.belowGap === null ? leastGap(style) : style.belowGap / 100);
/** The same for a line without Arabic: its letters don't reach as far down. */
export const lineGap = (style: SubtitleStyle) => verseGap({ ...style, arabicScale: 1 });
/** How far a second translation is from the main translation above it, next to the font size. */
export const secondBelowGap = ({ belowScale, secondBelowGap }: SubtitleStyle) =>
  secondBelowGap === null ? belowScale * 0.12 : secondBelowGap / 100;

/** How far two overlapping boxes move so that `first` gives way to `second`, and `second` moves only when `first` is at the edge. */
function pairRoom(first: Box, second: Box, frame: Pick<Box, "width" | "height">, gap: number): [first: number, second: number] {
  if (first.x >= second.x + second.width || second.x >= first.x + first.width) return [0, 0];
  const isAbove = first.y + first.height / 2 <= second.y + second.height / 2;
  const [upper, lower] = isAbove ? [first, second] : [second, first];
  const missing = Math.max(0, upper.y + upper.height + gap - lower.y);
  if (missing === 0) return [0, 0];
  const above = Math.max(0, upper.y);
  const below = Math.max(0, frame.height - lower.y - lower.height);
  const then = Math.min(Math.max(0, missing - (isAbove ? above : below)), isAbove ? below : above);
  return isAbove ? [then - missing, then] : [missing - then, -then];
}

/**
 * How far the parts of a subtitle go down, or up (negative), so that they don't cover each other. Earlier parts make room
 * first, as the last one is where all other subtitles are. That moves only when another is at the edge of the frame. What
 * is too much for the frame is cut off there.
 */
export function makeRoom(boxes: readonly Box[], frame: Pick<Box, "width" | "height">, gap: number): number[] {
  const shifts = boxes.map(() => 0);
  if (boxes.length < 2) return shifts;
  if (boxes.length === 2) return pairRoom(boxes[0], boxes[1], frame, gap);
  const at = (i: number): Box => ({ ...boxes[i], y: boxes[i].y + shifts[i] });
  // Resolve later (higher-priority) pairs first, e.g. verse vs rest, then earlier parts (reference) against each.
  const [bShift, cShift] = pairRoom(at(1), at(2), frame, gap);
  shifts[1] += bShift;
  shifts[2] += cShift;
  const [aShift, bShift2] = pairRoom(at(0), at(1), frame, gap);
  shifts[0] += aShift;
  shifts[1] += bShift2;
  // If resolving (0, 1) pushed box 1 into box 2, push box 2 away; if box 2 hits the edge, push 0 and 1 back together.
  if (bShift2 !== 0) {
    const [one, two] = [at(1), at(2)];
    if (one.x < two.x + two.width && two.x < one.x + one.width) {
      const isAbove = one.y + one.height / 2 <= two.y + two.height / 2;
      const [upper, lower] = isAbove ? [one, two] : [two, one];
      const missing = Math.max(0, upper.y + upper.height + gap - lower.y);
      if (missing > 0) {
        const room = Math.max(0, isAbove ? frame.height - lower.y - lower.height : upper.y);
        const moved = Math.min(missing, room);
        const back = missing - moved;
        shifts[2] += isAbove ? moved : -moved;
        shifts[1] += isAbove ? -back : back;
        shifts[0] += isAbove ? -back : back;
      }
    }
  }
  // Also resolve (0, 2) if they overlap directly without box 1 between them.
  const [aShift2, cShift2] = pairRoom(at(0), at(2), frame, gap);
  shifts[0] += aShift2;
  shifts[2] += cShift2;
  return shifts;
}

/** Takes the verses apart from the rest: they go to the middle. If the rest is there, that goes to the bottom. */
export const takenApart = ({ y, width }: Place): Pick<SubtitleStyle, "versePlace" | "y"> => ({
  versePlace: { align: "center", x: 50, y: 50, width },
  y: Math.abs(y - 50) < 25 ? STYLE_DEFAULTS.y : y,
});

/** Takes the reference apart from the rest: it goes to the top, or to the bottom if the rest is already at the top. */
export const referenceApart = ({ y, width }: Place): Pick<SubtitleStyle, "referencePlace"> => ({
  referencePlace: { align: "center", x: 50, y: y < 25 ? STYLE_DEFAULTS.y : 8, width },
});

type Fades = Pick<SubtitleStyle, "fadeIn" | "fadeOut">;

/** How long this subtitle takes to appear and to go (s). If that is more than half of its time, it does both faster. */
export function fadesOf({ start, end }: Stretch, { fadeIn, fadeOut }: Fades): [appearing: number, going: number] {
  const share = Math.min(1, (end - start) / 2 / (fadeIn + fadeOut || 1));
  return [fadeIn * share, fadeOut * share];
}

/** How much of a subtitle is there at a time: nothing at 0, all at 1. */
export function presenceAt(cue: Stretch, time: number, fades: Fades): number {
  const [appearing, going] = fadesOf(cue, fades);
  const [since, left] = [time - cue.start, cue.end - time];
  return Math.min(1, Math.max(0, Math.min(appearing > 0 ? since / appearing : 1, going > 0 ? left / going : 1)));
}

/** Black or white, whichever is easier to read on a colour. */
export function readableOn(hex: string): string {
  const channel = (i: number) => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const light = 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
  return light > 0.36 ? "#101010" : "#ffffff";
}
