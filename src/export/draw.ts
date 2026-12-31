import { type Cue, cueAt } from "../pipeline/cues.ts";
import type { Word } from "../pipeline/types.ts";
import type { FrameShape } from "../state/library.ts";
import { arabicFont, latinFont, nearestWeight } from "../style/fonts.ts";
import { readableOn, type SubtitleStyle } from "../style/style.ts";
import type { Frame, Placed } from "./ass.ts";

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
  maxStep = 0.5,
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

/** Draws one laid-out subtitle onto a 2D canvas, matching `Subtitle.tsx` and `index.css`. */
export function drawSubtitle(
  ctx: CanvasRenderingContext2D,
  words: Word[],
  placed: Placed,
  style: SubtitleStyle,
  frame: Frame,
  spokenIndex: number,
): void {
  const em = (style.size / 100) * Math.min(frame.width, frame.height);
  const latin = latinFont(style.font);
  const arabic = arabicFont(style.arabicFont);
  const latinCss = `${nearestWeight(latin, style.weight)} ${em}px "${latin.css}", "${latin.name}", sans-serif`;
  const arabicEm = em * style.arabicScale;
  const arabicCss = `${nearestWeight(arabic, style.weight)} ${arabicEm}px "${arabic.css}", "${arabic.name}", serif`;
  const useOutline = !style.box && style.outline > 0;
  const useShadow = !style.box && style.shadow > 0;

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

  for (const line of placed.lines) {
    for (const word of line.words) {
      const wordEm = word.arabic ? arabicEm : em;
      const isSpoken = word.index === spokenIndex && style.highlight !== "none";
      const raw = words[word.index].text;
      const text = !word.arabic && style.uppercase ? raw.toLocaleUpperCase() : raw;
      const fill = isSpoken
        ? style.highlight === "box"
          ? readableOn(style.highlightColor)
          : style.highlightColor
        : word.arabic
          ? (style.arabicColor ?? style.color)
          : style.color;

      const rtl = word.arabic || line.rtl;
      ctx.font = word.arabic ? arabicCss : latinCss;
      ctx.direction = rtl ? "rtl" : "ltr";
      ctx.textAlign = rtl ? "right" : "left";
      const x = rtl ? word.rect.x + word.rect.width : word.rect.x;
      const y = line.baseline;

      const dropShadow = useShadow && !(isSpoken && style.highlight === "box");
      const setShadow = (on: boolean) => {
        if (on) {
          ctx.shadowColor = `rgb(0 0 0 / ${style.shadow / 100})`;
          ctx.shadowOffsetX = 0.03 * wordEm;
          ctx.shadowOffsetY = 0.05 * wordEm;
          ctx.shadowBlur = 0.09 * wordEm;
        } else {
          ctx.shadowColor = "transparent";
          ctx.shadowOffsetX = 0;
          ctx.shadowOffsetY = 0;
          ctx.shadowBlur = 0;
        }
      };

      if (useOutline) {
        setShadow(dropShadow);
        ctx.strokeStyle = style.outlineColor;
        ctx.lineWidth = (style.outline / 100) * wordEm;
        ctx.strokeText(text, x, y);
        setShadow(false);
      } else {
        setShadow(dropShadow);
      }
      ctx.fillStyle = fill;
      ctx.fillText(text, x, y);
    }
  }

  ctx.restore();
}

/** Caches the rendered subtitle on an off-screen canvas so consecutive video frames with the same cue cost one drawImage. */
export class SubtitlePainter {
  private readonly overlay: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly words: Word[];
  private readonly cues: Cue[];
  private readonly placed: Placed[];
  private readonly style: SubtitleStyle;
  private readonly frame: Frame;
  private lastCue = -2;
  private lastSpoken = -2;

  constructor(words: Word[], cues: Cue[], placed: Placed[], style: SubtitleStyle, frame: Frame) {
    this.words = words;
    this.cues = cues;
    this.placed = placed;
    this.style = style;
    this.frame = frame;
    this.overlay = document.createElement("canvas");
    this.overlay.width = frame.width;
    this.overlay.height = frame.height;
    this.ctx = this.overlay.getContext("2d") as CanvasRenderingContext2D;
  }

  /** Returns the active (cue, spoken word) pair at `time`, updating the cached overlay only when it changes. */
  prepare(time: number): { cueIndex: number; spokenIndex: number; changed: boolean } {
    const cueIndex = cueAt(this.cues, time, false);
    const spokenIndex = cueIndex >= 0 ? spokenWordAt(this.words, this.cues[cueIndex], time, this.style.highlight) : -1;
    const changed = cueIndex !== this.lastCue || spokenIndex !== this.lastSpoken;
    if (changed) {
      this.lastCue = cueIndex;
      this.lastSpoken = spokenIndex;
      this.ctx.clearRect(0, 0, this.frame.width, this.frame.height);
      if (cueIndex >= 0) {
        drawSubtitle(this.ctx, this.words, this.placed[cueIndex], this.style, this.frame, spokenIndex);
      }
    }
    return { cueIndex, spokenIndex, changed };
  }

  /** Composites the active subtitle onto `target`. Returns true if anything was drawn. */
  paint(target: CanvasRenderingContext2D, time: number): boolean {
    const { cueIndex } = this.prepare(time);
    if (cueIndex < 0) return false;
    target.drawImage(this.overlay, 0, 0);
    return true;
  }
}
