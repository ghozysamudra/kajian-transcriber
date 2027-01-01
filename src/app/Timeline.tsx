import { type KeyboardEvent, type PointerEvent, type RefObject, useEffect, useMemo, useRef } from "react";
import { clock, exact } from "../export/plain.ts";
import { startsOf } from "../pipeline/clips.ts";
import { type Cue, cueAt, cueLines } from "../pipeline/cues.ts";
import { PEAKS_PER_SECOND } from "../pipeline/recitation.ts";
import { unfolded } from "../pipeline/repeats.ts";
import { lineText, readsRightToLeft } from "../pipeline/text.ts";
import { LANGS, type Word } from "../pipeline/types.ts";
import { useOriginalWords, useQuranFont, useSubtitles } from "../state/cues.ts";
import { heardOf, lengthOf, peaksOf } from "../state/cut.ts";
import { currentTime, onTick, seek, useTime } from "../state/playback.ts";
import { useSession } from "../state/session.ts";
import { useStore } from "../state/store.ts";
import { type Font, writtenIn } from "../style/fonts.ts";
import { arranged } from "./arranged.ts";
import { type Bar, ROW, rowCount, useBarDrag, useBars } from "./bars.ts";
import { useT } from "./i18n.ts";
import { ZoomInIcon, ZoomOutIcon } from "./icons.tsx";
import { useFonts } from "./layout.tsx";
import { IconButton } from "./parts.tsx";
import { useMode } from "./theme.ts";
import { fitZoom, rulerSteps, setZoom, setZoomLevel, zoom, ZOOM_STEP, zoomBy, zoomByPinch, zoomByWheel, zoomLevel } from "./zoom.ts";

// Two strips: the whole recording, coloured by language, and what is around the playhead, as close as one likes, with the
// parts the recording is cut into and the subtitles as blocks, which show at once what a change to their length does.
// Below these are the layers that are seen only in a part of the time.

const OVERVIEW = 40;
/** The close-up, from top to bottom: times, sound, subtitles. */
const RULER = 16;
const WAVE = 36;
const BLOCKS = 36;
const CLOSEUP = RULER + WAVE + 4 + BLOCKS;

/** Colors of the page that are drawn with. A canvas cannot read them, so hidden elements wear them. */
const TONES = {
  id: "var(--color-lang-id)",
  ar: "var(--color-lang-ar)",
  en: "var(--color-lang-en)",
  quiet: "var(--color-kumo-line)",
  text: "var(--text-color-kumo-default)",
  subtle: "var(--text-color-kumo-subtle)",
  part: "var(--color-kumo-tint)",
  block: "var(--color-kumo-fill)",
  on: "var(--color-kumo-brand)",
};
type Tone = keyof typeof TONES;

interface Scene {
  /** Spoken audio words (always original transcript, for language-colored waveform). */
  spokenWords: Word[];
  /** Active track words (original or translated, for subtitle cue blocks). */
  words: Word[];
  /** What verses are written in. */
  quranFont: Font;
  cues: Cue[];
  /** Twenty a second. */
  level: Float32Array;
  duration: number;
  heard: number;
  /** When each part starts; there are several when the recording was cut. */
  starts: number[];
  bars: Bar[];
  /** The layer that is chosen. */
  chosen: string;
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
function levels(peaks: Uint8Array): Float32Array {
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

/** A bar with the space next to it, at least (px). */
const BAR = 3;

/** Draws how loud it is between two times, in bars of `step` seconds and in the color of the language that is spoken. */
function drawBars(
  g: CanvasRenderingContext2D,
  { spokenWords: words, level, duration, heard }: Scene,
  tone: Record<Tone, string>,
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

function drawOverview(canvas: HTMLCanvasElement, scene: Scene, tone: Record<Tone, string>) {
  const { g, width } = prepare(canvas, OVERVIEW);
  const { duration, starts } = scene;
  if (!duration) return;
  const perSecond = width / duration;
  drawBars(g, scene, tone, { from: 0, to: duration, step: duration / Math.floor(width / BAR), perSecond, middle: OVERVIEW / 2, height: OVERVIEW - 6 });
  for (const start of starts.slice(1)) {
    const x = Math.round(start * perSecond);
    g.clearRect(x - 2.5, 0, 5, OVERVIEW);
    g.fillStyle = tone.subtle;
    g.fillRect(x - 0.5, 0, 1, OVERVIEW);
  }
}

function drawRuler(g: CanvasRenderingContext2D, tone: Record<Tone, string>, from: number, to: number, perSecond: number, duration: number) {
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

/** Draws the parts the recording is cut into, behind their sound: the one that is played is what the tools change. */
function drawParts(g: CanvasRenderingContext2D, { starts, duration }: Scene, tone: Record<Tone, string>, x: (time: number) => number, width: number, now: number) {
  const current = starts.findLastIndex((start) => start <= now + 1e-3);
  starts.forEach((start, i) => {
    const [a, b] = [x(start) + 1.5, x(starts[i + 1] ?? duration) - 1.5];
    if (b < -5 || a > width + 5) return;
    g.fillStyle = tone.part;
    g.beginPath();
    g.roundRect(a, RULER + 1, Math.max(1, b - a), WAVE - 2, 5);
    g.fill();
    if (i !== current) return;
    g.strokeStyle = tone.on;
    g.lineWidth = 1.5;
    g.stroke();
  });
}

/** In a narrower block, there is no room for text (px). */
const LEGIBLE = 30;

/** Draws the layers, each as long as it's seen. */
function drawLayers(g: CanvasRenderingContext2D, { bars, chosen }: Scene, tone: Record<Tone, string>, x: (time: number) => number, width: number, font: string) {
  g.font = font;
  for (const { id, name, start, end, row } of bars) {
    // Rounding makes a browser draw what starts far away in the wrong place.
    const [a, b] = [Math.max(-20, x(start) + 0.5), Math.min(width + 20, x(end) - 0.5)];
    if (b < a) continue;
    const top = CLOSEUP + row * ROW + 4;
    g.beginPath();
    g.roundRect(a, top, Math.max(2, b - a), ROW - 5, 5);
    g.fillStyle = tone.on;
    g.globalAlpha = id === chosen ? 0.35 : 0.18;
    g.fill();
    g.globalAlpha = 1;
    if (id === chosen) {
      g.strokeStyle = tone.on;
      g.lineWidth = 1.5;
      g.stroke();
    }
    if (b - a < LEGIBLE) continue;
    g.save();
    g.beginPath();
    g.rect(a + 7, top, b - a - 13, ROW - 5);
    g.clip();
    g.fillStyle = tone.text;
    [g.direction, g.textAlign] = ["ltr", "left"];
    g.fillText(name, Math.max(a, 0) + 8, top + ROW / 2 - 2);
    g.restore();
  }
}

function drawCloseup(canvas: HTMLCanvasElement, scene: Scene, tone: Record<Tone, string>, now: number) {
  const height = CLOSEUP + rowCount(scene.bars) * ROW;
  const { g, width } = prepare(canvas, height);
  const { words, cues, duration, starts, quranFont } = scene;
  const perSecond = 100 / zoom.get().seconds;
  const seconds = width / perSecond;
  const from = now - seconds / 2;
  const x = (time: number) => (time - from) * perSecond;
  const family = getComputedStyle(canvas).fontFamily;

  g.textBaseline = "middle";
  g.font = `10px ${family}`;
  drawRuler(g, tone, from, from + seconds, perSecond, duration);
  if (starts.length > 1) drawParts(g, scene, tone, x, width, now);
  const step = Math.max(1, Math.ceil((BAR / perSecond) * PEAKS_PER_SECOND - 0.01)) / PEAKS_PER_SECOND;
  drawBars(g, scene, tone, { from, to: from + seconds, step, perSecond, middle: RULER + WAVE / 2, height: WAVE - 8 });

  const [top, tall] = [CLOSEUP - BLOCKS + 1, BLOCKS - 2];
  const font = `12px ${family}`;
  let last = -Infinity;
  for (let i = Math.max(0, cueAt(cues, from, true)); i < cues.length && cues[i].start < from + seconds; i++) {
    const cue = cues[i];
    const [a, b] = [x(cue.start), x(cue.end)];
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

  drawLayers(g, scene, tone, x, width, font);

  g.fillStyle = tone.text;
  g.fillRect(Math.round(width / 2) - 0.75, 0, 1.5, height);
}

export function Timeline({ closeup: isNear = true, onArrange }: { closeup?: boolean; onArrange: () => void }) {
  const original = useOriginalWords();
  const spokenWords = useMemo(() => unfolded(original), [original]);
  const { words, cues } = useSubtitles();
  const quranFont = useQuranFont();
  const peaks = useSession((s) => s.project && peaksOf(s.project));
  const duration = useSession((s) => (s.project ? lengthOf(s.project) : 0));
  const heard = useSession((s) => (s.project ? heardOf(s.project) : 0));
  const clips = useSession((s) => s.project?.clips);
  const starts = useMemo(() => (clips ? startsOf(clips) : [0]), [clips]);
  const recited = useSession((s) => s.project?.murottal !== undefined);
  const level = useMemo(() => levels(peaks ?? new Uint8Array(0)), [peaks]);
  const bars = useBars();
  const chosen = useStore(arranged, (s) => s.chosen);
  const mode = useMode();
  const box = useRef<HTMLDivElement>(null);
  const overview = useRef<HTMLCanvasElement>(null);
  const closeup = useRef<HTMLCanvasElement>(null);
  const head = useRef<HTMLSpanElement>(null);
  const view = useRef<HTMLSpanElement>(null);
  const shown = useTime(Math.floor);
  const fonts = useFonts();
  const m = useT();

  useEffect(() => {
    const [root, all, near] = [box.current, overview.current, closeup.current];
    if (!root || !all) return;
    const scene: Scene = { spokenWords, words, cues, quranFont, level, duration, heard, starts, bars, chosen };
    const tone = Object.fromEntries(
      [...root.querySelectorAll<HTMLElement>("[data-tone]")].map((e) => [e.dataset.tone, getComputedStyle(e).color]),
    ) as Record<Tone, string>;
    const percent = (time: number) => `${duration ? Math.min(100, Math.max(0, (time / duration) * 100)) : 0}%`;
    const move = () => {
      const now = currentTime();
      if (head.current) head.current.style.insetInlineStart = percent(now);
      if (!near) return;
      drawCloseup(near, scene, tone, now);
      if (!view.current) return;
      const half = (near.clientWidth / 200) * zoom.get().seconds;
      view.current.style.left = percent(now - half);
      view.current.style.right = `calc(100% - ${percent(now + half)})`;
    };
    const draw = () => {
      fitZoom(duration, root.clientWidth);
      drawOverview(all, scene, tone);
      move();
    };
    const size = new ResizeObserver(draw);
    size.observe(root);
    draw();
    const stops = [onTick(move), zoom.subscribe(move)];
    return () => {
      size.disconnect();
      for (const stop of stops) stop();
    };
  }, [spokenWords, words, cues, quranFont, level, duration, heard, starts, bars, chosen, mode, isNear, fonts]);

  const edges = useMemo(() => cues.flatMap(({ start, end }) => [start, end]), [cues]);
  const dragged = useBarDrag({ closeup, bars, top: CLOSEUP, edges, length: duration, onArrange });
  const gestures = useGestures(box, isNear, duration, dragged, (time, isOnBlocks) => {
    const cue = isOnBlocks ? cues[cueAt(cues, time)] : undefined;
    seek(Math.min(duration, cue ? cue.start : time));
  });

  const toPointer = (e: PointerEvent<HTMLElement>) => {
    const { left, width } = e.currentTarget.getBoundingClientRect();
    seek(Math.min(1, Math.max(0, (e.clientX - left) / width)) * duration);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const now = currentTime();
    const to = { ArrowLeft: now - 5, ArrowRight: now + 5, PageDown: now - 60, PageUp: now + 60, Home: 0, End: duration }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    e.stopPropagation();
    seek(Math.min(duration, to));
  };

  return (
    <div ref={box} className="flex flex-col gap-2">
      <div
        role="slider"
        data-position
        tabIndex={0}
        aria-label={m.timelinePosition}
        aria-valuemin={0}
        aria-valuemax={Math.floor(duration)}
        aria-valuenow={shown}
        aria-valuetext={m.timelineValueText(clock(shown), clock(duration))}
        className="relative cursor-pointer touch-none rounded outline-kumo-focus focus-visible:outline-2 focus-visible:outline-offset-2"
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.currentTarget.setPointerCapture(e.pointerId);
          toPointer(e);
        }}
        onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && toPointer(e)}
        onKeyDown={onKeyDown}
      >
        {/* What the strip below shows. */}
        {isNear && <span ref={view} aria-hidden className="pointer-events-none absolute inset-y-0 min-w-1 rounded bg-kumo-contrast/8 ring ring-kumo-line" />}
        <canvas ref={overview} className="relative block w-full" style={{ height: OVERVIEW }} />
        <span ref={head} aria-hidden className="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 rounded bg-kumo-contrast" />
      </div>

      {isNear && (
        <>
          {/* The same as the strip above, closer; its subtitles are listed with buttons in the text panel. */}
          <canvas ref={closeup} aria-hidden className="block w-full cursor-grab touch-pan-y active:cursor-grabbing" style={{ height: CLOSEUP + rowCount(bars) * ROW }} {...gestures} />
          <div className="flex h-6 items-center justify-between gap-3">
            {recited ? (
              <span />
            ) : (
              <ul className="flex min-w-0 gap-4 overflow-hidden text-xs text-kumo-subtle">
                {LANGS.map((lang) => (
                  <li key={lang} className="flex items-center gap-1.5">
                    <span className="size-2 rounded-xs" style={{ background: `var(--color-lang-${lang})` }} />
                    {m.langs[lang]}
                  </li>
                ))}
              </ul>
            )}
            <Zoom />
          </div>
        </>
      )}
      <span hidden>
        {Object.entries(TONES).map(([tone, color]) => (
          <span key={tone} data-tone={tone} style={{ color }} />
        ))}
      </span>
    </div>
  );
}

function Zoom() {
  const level = useStore(zoom, zoomLevel);
  const m = useT();
  return (
    <div role="group" aria-label={m.zoomLabel} className="flex shrink-0 items-center gap-1">
      <IconButton size="sm" label={m.zoomOut} icon={ZoomOutIcon} disabled={level <= 0} onClick={() => zoomBy(1 / ZOOM_STEP)} />
      <input
        type="range"
        aria-label={m.zoomLabel}
        aria-valuetext={`${Math.round(level * 100)}%`}
        className="slim-range w-24 cursor-pointer @max-md:hidden"
        min={0}
        max={1}
        step={0.01}
        value={level}
        onChange={(e) => setZoomLevel(e.target.valueAsNumber)}
      />
      <IconButton size="sm" label={m.zoomIn} icon={ZoomInIcon} disabled={level >= 1} onClick={() => zoomBy(ZOOM_STEP)} />
    </div>
  );
}

/**
 * Dragging the close-up moves it below the playhead, unless it's a bar that is dragged; two fingers zoom. On a trackpad, two
 * fingers do both anywhere on the timeline, as does a wheel with Shift or Ctrl.
 */
function useGestures(
  timeline: RefObject<HTMLElement | null>,
  isNear: boolean,
  duration: number,
  bars: ReturnType<typeof useBarDrag>,
  onClick: (time: number, isOnBlocks: boolean) => void,
) {
  const fingers = useRef(new Map<number, number>());
  const drag = useRef<{ x: number; time: number; moved: boolean } | null>(null);
  const pinch = useRef<{ gap: number; seconds: number } | null>(null);
  const perPixel = () => zoom.get().seconds / 100;
  const gap = () => {
    const [a, b] = fingers.current.values();
    return Math.max(20, Math.abs(a - b));
  };

  useEffect(() => {
    const root = timeline.current;
    if (!root || !isNear) return;
    /** How far apart the fingers are on a trackpad, in Safari and next to where they started. 0: there are none. */
    let spread = 0;
    const onWheel = (e: WheelEvent) => {
      const unit = e.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : 1;
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        // Safari tells of a pinch in both ways.
        if (!spread) zoomByWheel(e.deltaY * unit);
        return;
      }
      const along = e.shiftKey && !e.deltaX ? e.deltaY : e.deltaX;
      if (!along || (!e.shiftKey && Math.abs(along) <= Math.abs(e.deltaY))) return;
      // Otherwise the browser would go back a page.
      e.preventDefault();
      seek(Math.min(duration, currentTime() + along * unit * perPixel()));
    };
    const onGesture = (e: Event) => {
      // Otherwise it would zoom the page, or show all tabs.
      e.preventDefault();
      const next = e.type === "gestureend" ? 0 : (e as Event & { scale: number }).scale;
      // On a touch screen, the fingers themselves are followed.
      if (spread && next && fingers.current.size === 0) zoomByPinch(next / spread);
      spread = next;
    };
    const GESTURES = ["gesturestart", "gesturechange", "gestureend"];
    root.addEventListener("wheel", onWheel, { passive: false });
    for (const type of GESTURES) root.addEventListener(type, onGesture, { passive: false });
    return () => {
      root.removeEventListener("wheel", onWheel);
      for (const type of GESTURES) root.removeEventListener(type, onGesture);
    };
  }, [timeline, isNear, duration]);

  const release = (e: PointerEvent) => {
    fingers.current.delete(e.pointerId);
    pinch.current = null;
    drag.current = null;
  };
  return {
    onPointerDown: (e: PointerEvent<HTMLCanvasElement>) => {
      // With Ctrl, a Mac opens a menu, and nobody tells when the button is released.
      if (e.button !== 0 || e.ctrlKey) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      if (fingers.current.size === 0 && bars.take(e)) return;
      fingers.current.set(e.pointerId, e.clientX);
      const isPinch = fingers.current.size === 2;
      pinch.current = isPinch ? { gap: gap(), seconds: zoom.get().seconds } : null;
      drag.current = isPinch ? null : { x: e.clientX, time: currentTime(), moved: false };
    },
    onPointerMove: (e: PointerEvent<HTMLCanvasElement>) => {
      if (bars.drag(e) || !fingers.current.has(e.pointerId)) return;
      fingers.current.set(e.pointerId, e.clientX);
      if (pinch.current) return setZoom((pinch.current.seconds * pinch.current.gap) / gap());
      const from = drag.current;
      if (!from || (!from.moved && Math.abs(e.clientX - from.x) < 4)) return;
      from.moved = true;
      seek(Math.min(duration, from.time - (e.clientX - from.x) * perPixel()));
    },
    onPointerUp: (e: PointerEvent<HTMLCanvasElement>) => {
      if (bars.drop()) return;
      const from = drag.current;
      release(e);
      if (!from || from.moved) return;
      const { left, top, width } = e.currentTarget.getBoundingClientRect();
      const y = e.clientY - top;
      onClick(from.time + (e.clientX - left - width / 2) * perPixel(), y > CLOSEUP - BLOCKS && y < CLOSEUP);
    },
    onPointerCancel: (e: PointerEvent<HTMLCanvasElement>) => {
      bars.drop();
      release(e);
    },
  };
}
