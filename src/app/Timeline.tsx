import { type KeyboardEvent, type PointerEvent, useEffect, useRef } from "react";
import { clock } from "../export/plain.ts";
import { type Cue, cueAt, cueLines } from "../pipeline/cues.ts";
import { PEAKS_PER_SECOND } from "../pipeline/recitation.ts";
import { lineText, readsRightToLeft } from "../pipeline/text.ts";
import { LANGS, type Word } from "../pipeline/types.ts";
import { useOriginalWords, useSubtitles } from "../state/cues.ts";
import { currentTime, onTick, seek, useTime } from "../state/playback.ts";
import { useSession } from "../state/session.ts";
import { QURAN_FONT, writtenIn } from "../style/fonts.ts";
import { useT } from "./i18n.ts";
import { useMode } from "./theme.ts";

// Two strips: the whole recording, coloured by language, and the few seconds around the playhead with the subtitles as
// blocks, which show at once what a change to their length does.

/** Seconds of the close-up for every 100 pixels of width. */
const ZOOM = 3.2;
const OVERVIEW = 40;
const CLOSEUP = 72;

/** Colors of the page that are drawn with. A canvas cannot read them, so hidden elements wear them. */
const TONES = {
  id: "var(--color-lang-id)",
  ar: "var(--color-lang-ar)",
  en: "var(--color-lang-en)",
  quiet: "var(--color-kumo-line)",
  text: "var(--text-color-kumo-default)",
  block: "var(--color-kumo-fill)",
  on: "var(--color-kumo-brand)",
};
type Tone = keyof typeof TONES;

interface Scene {
  /** Spoken audio words (always original transcript, for language-colored waveform). */
  spokenWords: Word[];
  /** Active track words (original or translated, for subtitle cue blocks). */
  words: Word[];
  cues: Cue[];
  /** Twenty a second. */
  level: Float32Array;
  duration: number;
  heard: number;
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
  const first = Math.max(0, Math.floor(from));
  const last = Math.min(level.length, Math.max(first + 1, Math.ceil(to)));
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

function drawOverview(canvas: HTMLCanvasElement, { spokenWords: words, level, duration, heard }: Scene, tone: Record<Tone, string>) {
  const { g, width } = prepare(canvas, OVERVIEW);
  if (!duration) return;
  const bar = 3;
  const count = Math.floor(width / bar);
  let w = 0;
  for (let i = 0; i < count; i++) {
    const [from, to] = [(i / count) * duration, ((i + 1) / count) * duration];
    // A phrase of a few seconds is thinner than a bar in an hour: Arabic and English show from a fifth of it on.
    const spoken = { id: 0, ar: 0, en: 0 };
    while (w > 0 && words[w - 1].end > from) w--;
    while (w < words.length && words[w].start < to) {
      if (words[w].end > from) spoken[words[w].lang] += Math.min(to, words[w].end) - Math.max(from, words[w].start);
      w++;
    }
    const all = spoken.id + spoken.ar + spoken.en;
    const lang = !all ? "quiet" : spoken.ar >= spoken.en && spoken.ar > all / 5 ? "ar" : spoken.en > all / 5 ? "en" : "id";
    g.globalAlpha = from < heard ? 1 : 0.5;
    g.fillStyle = tone[lang];
    const h = Math.max(2, mean(level, from * PEAKS_PER_SECOND, to * PEAKS_PER_SECOND) * (OVERVIEW - 6));
    g.beginPath();
    g.roundRect(i * bar, (OVERVIEW - h) / 2, bar - 1, h, 1);
    g.fill();
  }
  g.globalAlpha = 1;
}

function drawCloseup(canvas: HTMLCanvasElement, { spokenWords, words, cues, level, duration }: Scene, tone: Record<Tone, string>, now: number) {
  const { g, width } = prepare(canvas, CLOSEUP);
  const seconds = (width / 100) * ZOOM;
  const from = now - seconds / 2;
  const x = (time: number) => ((time - from) / seconds) * width;

  const wave = 30;
  const step = 1 / PEAKS_PER_SECOND;
  let w = wordAfter(spokenWords, from);
  for (let t = Math.max(0, Math.floor(from / step) * step); t < Math.min(duration, from + seconds); t += step) {
    while (w < spokenWords.length && spokenWords[w].end < t) w++;
    const word = spokenWords[w];
    g.fillStyle = word && word.start <= t + step ? tone[word.lang] : tone.quiet;
    const h = Math.max(1.5, (level[Math.round(t * PEAKS_PER_SECOND)] ?? 0) * wave);
    g.fillRect(x(t), (wave - h) / 2, Math.max(1, (step / seconds) * width - 1), h);
  }

  const [top, height] = [wave + 6, CLOSEUP - wave - 6];
  const font = `12px ${getComputedStyle(canvas).fontFamily}`;
  g.textBaseline = "middle";
  for (let i = Math.max(0, cueAt(cues, from, true)); i < cues.length && cues[i].start < from + seconds; i++) {
    const cue = cues[i];
    const [a, b] = [x(cue.start), x(cue.end)];
    const on = now >= cue.start && now < cue.end;
    g.fillStyle = tone.block;
    g.beginPath();
    g.roundRect(a + 0.5, top, Math.max(2, b - a - 1), height, 5);
    g.fill();
    if (on) {
      g.strokeStyle = tone.on;
      g.lineWidth = 1.5;
      g.stroke();
    }
    g.save();
    g.beginPath();
    g.rect(a + 7, top, b - a - 13, height);
    g.clip();
    g.fillStyle = tone.text;
    const [line] = cueLines(words, { ...cue, line2: undefined });
    const rtl = readsRightToLeft(line);
    [g.direction, g.textAlign] = rtl ? ["rtl", "right"] : ["ltr", "left"];
    g.font = cue.verse ? `15px "${QURAN_FONT.css}", serif` : font;
    g.fillText(cue.verse ? writtenIn(QURAN_FONT, lineText(line)) : lineText(line), rtl ? b - 8 : a + 8, top + height / 2 + 0.5);
    g.restore();
  }

  g.fillStyle = tone.text;
  g.fillRect(Math.round(width / 2) - 0.75, 0, 1.5, CLOSEUP);
}

export function Timeline({ compact = false }: { compact?: boolean }) {
  const spokenWords = useOriginalWords();
  const { words, cues } = useSubtitles();
  const peaks = useSession((s) => s.project?.peaks);
  const duration = useSession((s) => s.project?.duration ?? 0);
  const heard = useSession((s) => s.project?.heard ?? 0);
  const recited = useSession((s) => s.project?.murottal !== undefined);
  const mode = useMode();
  const box = useRef<HTMLDivElement>(null);
  const overview = useRef<HTMLCanvasElement>(null);
  const closeup = useRef<HTMLCanvasElement>(null);
  const head = useRef<HTMLSpanElement>(null);
  const drag = useRef<{ x: number; time: number; moved: boolean } | null>(null);
  const shown = useTime(Math.floor);
  const m = useT();

  useEffect(() => {
    const [root, all, near] = [box.current, overview.current, closeup.current];
    if (!root || !all) return;
    const scene: Scene = { spokenWords, words, cues, level: levels(peaks ?? new Uint8Array(0)), duration, heard };
    const tone = Object.fromEntries(
      [...root.querySelectorAll<HTMLElement>("[data-tone]")].map((e) => [e.dataset.tone, getComputedStyle(e).color]),
    ) as Record<Tone, string>;
    const move = () => {
      if (near) drawCloseup(near, scene, tone, currentTime());
      if (head.current) head.current.style.insetInlineStart = `${duration ? (currentTime() / duration) * 100 : 0}%`;
    };
    const draw = () => {
      drawOverview(all, scene, tone);
      move();
    };
    const size = new ResizeObserver(draw);
    size.observe(root);
    draw();
    const stop = onTick(move);
    return () => {
      size.disconnect();
      stop();
    };
  }, [spokenWords, words, cues, peaks, duration, heard, mode]);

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
  const secondsPerPixel = ZOOM / 100;

  return (
    <div ref={box} className="flex flex-col gap-2">
      <div
        role="slider"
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
        <canvas ref={overview} className="block w-full" style={{ height: OVERVIEW }} />
        <span ref={head} aria-hidden className="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 rounded bg-kumo-contrast" />
      </div>

      {!compact && (
        <>
          {/* The same as the strip above, closer; its subtitles are listed with buttons in the text panel. */}
          <canvas
            ref={closeup}
            aria-hidden
            className="block w-full cursor-grab touch-pan-y active:cursor-grabbing"
            style={{ height: CLOSEUP }}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              e.currentTarget.setPointerCapture(e.pointerId);
              drag.current = { x: e.clientX, time: currentTime(), moved: false };
            }}
            onPointerMove={(e) => {
              const from = drag.current;
              if (!from || (!from.moved && Math.abs(e.clientX - from.x) < 4)) return;
              from.moved = true;
              seek(Math.min(duration, from.time - (e.clientX - from.x) * secondsPerPixel));
            }}
            onPointerUp={(e) => {
              const from = drag.current;
              drag.current = null;
              if (!from || from.moved) return;
              const { left, width } = e.currentTarget.getBoundingClientRect();
              const time = from.time + (e.clientX - left - width / 2) * secondsPerPixel;
              const cue = cues[cueAt(cues, time)];
              seek(Math.min(duration, cue ? cue.start : time));
            }}
            onPointerCancel={() => {
              drag.current = null;
            }}
          />

          {!recited && (
            <ul className="flex gap-4 text-xs text-kumo-subtle">
              {LANGS.map((lang) => (
                <li key={lang} className="flex items-center gap-1.5">
                  <span className="size-2 rounded-xs" style={{ background: `var(--color-lang-${lang})` }} />
                  {m.langs[lang]}
                </li>
              ))}
            </ul>
          )}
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
