import { type Cue, cueAt } from "../pipeline/cues.ts";
import type { Word } from "../pipeline/types.ts";
import type { FrameShape } from "../state/library.ts";
import { arabicFont, latinFont, nearestWeight } from "../style/fonts.ts";
import { readableOn, type SubtitleStyle } from "../style/style.ts";
import type { Frame, Placed, Rect } from "./ass.ts";

export type Canvas2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export type ExportCanvas = HTMLCanvasElement | OffscreenCanvas;

export const SHAPE_SIZES: Record<FrameShape, Record<"1080p" | "720p", Frame>> = {
  "16:9": { "1080p": { width: 1920, height: 1080 }, "720p": { width: 1280, height: 720 } },
  "9:16": { "1080p": { width: 1080, height: 1920 }, "720p": { width: 720, height: 1280 } },
  "1:1": { "1080p": { width: 1080, height: 1080 }, "720p": { width: 720, height: 720 } },
};

export type ExportResolution = "original" | "1080p" | "720p";

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);

/** Computes H.264-safe (even) output dimensions for a video or audio-only recording. */
export function outputDimensions(picture: Frame | undefined, shape: FrameShape, resolution: ExportResolution): Frame {
  if (!picture) return SHAPE_SIZES[shape][resolution === "720p" ? "720p" : "1080p"];
  if (resolution === "original") return { width: even(picture.width), height: even(picture.height) };
  const cap = resolution === "720p" ? 720 : 1080;
  const shorter = Math.min(picture.width, picture.height);
  if (shorter <= cap) return { width: even(picture.width), height: even(picture.height) };
  const scale = cap / shorter;
  return { width: even(picture.width * scale), height: even(picture.height * scale) };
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
export function spokenWordAt(words: Word[], cue: Cue, time: number, highlight: SubtitleStyle["highlight"]): number {
  if (highlight === "none") return -1;
  let i = cue.from;
  while (i + 1 < cue.to && words[i + 1].start <= time) i++;
  return i;
}

/**
 * Sorted output-relative timestamps (s) in `[0, to - from)` for audio-only video export: exact subtitle and spoken-word
 * transitions, plus heartbeat frames at most `maxStep` seconds apart so seeking stays responsive in every player.
 */
export function audioFrameTimes(
  words: Word[],
  cues: Cue[],
  highlight: SubtitleStyle["highlight"],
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
    if (highlight !== "none") {
      for (let i = cue.from + 1; i < cue.to; i++) push(words[i].start);
    }
  }
  raw.sort((a, b) => a - b);

  // Deduplicate timestamps closer than 1/60 s and subdivide long unchanged stretches.
  const minStep = 1 / 60;
  const times: number[] = [];
  for (const t of raw) {
    const prev = times.at(-1);
    if (prev !== undefined && t - prev < minStep) continue;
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
  latinCss: string;
  arabicCss: string;
  belowCss: string;
  useOutline: boolean;
  useShadow: boolean;
  spokenBoxText: string;
  shadowColor: string;
}

function drawMetrics(style: SubtitleStyle, frame: Frame): DrawMetrics {
  const em = (style.size / 100) * Math.min(frame.width, frame.height);
  const latin = latinFont(style.font);
  const arabic = arabicFont(style.arabicFont);
  const latinAt = (size: number) => `${nearestWeight(latin, style.weight)} ${size}px "${latin.css}", "${latin.name}", sans-serif`;
  const belowEm = em * style.belowScale;
  const arabicEm = em * style.arabicScale;
  const arabicCss = `${nearestWeight(arabic, style.weight)} ${arabicEm}px "${arabic.css}", "${arabic.name}", serif`;
  return {
    em,
    arabicEm,
    belowEm,
    latinCss: latinAt(em),
    arabicCss,
    belowCss: latinAt(belowEm),
    useOutline: !style.box && style.outline > 0,
    useShadow: !style.box && style.shadow > 0,
    spokenBoxText: readableOn(style.highlightColor),
    shadowColor: `rgb(0 0 0 / ${style.shadow / 100})`,
  };
}

/**
 * Computes an integer pixel bounding box covering all ink for `placed` (box, highlight pill, outline, drop shadow, and
 * glyph overhangs including Arabic ascenders/descenders), clamped to `frame`.
 */
export function cueBounds(placed: Placed, style: SubtitleStyle, frame: Frame): Rect {
  const em = (style.size / 100) * Math.min(frame.width, frame.height);
  const maxEm = Math.max(em, em * style.arabicScale);
  let left = placed.box.x;
  let top = placed.box.y;
  let right = placed.box.x + placed.box.width;
  let bottom = placed.box.y + placed.box.height;

  for (const line of placed.lines) {
    if (line.left < left) left = line.left;
    if (line.right > right) right = line.right;
    for (const word of line.words) {
      const r = word.rect;
      if (r.x < left) left = r.x;
      if (r.y < top) top = r.y;
      if (r.x + r.width > right) right = r.x + r.width;
      if (r.y + r.height > bottom) bottom = r.y + r.height;
    }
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
  const { em, arabicEm, belowEm, latinCss, arabicCss, belowCss, useOutline, useShadow, spokenBoxText, shadowColor } = metrics;

  ctx.save();
  ctx.textBaseline = "alphabetic";
  ctx.lineJoin = "round";
  ctx.miterLimit = 2;

  if (style.box) {
    const { x, y, width, height } = placed.box;
    const radius = Math.min((em * style.boxRadius) / 100, width / 2, height / 2);
    ctx.save();
    ctx.globalAlpha = style.boxOpacity;
    ctx.fillStyle = style.boxColor;
    ctx.beginPath();
    ctx.roundRect(x, y, width, height, radius);
    ctx.fill();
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
  const setShadow = (on: boolean, wordEm: number) => {
    if (on) {
      ctx.shadowColor = shadowColor;
      ctx.shadowOffsetX = 0.03 * wordEm;
      ctx.shadowOffsetY = 0.05 * wordEm;
      ctx.shadowBlur = 0.09 * wordEm;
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
      const wordEm = word.below ? belowEm : word.arabic ? arabicEm : em;
      const isSpoken = spokenIndex >= 0 && word.index === spokenIndex && style.highlight !== "none";
      const text = !word.arabic && style.uppercase ? word.text.toLocaleUpperCase() : word.text;
      const fill = isSpoken
        ? style.highlight === "box"
          ? spokenBoxText
          : style.highlightColor
        : word.arabic
          ? (style.arabicColor ?? style.color)
          : word.below
            ? (style.belowColor ?? style.color)
            : style.color;

      const rtl = word.arabic || line.rtl;
      ctx.font = word.below ? belowCss : word.arabic ? arabicCss : latinCss;
      // Otherwise that of the page, for which Scheherazade New puts the vowel signs of a lam-alif in the wrong place.
      ctx.lang = word.arabic ? "ar" : "inherit";
      ctx.direction = rtl ? "rtl" : "ltr";
      ctx.textAlign = rtl ? "right" : "left";
      const x = rtl ? word.rect.x + word.rect.width : word.rect.x;
      const y = line.baseline;

      const dropShadow = useShadow && !(isSpoken && style.highlight === "box");
      if (useOutline) {
        setShadow(dropShadow, wordEm);
        ctx.strokeStyle = style.outlineColor;
        ctx.lineWidth = (style.outline / 100) * wordEm;
        ctx.strokeText(text, x, y);
        setShadow(false, wordEm);
      } else {
        setShadow(dropShadow, wordEm);
      }
      ctx.fillStyle = fill;
      ctx.fillText(text, x, y);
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
    const { cueIndex } = this.prepare(time);
    const d = this.dirty;
    if (cueIndex < 0 || !this.overlay || !d || d.width <= 0 || d.height <= 0) return false;
    target.drawImage(this.overlay, d.x, d.y, d.width, d.height, d.x, d.y, d.width, d.height);
    return true;
  }

  /**
   * Draws directly onto a solid-background canvas (for audio-only video export), repainting only the union of the
   * previous and current subtitle dirty rectangles. Returns true if the canvas pixels changed.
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
