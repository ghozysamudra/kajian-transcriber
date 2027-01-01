import { type KeyboardEvent, type PointerEvent, useEffect, useMemo, useRef, useState } from "react";
import { clock, exact } from "../export/plain.ts";
import { startsOf } from "../pipeline/clips.ts";
import { cueAt } from "../pipeline/cues.ts";
import { unfolded } from "../pipeline/repeats.ts";
import { LANGS } from "../pipeline/types.ts";
import { useOriginalWords, useQuranFont, useSubtitles } from "../state/cues.ts";
import { heardOf, lengthOf, peaksOf } from "../state/cut.ts";
import { currentTime, onTick, seek, useTime } from "../state/playback.ts";
import { useSession } from "../state/session.ts";
import { useStore } from "../state/store.ts";
import { choose } from "./arranged.ts";
import { useChosenLayer } from "./arranging.ts";
import { barIn, sliding, useRows } from "./bars.ts";
import { useT } from "./i18n.ts";
import { ZoomInIcon, ZoomOutIcon } from "./icons.tsx";
import { useFonts } from "./layout.tsx";
import { IconButton } from "./parts.tsx";
import { Rows } from "./Rows.tsx";
import { useSlides } from "./slide.ts";
import { BLOCKS, drawOverview, drawSound, drawTimes, levels, OVERVIEW, RULER, type Sound, SOUND, TONES, tonesIn } from "./strips.ts";
import { useMode } from "./theme.ts";
import { fitZoom, setZoomLevel, zoom, ZOOM_STEP, zoomBy, zoomLevel } from "./zoom.ts";

// Two strips: the whole recording, and below it what is around the playhead, as close as one likes. That has the subtitles,
// the recording itself, and every layer on its track.

interface TimelineProps {
  closeup?: boolean;
  /** Whether the layers are arranged, so that one of them can be chosen. */
  arranging: boolean;
  onArrange: () => void;
}

export function Timeline({ closeup: isNear = true, arranging, onArrange }: TimelineProps) {
  const original = useOriginalWords();
  const spoken = useMemo(() => unfolded(original), [original]);
  const { words, cues } = useSubtitles();
  const quranFont = useQuranFont();
  const peaks = useSession((s) => s.project && peaksOf(s.project));
  const duration = useSession((s) => (s.project ? lengthOf(s.project) : 0));
  const heard = useSession((s) => (s.project ? heardOf(s.project) : 0));
  const clips = useSession((s) => s.project?.clips);
  const starts = useMemo(() => (clips ? startsOf(clips) : [0]), [clips]);
  const level = useMemo(() => levels(peaks ?? new Uint8Array(0)), [peaks]);
  const sound = useMemo((): Sound => ({ words: spoken, level, duration, heard, starts }), [spoken, level, duration, heard, starts]);
  const chosen = useChosenLayer(arranging)?.id;
  /** The recording was pressed last: the part at the playhead shows that it can be dragged by its ends. */
  const [isPressed, setPressed] = useState(false);
  const isTaken = isPressed && !chosen;
  const mode = useMode();
  const box = useRef<HTMLDivElement>(null);
  const overview = useRef<HTMLCanvasElement>(null);
  const closeup = useRef<HTMLDivElement>(null);
  const times = useRef<HTMLCanvasElement>(null);
  const recording = useRef<HTMLCanvasElement>(null);
  const head = useRef<HTMLSpanElement>(null);
  const view = useRef<HTMLSpanElement>(null);
  const shown = useTime(Math.floor);
  const fonts = useFonts();
  const m = useT();

  useEffect(() => {
    const [root, all] = [box.current, overview.current];
    if (!root || !all) return;
    const tone = tonesIn(root);
    const percent = (time: number) => `${duration ? Math.min(100, Math.max(0, (time / duration) * 100)) : 0}%`;
    const move = () => {
      const now = currentTime();
      if (head.current) head.current.style.insetInlineStart = percent(now);
      if (!view.current) return;
      const half = (root.clientWidth / 200) * zoom.get().seconds;
      view.current.style.left = percent(now - half);
      view.current.style.right = `calc(100% - ${percent(now + half)})`;
    };
    const draw = () => {
      fitZoom(duration, root.clientWidth);
      drawOverview(all, sound, tone);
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
  }, [sound, duration, mode, isNear]);

  useEffect(() => {
    const [root, above, below] = [box.current, times.current, recording.current];
    if (!root || !above || !below) return;
    const tone = tonesIn(root);
    const draw = () => {
      drawTimes(above, { words, cues, quranFont, duration }, tone, currentTime());
      drawSound(below, sound, tone, currentTime(), isTaken, sliding.get().trim);
    };
    const size = new ResizeObserver(draw);
    size.observe(root);
    draw();
    const stops = [onTick(draw), zoom.subscribe(draw), sliding.subscribe(draw)];
    return () => {
      size.disconnect();
      for (const stop of stops) stop();
    };
  }, [words, cues, quranFont, duration, sound, isTaken, mode, isNear, fonts]);

  const edges = useMemo(() => [...cues.flatMap(({ start, end }) => [start, end]), ...starts], [cues, starts]);
  const onChoose = (id: string) => {
    setPressed(false);
    choose(id);
    onArrange();
    if (closeup.current) barIn(closeup.current, id)?.focus({ preventScroll: true });
  };
  const gestures = useSlides({
    root: box,
    closeup,
    isNear,
    duration,
    starts,
    edges,
    chosen,
    isTaken,
    onChoose,
    onClick: (time, zone) => {
      setPressed(zone === "sound");
      const cue = zone === "cues" ? cues[cueAt(cues, time)] : undefined;
      seek(Math.min(duration, cue ? cue.start : time));
    },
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
          <div ref={closeup} data-closeup className="@container relative flex cursor-grab touch-pan-y flex-col gap-1 active:cursor-grabbing" {...gestures}>
            {/* Its times are those of the strip above, and its subtitles are listed with buttons in the text panel. */}
            <canvas ref={times} aria-hidden className="block w-full shrink-0" style={{ height: RULER + BLOCKS }} />
            <Rows chosen={chosen} onChoose={onChoose}>
              {/* As wide as what is above it, also where a bar to scroll with takes up some of that. */}
              <canvas ref={recording} className="block w-[100cqw]" style={{ height: SOUND }} />
            </Rows>
            <span aria-hidden className="pointer-events-none absolute inset-y-0 left-1/2 z-3 w-[1.5px] -translate-x-1/2 bg-kumo-contrast" />
          </div>
          <div className="flex h-6 items-center justify-between gap-3">
            <Legend />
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

const SECONDS = { style: "unit", unit: "second", unitDisplay: "narrow", minimumFractionDigits: 1, maximumFractionDigits: 1 } as const;

/** What the colors of the sound mean; while something is dragged, when that is seen, or how much is cut away or comes back. */
function Legend() {
  const isRecited = useSession((s) => s.project?.murottal !== undefined);
  const trim = useStore(sliding, (s) => s.trim);
  const held = useStore(sliding, (s) => s.held?.id);
  const { front, behind } = useRows();
  const m = useT();
  const bar = held ? [...front, ...behind].flatMap(({ bars }) => bars).find(({ layer }) => layer.id === held) : undefined;
  const seconds = (time: number, format?: Intl.NumberFormatOptions) => time.toLocaleString(m.langTag, { ...SECONDS, ...format });
  if (trim || bar) {
    return (
      <p className="truncate text-xs tabular-nums text-kumo-strong">
        {trim ? seconds(trim.by * trim.side, { signDisplay: "exceptZero" }) : bar && `${exact(bar.start)} – ${exact(bar.end)} (${seconds(bar.end - bar.start)})`}
      </p>
    );
  }
  if (isRecited) return <span />;
  return (
    <ul className="flex min-w-0 gap-4 overflow-hidden text-xs text-kumo-subtle">
      {LANGS.map((lang) => (
        <li key={lang} className="flex items-center gap-1.5">
          <span className="size-2 rounded-xs" style={{ background: `var(--color-lang-${lang})` }} />
          {m.langs[lang]}
        </li>
      ))}
    </ul>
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
