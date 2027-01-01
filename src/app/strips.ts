import { clock, exact } from "../export/plain.ts";
import { type Cue, cueAt, cueLines } from "../pipeline/cues.ts";
import { PEAKS_PER_SECOND } from "../pipeline/recitation.ts";
import { lineText, readsRightToLeft } from "../pipeline/text.ts";
import type { Word } from "../pipeline/types.ts";
import { type Font, writtenIn } from "../style/fonts.ts";
import type { sliding } from "./bars.ts";
import { rulerSteps, zoom } from "./zoom.ts";

// What is drawn on the timeline: the whole recording as a strip, colored by language, and what is around the playhead, closer.
// That has the times with the subtitles below them, which show at once what a change to their length does, and the sound of the
// recording in the parts it's cut into.

/** How high these are (px). */
export const OVERVIEW = 40;
export const RULER = 16;
export const BLOCKS = 36;
export const SOUND = 36;

/** Colors of the page that are drawn with. A canvas cannot read them, so hidden elements wear them. */
export const TONES = {
  id: "var(--color-lang-id)",
  ar: "var(--color-lang-ar)",
  en: "var(--color-lang-en)",
  quiet: "var(--color-kumo-line)",
  text: "var(--text-color-kumo-default)",
  subtle: "var(--text-color-kumo-subtle)",
  page: "var(--color-kumo-canvas)",
  part: "var(--color-kumo-tint)",
  block: "var(--color-kumo-fill)",
  on: "var(--color-kumo-brand)",
};
type Tones = Record<keyof typeof TONES, string>;

/** The colors as they are now. */
export const tonesIn = (root: Element) =>
  Object.fromEntries([...root.querySelectorAll<HTMLElement>("[data-tone]")].map((e) => [e.dataset.tone, getComputedStyle(e).color])) as Tones;

/** What is heard. */
export interface Sound {
  /** As it was said: these tell the language. */
  words: Word[];
  /** Twenty a second, see `levels`. */
  level: Float32Array;
  duration: number;
  /** How much of it is transcribed. */
  heard: number;
  /** When each part starts; there are several when the recording was cut. */
  starts: number[];
}

/** What is written below the times. */
export interface Written {
  words: Word[];
  /** What verses are written in. */
  quranFont: Font;
  cues: Cue[];
  duration: number;
}

/** The first word that ends after `time`. */
function wordAfter(words: Word[], time: number): number {
  let [low, high] = [0, words.length];
  while (low < high) {
    const mid = (low + high) >> 1;
    if (words[mid].end > time) high = mid;
    else low = mid + 1;
  }
  return low;
}

/** Loudness (0–1) by what is usual in the recording, so that quiet ones are not flat and loud ones not one block. */
export function levels(peaks: Uint8Array): Float32Array {
  const usual = Math.max(40, Uint8Array.from(peaks).sort()[Math.floor(peaks.length * 0.98)] ?? 0);
  return Float32Array.from(peaks, (p) => Math.min(1, p / usual) ** 2.2);
}

function mean(level: Float32Array, from: number, to: number): number {
  const first = Math.max(0, Math.floor(from + 1e-6));
  const last = Math.min(level.length, Math.max(first + 1, Math.ceil(to - 1e-6)));
  let sum = 0;
  for (let i = first; i < last; i++) sum += level[i];
  return last > first ? sum / (last - first) : 0;
}

/** Sizes a canvas to its element, for the screen's pixels, and clears it. */
function prepare(canvas: HTMLCanvasElement, height: number) {
  const scale = devicePixelRatio || 1;
  const width = canvas.clientWidth;
  if (canvas.width !== Math.round(width * scale) || canvas.height !== Math.round(height * scale)) {
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
  }
  const g = canvas.getContext("2d") as CanvasRenderingContext2D;
  g.setTransform(scale, 0, 0, scale, 0, 0);
  g.clearRect(0, 0, width, height);
  return { g, width };
}

/** What is in view when it's close: the player is always in the middle. */
function closeTo(now: number, width: number) {
  const perSecond = 100 / zoom.get().seconds;
  const from = now - width / perSecond / 2;
  return { perSecond, from, to: from + width / perSecond, x: (time: number) => (time - from) * perSecond };
}

/** A bar with the space next to it, at least (px). */
const BAR = 3;

/** Draws how loud it is between two times, in bars of `step` seconds and in the color of the language that is spoken. */
function drawBars(
  g: CanvasRenderingContext2D,
  { words, level, duration, heard }: Sound,
  tone: Tones,
  { from, to, step, perSecond, middle, height }: { from: number; to: number; step: number; perSecond: number; middle: number; height: number },
) {
  const wide = Math.min(6, step * perSecond) - 1;
  let w = wordAfter(words, from);
  for (let i = Math.max(0, Math.floor(from / step)); i * step < Math.min(duration, to); i++) {
    const [a, b] = [i * step, (i + 1) * step];
    // A phrase of a few seconds is thinner than a bar in an hour: Arabic and English show from a fifth of it on.
    const spoken = { id: 0, ar: 0, en: 0 };
    while (w > 0 && words[w - 1].end > a) w--;
    while (w < words.length && words[w].start < b) {
      if (words[w].end > a) spoken[words[w].lang] += Math.min(b, words[w].end) - Math.max(a, words[w].start);
      w++;
    }
    const all = spoken.id + spoken.ar + spoken.en;
    const lang = !all ? "quiet" : spoken.ar >= spoken.en && spoken.ar > all / 5 ? "ar" : spoken.en > all / 5 ? "en" : "id";
    g.globalAlpha = a < heard ? 1 : 0.5;
    g.fillStyle = tone[lang];
    const h = Math.max(2, mean(level, a * PEAKS_PER_SECOND, b * PEAKS_PER_SECOND) * height);
    g.beginPath();
    g.roundRect(((a + b) / 2 - from) * perSecond - wide / 2, middle - h / 2, wide, h, 1);
    g.fill();
  }
  g.globalAlpha = 1;
}

/** Draws the whole recording. */
export function drawOverview(canvas: HTMLCanvasElement, sound: Sound, tone: Tones) {
  const { g, width } = prepare(canvas, OVERVIEW);
  const { duration, starts } = sound;
  if (!duration) return;
  const perSecond = width / duration;
  drawBars(g, sound, tone, { from: 0, to: duration, step: duration / Math.floor(width / BAR), perSecond, middle: OVERVIEW / 2, height: OVERVIEW - 6 });
  for (const start of starts.slice(1)) {
    const x = Math.round(start * perSecond);
    g.clearRect(x - 2.5, 0, 5, OVERVIEW);
    g.fillStyle = tone.subtle;
    g.fillRect(x - 0.5, 0, 1, OVERVIEW);
  }
}

function drawRuler(g: CanvasRenderingContext2D, tone: Tones, { from, to, perSecond }: ReturnType<typeof closeTo>, duration: number) {
  const { step, parts } = rulerSteps(100 / perSecond);
  const mark = step / parts;
  g.fillStyle = tone.subtle;
  for (let i = Math.max(0, Math.floor(from / mark) - parts); i * mark <= Math.min(duration, to); i++) {
    const x = Math.round((i * mark - from) * perSecond);
    const isMain = i % parts === 0;
    g.globalAlpha = isMain ? 0.9 : 0.4;
    g.fillRect(x, RULER - (isMain ? 9 : 5), 1, isMain ? 7 : 3);
    if (isMain) g.fillText(step < 1 ? exact(i * mark) : clock(i * mark + 0.01), x + 4, 6);
  }
  g.globalAlpha = 1;
}

/** In a narrower block, there is no room for text (px). */
const LEGIBLE = 30;

/** Draws the times around the playhead, and the subtitles below them. */
export function drawTimes(canvas: HTMLCanvasElement, { words, cues, quranFont, duration }: Written, tone: Tones, now: number) {
  const { g, width } = prepare(canvas, RULER + BLOCKS);
  const view = closeTo(now, width);
  const family = getComputedStyle(canvas).fontFamily;
  g.textBaseline = "middle";
  g.font = `10px ${family}`;
  drawRuler(g, tone, view, duration);

  const [top, tall] = [RULER + 1, BLOCKS - 2];
  const font = `12px ${family}`;
  let last = -Infinity;
  for (let i = Math.max(0, cueAt(cues, view.from, true)); i < cues.length && cues[i].start < view.to; i++) {
    const cue = cues[i];
    const [a, b] = [view.x(cue.start), view.x(cue.end)];
    const on = now >= cue.start && now < cue.end;
    // From far away, many share a pixel.
    if (b - last < 2 && !on) continue;
    last = b;
    g.fillStyle = tone.block;
    g.beginPath();
    g.roundRect(a + 0.5, top, Math.max(2, b - a - 1), tall, 5);
    g.fill();
    if (on) {
      g.strokeStyle = tone.on;
      g.lineWidth = 1.5;
      g.stroke();
    }
    if (b - a < LEGIBLE) continue;
    g.save();
    g.beginPath();
    g.rect(a + 7, top, b - a - 13, tall);
    g.clip();
    g.fillStyle = tone.text;
    const [line] = cueLines(words, { ...cue, line2: undefined });
    const rtl = readsRightToLeft(line);
    [g.direction, g.textAlign] = rtl ? ["rtl", "right"] : ["ltr", "left"];
    g.font = cue.verse ? `18px "${quranFont.css}", serif` : font;
    g.fillText(cue.verse ? writtenIn(quranFont, lineText(line)) : lineText(line), rtl ? b - 8 : a + 8, top + tall / 2 + 0.5);
    g.restore();
  }
}

/**
 * Draws the sound around the playhead, in the parts the recording is cut into. The one that is played is what the tools
 * change; `isTaken`: it has handles to drag its ends by. `trim`: one of these is dragged now.
 */
export function drawSound(canvas: HTMLCanvasElement, sound: Sound, tone: Tones, now: number, isTaken: boolean, trim: ReturnType<typeof sliding.get>["trim"]) {
  const { g, width } = prepare(canvas, SOUND);
  const { starts, duration } = sound;
  const { perSecond, from, to, x } = closeTo(now, width);
  const [top, tall] = [1, SOUND - 2];
  const current = trim?.part ?? starts.findLastIndex((start) => start <= now + 1e-3);
  const endOf = (part: number) => starts[part + 1] ?? duration;
  /** Rounding makes a browser draw what starts far away in the wrong place. */
  const within = (px: number) => Math.max(-20, Math.min(width + 20, px));
  const box = (start: number, end: number) => {
    const [a, b] = [within(x(start) + 0.75), within(x(end) - 0.75)];
    g.beginPath();
    g.roundRect(a, top, Math.max(1, b - a), tall, 5);
  };
  g.fillStyle = tone.part;
  starts.forEach((start, part) => {
    if (endOf(part) < from || start > to) return;
    box(start, endOf(part));
    g.fill();
  });
  const step = Math.max(1, Math.ceil((BAR / perSecond) * PEAKS_PER_SECOND - 0.01)) / PEAKS_PER_SECOND;
  drawBars(g, sound, tone, { from, to, step, perSecond, middle: SOUND / 2, height: SOUND - 8 });

  let [start, end] = [starts[current], endOf(current)];
  if (trim) {
    const edge = trim.side < 0 ? start : end;
    const moved = edge + trim.by;
    const [a, b] = [x(Math.min(edge, moved)), x(Math.max(edge, moved))].map(within);
    // What goes fades into the page, and what comes back is over what it will push away.
    const isBack = trim.by * trim.side > 0;
    g.fillStyle = tone.page;
    g.globalAlpha = isBack ? 1 : 0.75;
    g.fillRect(a, 0, b - a, SOUND);
    g.globalAlpha = 0.25;
    g.fillStyle = tone.on;
    if (isBack) g.fillRect(a, top, b - a, tall);
    g.globalAlpha = 1;
    if (trim.side < 0) start = moved;
    else end = moved;
  }
  if (starts.length < 2 && !isTaken && !trim) return;
  g.strokeStyle = tone.on;
  g.lineWidth = 1.5;
  box(start, end);
  g.stroke();
  if (!isTaken && !trim) return;
  g.fillStyle = tone.on;
  for (const px of [x(start) + 4, x(end) - 7]) {
    g.beginPath();
    g.roundRect(px, SOUND / 2 - 7, 3, 14, 1.5);
    g.fill();
  }
}
