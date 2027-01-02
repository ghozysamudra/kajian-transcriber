import { type Cue, cueAt, spokenAt, spokenIn } from "../pipeline/cues.ts";
import type { Word } from "../pipeline/types.ts";
import type { FrameShape } from "../state/library.ts";
import { arabicFont, latinFont, nearestWeight } from "../style/fonts.ts";
import { colorOf, fadesOf, presenceAt, readableOn, type SubtitleStyle } from "../style/style.ts";
import type { Frame, Placed, Rect } from "./ass.ts";

export type Canvas2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export type ExportCanvas = HTMLCanvasElement | OffscreenCanvas;

/** Lines of a picture that is wider than high. 2160 are 4K. */
const SIZES = ["2160p", "1080p", "720p"] as const;
type Size = (typeof SIZES)[number];

export const SHAPE_SIZES: Record<FrameShape, Record<Size, Frame>> = {
  "16:9": { "2160p": { width: 3840, height: 2160 }, "1080p": { width: 1920, height: 1080 }, "720p": { width: 1280, height: 720 } },
  "9:16": { "2160p": { width: 2160, height: 3840 }, "1080p": { width: 1080, height: 1920 }, "720p": { width: 720, height: 1280 } },
  "1:1": { "2160p": { width: 2160, height: 2160 }, "1080p": { width: 1080, height: 1080 }, "720p": { width: 720, height: 720 } },
};

export type ExportResolution = "original" | Size;

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);

/**
 * Computes H.264-safe (even) output dimensions for a video or audio-only recording. Apart from the original size, they are
 * as large as fits in 3840 × 2160 and so on, upright or not. A smaller picture is enlarged: its subtitles are sharper then.
 */
export function outputDimensions(picture: Frame | undefined, shape: FrameShape, resolution: ExportResolution): Frame {
  if (!picture) return SHAPE_SIZES[shape][resolution === "original" ? "1080p" : resolution];
  let scale = 1;
  if (resolution !== "original") {
    const { width, height } = SHAPE_SIZES["16:9"][resolution];
    scale = Math.min(width / Math.max(picture.width, picture.height), height / Math.min(picture.width, picture.height));
  }
  return { width: even(picture.width * scale), height: even(picture.height * scale) };
}

/** What there is to choose from. A size that is about that of the picture itself isn't another choice. */
export function resolutionsFor(picture: Frame | undefined, shape: FrameShape): ExportResolution[] {
  if (!picture) return [...SIZES];
  const isOther = (size: Size) => Math.abs(outputDimensions(picture, shape, size).width / picture.width - 1) > 0.07;
  return ["original", ...SIZES.filter(isOther)];
}

/** What is best for most. Letters can't be sharper than the picture they are on, so one with less than 1080p is enlarged. */
export function usualResolution(picture: Frame | undefined, shape: FrameShape): ExportResolution {
  if (!picture) return "1080p";
  const isSmall = outputDimensions(picture, shape, "1080p").width > picture.width;
  return isSmall && resolutionsFor(picture, shape).includes("1080p") ? "1080p" : "original";
}

/** Computes the aspect-ratio-preserving destination rectangle to draw `src` into `dst` (contain fit). */
export function containRect(
  srcWidth: number,
  srcHeight: number,
  dstWidth: number,
  dstHeight: number,
): Rect & { letterboxed: boolean } {
  if (srcWidth <= 0 || srcHeight <= 0) return { x: 0, y: 0, width: dstWidth, height: dstHeight, letterboxed: false };
  const scale = Math.min(dstWidth / srcWidth, dstHeight / srcHeight);
  const width = Math.min(dstWidth, Math.round(srcWidth * scale));
  const height = Math.min(dstHeight, Math.round(srcHeight * scale));
  // Snap 1-px rounding mismatches (e.g. from even() rounding on odd-sized sources) to fill cleanly.
  if (Math.abs(width - dstWidth) <= 1 && Math.abs(height - dstHeight) <= 1) {
    return { x: 0, y: 0, width: dstWidth, height: dstHeight, letterboxed: false };
  }
  const x = Math.round((dstWidth - width) / 2);
  const y = Math.round((dstHeight - height) / 2);
  return { x, y, width, height, letterboxed: x > 0 || y > 0 || width < dstWidth || height < dstHeight };
}

/** Parses "1:02:03", "24:11", "24:11.5" or "90" into seconds, or null if invalid. */
export function parseClock(text: string): number | null {
  const clean = text.trim();
  if (!clean) return null;
  const parts = clean.split(":");
  if (parts.length > 3) return null;
  const nums = parts.map(Number);
  if (nums.some((n) => !Number.isFinite(n) || n < 0)) return null;
  if (parts.length === 1) return nums[0];
  if (parts.length === 2) return nums[1] >= 60 ? null : nums[0] * 60 + nums[1];
  return nums[1] >= 60 || nums[2] >= 60 ? null : nums[0] * 3600 + nums[1] * 60 + nums[2];
}

/** Index of the spoken word inside `cue` at `time`, matching `Overlay.tsx`. */
export const spokenWordAt = (words: Word[], cue: Cue, time: number, highlight: SubtitleStyle["highlight"]): number =>
  highlight === "none" ? -1 : spokenAt(words, cue, time);

/** So many pictures a second show a subtitle that appears or goes. */
const FADE_RATE = 30;

/**
 * Sorted output-relative timestamps (s) in `[0, to - from)` for audio-only video export: exact subtitle and spoken-word
 * transitions and fades, plus heartbeat frames at most `maxStep` seconds apart so seeking stays responsive in every player.
 */
export function audioFrameTimes(
  words: Word[],
  cues: Cue[],
  style: Pick<SubtitleStyle, "highlight" | "fadeIn" | "fadeOut">,
  from: number,
  to: number,
  maxStep = 2,
): number[] {
  const length = Math.max(0, to - from);
  if (length <= 0) return [];
  const raw: number[] = [0];
  const push = (t: number) => {
    const rel = t - from;
    if (rel > 0 && rel < length) raw.push(rel);
  };
  for (const cue of cues) {
    if (cue.end <= from) continue;
    if (cue.start >= to) break;
    push(cue.start);
    push(cue.end);
    // What stays for several subtitles comes with the first of them.
    for (const shown of cue.stays?.start === cue.start ? [cue, cue.stays] : [cue]) {
      const [appearing, going] = fadesOf(shown, style);
      for (let i = 1; i <= Math.ceil(appearing * FADE_RATE); i++) push(shown.start + Math.min(appearing, i / FADE_RATE));
      for (let i = 0; i < Math.ceil(going * FADE_RATE); i++) push(shown.end - going + i / FADE_RATE);
    }
    if (style.highlight !== "none") for (const { start } of spokenIn(words, cue)) push(start);
  }
  raw.sort((a, b) => a - b);

  // Of two timestamps closer than 1/60 s only the later one counts, as that is what stays. The video has to begin at 0.
  // Long unchanged stretches are subdivided.
  const minStep = 1 / 60;
  const times: number[] = [];
  for (const t of raw) {
    if (times.length > 1 && t - times[times.length - 1] < minStep) times.pop();
    const prev = times.at(-1);
    if (prev !== undefined && t - prev > maxStep) {
      const steps = Math.ceil((t - prev) / maxStep);
      for (let k = 1; k < steps; k++) times.push(prev + ((t - prev) * k) / steps);
    }
    times.push(t);
  }
  const last = times.at(-1) ?? 0;
  if (length - last > maxStep) {
    const steps = Math.ceil((length - last) / maxStep);
    for (let k = 1; k < steps; k++) times.push(last + ((length - last) * k) / steps);
  }
  return times;
}

interface DrawMetrics {
  em: number;
  arabicEm: number;
  belowEm: number;
  secondBelowEm: number;
  latinCss: string;
  arabicCss: string;
  belowCss: string;
  secondBelowCss: string;
  belowArabicCss: string;
  useOutline: boolean;
  useShadow: boolean;
  spokenBoxText: string;
}

function drawMetrics(style: SubtitleStyle, frame: Frame): DrawMetrics {
  const em = (style.size / 100) * Math.min(frame.width, frame.height);
  const latin = latinFont(style.font);
  const arabic = arabicFont(style.arabicFont);
  const latinAt = (size: number, italic = false) =>
    `${italic ? "italic " : ""}${nearestWeight(latin, style.weight)} ${size}px "${latin.css}", "${latin.name}", sans-serif`;
  const belowEm = em * style.belowScale;
  const secondBelowEm = belowEm * style.secondBelowScale;
  const arabicEm = em * style.arabicScale;
  const arabicAt = (size: number) => `${nearestWeight(arabic, style.weight)} ${size}px "${arabic.css}", "${arabic.name}", serif`;
  return {
    em,
    arabicEm,
    belowEm,
    secondBelowEm,
    latinCss: latinAt(em),
    arabicCss: arabicAt(arabicEm),
    belowCss: latinAt(belowEm),
    secondBelowCss: latinAt(secondBelowEm, style.secondBelowItalic),
    belowArabicCss: arabicAt(arabicEm * style.belowScale),
    useOutline: !style.box && style.outline > 0,
    useShadow: !style.box && style.shadow > 0,
    spokenBoxText: readableOn(style.highlightColor),
  };
}

/** Gives what is drawn next the shadow of text in this style. */
export function castShadow(ctx: Canvas2D, { size, shadow }: Pick<SubtitleStyle, "size" | "shadow">, frame: Frame): void {
  const em = (size / 100) * Math.min(frame.width, frame.height);
  ctx.shadowColor = `rgb(0 0 0 / ${shadow / 100})`;
  ctx.shadowOffsetX = 0.03 * em;
  ctx.shadowOffsetY = 0.05 * em;
  ctx.shadowBlur = 0.09 * em;
}

/**
 * Computes an integer pixel bounding box covering all ink for `placed` (box, highlight pill, outline, drop shadow, and
 * glyph overhangs including Arabic ascenders/descenders), clamped to `frame`.
 */
export function cueBounds(placed: Placed, style: SubtitleStyle, frame: Frame): Rect {
  const em = (style.size / 100) * Math.min(frame.width, frame.height);
  const maxEm = em * Math.max(1, style.arabicScale) * Math.max(1, style.belowScale, style.belowScale * style.secondBelowScale);
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const r of [...placed.boxes, ...placed.lines.flatMap(({ words }) => words.map(({ rect }) => rect))]) {
    left = Math.min(left, r.x);
    top = Math.min(top, r.y);
    right = Math.max(right, r.x + r.width);
    bottom = Math.max(bottom, r.y + r.height);
  }
  for (const line of placed.lines) {
    left = Math.min(left, line.left);
    right = Math.max(right, line.right);
  }

  const outlinePad = !style.box && style.outline > 0 ? (style.outline / 100) * maxEm : 0;
  const shadowPad = !style.box && style.shadow > 0 ? 0.35 * maxEm : 0;
  const pillPadX = style.highlight === "box" ? 0.16 * maxEm : 0;
  const pillPadY = style.highlight === "box" ? 0.08 * maxEm : 0;
  // Generous glyph-overhang safety margin so cursive Arabic swashes/dots are never clipped.
  const padX = Math.ceil(outlinePad + shadowPad + pillPadX + 0.55 * maxEm) + 2;
  const padY = Math.ceil(outlinePad + shadowPad + pillPadY + 0.65 * maxEm) + 2;

  const x = Math.max(0, Math.floor(left - padX));
  const y = Math.max(0, Math.floor(top - padY));
  const x2 = Math.min(frame.width, Math.ceil(right + padX));
  const y2 = Math.min(frame.height, Math.ceil(bottom + padY));
  return { x, y, width: Math.max(0, x2 - x), height: Math.max(0, y2 - y) };
}

/** A subtitle in two: what stands below something else, with the boxes around it, and the rest. */
function inTwo({ boxes, boxStays, lines }: Placed): [below: Placed, verse: Placed] {
  const isBelow = (line: Placed["lines"][number]) => line.words[0].below === true;
  const stays = (i: number) => (boxStays ? boxStays[i] : i === boxes.length - 1);
  return [
    { boxes: boxes.filter((_, i) => stays(i)), lines: lines.filter(isBelow) },
    { boxes: boxes.filter((_, i) => !stays(i)), lines: lines.filter((line) => !isBelow(line)) },
  ];
}

function unionRect(a: Rect | null, b: Rect | null): Rect | null {
  if (!a || a.width <= 0 || a.height <= 0) return b && b.width > 0 && b.height > 0 ? b : null;
  if (!b || b.width <= 0 || b.height <= 0) return a;
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  const x2 = Math.max(a.x + a.width, b.x + b.width);
  const y2 = Math.max(a.y + a.height, b.y + b.height);
  return { x, y, width: x2 - x, height: y2 - y };
}

/** Draws one laid-out subtitle onto a 2D canvas, matching `Subtitle.tsx` and `index.css`. */
export function drawSubtitle(
  ctx: Canvas2D,
  placed: Placed,
  style: SubtitleStyle,
  frame: Frame,
  spokenIndex: number,
  metrics: DrawMetrics = drawMetrics(style, frame),
): void {
  const { em, arabicEm, belowEm, secondBelowEm, latinCss, arabicCss, belowCss, secondBelowCss, belowArabicCss, useOutline, useShadow, spokenBoxText } = metrics;

  ctx.save();
  ctx.textBaseline = "alphabetic";
  // Never from the right: next to other words, fonts let the first letter of an Arabic word reach over the right edge of its place.
  ctx.textAlign = "left";
  ctx.lineJoin = "round";
  ctx.miterLimit = 2;
  if (style.lineHeight !== undefined) ctx.textRendering = "geometricPrecision";

  if (style.box) {
    ctx.save();
    ctx.globalAlpha = style.boxOpacity;
    ctx.fillStyle = style.boxColor;
    for (const { x, y, width, height } of placed.boxes) {
      ctx.beginPath();
      ctx.roundRect(x, y, width, height, Math.min((em * style.boxRadius) / 100, width / 2, height / 2));
      ctx.fill();
    }
    ctx.restore();
  }

  // Spoken-word pill goes behind the letters so it never clips ascenders or descenders of neighbours.
  if (style.highlight === "box" && spokenIndex >= 0) {
    for (const line of placed.lines) {
      for (const word of line.words) {
        if (word.index !== spokenIndex) continue;
        const wordEm = word.arabic ? arabicEm : em;
        const padX = wordEm * 0.14;
        const padY = wordEm * 0.06;
        const { x, y, width, height } = word.rect;
        const r = Math.min(wordEm * 0.2, (width + 2 * padX) / 2, (height + 2 * padY) / 2);
        ctx.fillStyle = style.highlightColor;
        ctx.beginPath();
        ctx.roundRect(x - padX, y - padY, width + 2 * padX, height + 2 * padY, r);
        ctx.fill();
      }
    }
  }

  let shadowActive = false;
  const setShadow = (on: boolean) => {
    if (on) {
      castShadow(ctx, style, frame);
      shadowActive = true;
    } else if (shadowActive) {
      ctx.shadowColor = "transparent";
      ctx.shadowOffsetX = 0;
      ctx.shadowOffsetY = 0;
      ctx.shadowBlur = 0;
      shadowActive = false;
    }
  };

  for (const line of placed.lines) {
    for (const word of line.words) {
      const isSpoken = spokenIndex >= 0 && word.index === spokenIndex && style.highlight !== "none";
      const color = colorOf(style, word);
      ctx.font = word.arabic ? (word.below ? belowArabicCss : arabicCss) : word.secondary ? secondBelowCss : word.below ? belowCss : latinCss;
      // Otherwise that of the page, for which Scheherazade New puts the vowel signs of a lam-alif in the wrong place.
      ctx.lang = word.arabic ? "ar" : "inherit";

      const pieces = (word.pieces ?? [{ text: word.text, x: word.rect.x, rtl: word.arabic || line.rtl, isWord: true }]).map(({ text, x, rtl, isWord }) => {
        const shown = !word.arabic && style.uppercase ? text.toLocaleUpperCase() : text;
        const isMarked = isSpoken && isWord;
        return {
          // Firefox turns a bracket around only next to something that reads from right to left.
          text: rtl && !isWord ? `${shown}\u200F` : shown,
          x,
          direction: rtl ? "rtl" : "ltr",
          isMarked,
          // In its box, a word needs nothing to set it off from the picture.
          isBoxed: isMarked && style.highlight === "box",
        } as const;
      });
      // The outlines first: that of a letter is behind the one before it, however close they are.
      if (useOutline) {
        ctx.strokeStyle = style.outlineColor;
        ctx.lineWidth = (style.outline / 100) * (word.secondary ? secondBelowEm : word.below ? belowEm : em);
        setShadow(useShadow);
        for (const { text, x, direction, isBoxed } of pieces) {
          if (isBoxed) continue;
          ctx.direction = direction;
          ctx.strokeText(text, x, line.baseline);
        }
      }
      for (const { text, x, direction, isMarked, isBoxed } of pieces) {
        ctx.direction = direction;
        setShadow(useShadow && !useOutline && !isBoxed);
        ctx.fillStyle = !isMarked ? color : isBoxed ? spokenBoxText : style.highlightColor;
        ctx.fillText(text, x, line.baseline);
      }
    }
  }

  ctx.restore();
}

/**
 * Caches the rendered subtitle on an off-screen canvas with tight dirty-rect tracking so consecutive video frames with
 * the same cue cost a small cropped `drawImage` instead of blitting the full frame.
 */
export class SubtitlePainter {
  private readonly overlay: ExportCanvas | null;
  private readonly ctx: Canvas2D | null;
  private readonly words: Word[];
  private readonly cues: Cue[];
  private readonly placed: Placed[];
  private readonly bounds: Rect[];
  private readonly style: SubtitleStyle;
  private readonly frame: Frame;
  private readonly metrics: DrawMetrics;
  private lastCue = -2;
  private lastSpoken = -2;
  private dirty: Rect | null = null;
  private directInitialized = false;

  constructor(
    words: Word[],
    cues: Cue[],
    placed: Placed[],
    style: SubtitleStyle,
    frame: Frame,
    options: { overlay?: ExportCanvas | null } = {},
  ) {
    this.words = words;
    this.cues = cues;
    this.placed = placed;
    this.style = style;
    this.frame = frame;
    this.metrics = drawMetrics(style, frame);
    this.bounds = placed.map((p) => cueBounds(p, style, frame));

    if (options.overlay === null) {
      this.overlay = null;
      this.ctx = null;
    } else if (options.overlay) {
      this.overlay = options.overlay;
      this.ctx = options.overlay.getContext("2d") as Canvas2D;
    } else if (typeof OffscreenCanvas !== "undefined") {
      this.overlay = new OffscreenCanvas(frame.width, frame.height);
      this.ctx = this.overlay.getContext("2d") as Canvas2D;
    } else {
      const el = document.createElement("canvas");
      el.width = frame.width;
      el.height = frame.height;
      this.overlay = el;
      this.ctx = el.getContext("2d") as Canvas2D;
    }
  }

  /** Bounding rectangle currently occupied by the active subtitle on the overlay, or null if none. */
  get dirtyRect(): Rect | null {
    return this.dirty;
  }

  /** Returns the active (cue, spoken word) pair at `time`, updating the cached overlay only when it changes. */
  prepare(time: number): { cueIndex: number; spokenIndex: number; changed: boolean } {
    const cueIndex = cueAt(this.cues, time, false);
    const spokenIndex = cueIndex >= 0 ? spokenWordAt(this.words, this.cues[cueIndex], time, this.style.highlight) : -1;
    const changed = cueIndex !== this.lastCue || spokenIndex !== this.lastSpoken;
    if (changed) {
      const prevDirty = this.dirty;
      this.lastCue = cueIndex;
      this.lastSpoken = spokenIndex;
      this.dirty = cueIndex >= 0 ? this.bounds[cueIndex] : null;
      if (this.ctx) {
        if (prevDirty && prevDirty.width > 0 && prevDirty.height > 0) {
          this.ctx.clearRect(prevDirty.x, prevDirty.y, prevDirty.width, prevDirty.height);
        }
        if (cueIndex >= 0) {
          drawSubtitle(this.ctx, this.placed[cueIndex], this.style, this.frame, spokenIndex, this.metrics);
        }
      }
    }
    return { cueIndex, spokenIndex, changed };
  }

  /** Composites only the active subtitle's dirty rectangle onto `target`. Returns true if anything was drawn. */
  paint(target: Canvas2D, time: number): boolean {
    const { cueIndex, spokenIndex } = this.prepare(time);
    const { overlay, ctx, dirty: d } = this;
    if (cueIndex < 0 || !overlay || !ctx || !d || d.width <= 0 || d.height <= 0) return false;
    // All of it at once: on its own, a letter that can be seen through would show its outline.
    const put = (presence: number) => {
      target.globalAlpha = presence;
      target.drawImage(overlay, d.x, d.y, d.width, d.height, d.x, d.y, d.width, d.height);
      target.globalAlpha = 1;
    };
    const cue = this.cues[cueIndex];
    const own = presenceAt(cue, time, this.style);
    const below = cue.stays ? presenceAt(cue.stays, time, this.style) : own;
    if (own === below) {
      put(own);
      return true;
    }
    // What stands below the verse stays while that changes.
    inTwo(this.placed[cueIndex]).forEach((part, i) => {
      ctx.clearRect(d.x, d.y, d.width, d.height);
      drawSubtitle(ctx, part, this.style, this.frame, spokenIndex, this.metrics);
      put(i === 0 ? below : own);
    });
    // The next picture has both again.
    this.lastCue = -2;
    return true;
  }

  /**
   * Draws directly onto a solid-background canvas (for audio-only video export), repainting only the union of the
   * previous and current subtitle dirty rectangles. Returns true if the canvas pixels changed. Subtitles that fade are not
   * drawn like this, see `sceneOf`.
   */
  paintDirect(target: Canvas2D, time: number, background: string): boolean {
    const cueIndex = cueAt(this.cues, time, false);
    const spokenIndex = cueIndex >= 0 ? spokenWordAt(this.words, this.cues[cueIndex], time, this.style.highlight) : -1;
    const changed = !this.directInitialized || cueIndex !== this.lastCue || spokenIndex !== this.lastSpoken;
    if (!changed) return false;

    const prevDirty = this.dirty;
    this.lastCue = cueIndex;
    this.lastSpoken = spokenIndex;
    this.dirty = cueIndex >= 0 ? this.bounds[cueIndex] : null;

    target.fillStyle = background;
    if (!this.directInitialized) {
      this.directInitialized = true;
      target.fillRect(0, 0, this.frame.width, this.frame.height);
    } else {
      const clearArea = unionRect(prevDirty, this.dirty);
      if (clearArea) target.fillRect(clearArea.x, clearArea.y, clearArea.width, clearArea.height);
    }

    if (cueIndex >= 0) {
      drawSubtitle(target, this.placed[cueIndex], this.style, this.frame, spokenIndex, this.metrics);
    }
    return true;
  }
}
