import { type KeyboardEvent, type PointerEvent, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { cueAt, cueLines, spokenAt } from "../pipeline/cues.ts";
import { useSubtitles } from "../state/cues.ts";
import { currentTime, onTick, usePlayback, useTime } from "../state/playback.ts";
import { setPlace } from "../state/session.ts";
import { type Part, partsOf, placeOf, presenceAt, type SubtitleStyle } from "../style/style.ts";
import { useT } from "./i18n.ts";
import { Guides } from "./Layers.tsx";
import { settle, useFonts } from "./layout.tsx";
import { type Shown, Subtitle } from "./Subtitle.tsx";

/** Shown until there is a transcript, so that the look can be set up in the meantime. */
const SAMPLE: Shown[][] = [
  [
    ..."مَنْ خَرَجَ فِي طَلَبِ الْعِلْمِ".split(" "),
    ..."siapa yang keluar menuntut ilmu".split(" "),
  ].map((text) => ({ text })),
];

const SNAP = 1.6;
const clamp = (n: number) => Math.min(100, Math.max(0, n));
/** The picture. */
const frameOf = (part: HTMLElement) => part.offsetParent as HTMLElement;
const subtitlesIn = (box: HTMLElement | null) => [...(box?.querySelectorAll<HTMLElement>(".subtitle") ?? [])];
const isBelow = (line: HTMLElement) => line.classList.contains("below");

/** How long a number stays the same before it's shown what it does (ms). */
const REST = 300;

/** The subtitle of the moment on the picture, which is this wide next to its height. */
export function Overlay({ style, ratio }: { style: SubtitleStyle; ratio: number }) {
  const { words, cues } = useSubtitles();
  const playing = usePlayback((s) => s.playing);
  // While paused, the nearest subtitle stays so there is something to look at.
  const at = useTime((time) => cueAt(cues, time, !playing));
  const cue = cues[at] ?? (playing ? undefined : cues[0]);
  const spoken = useTime((time) => (cue && style.highlight !== "none" ? spokenAt(words, cue, time) : -1));
  const parts = useMemo(() => partsOf<Shown>(cue ? cueLines(words, cue, style.referencePlace !== null) : SAMPLE, style), [words, cue, style]);

  // Text that wraps leaves its box too wide; fonts that arrive later change where it wraps.
  const box = useRef<HTMLDivElement>(null);
  const fonts = useFonts();
  useLayoutEffect(() => {
    if (box.current) settle([...box.current.querySelectorAll<HTMLElement>(":scope > button")], style);
  }, [parts, style, fonts, ratio]);

  // It comes and goes as in a saved video. While paused, it's there to be looked at.
  useLayoutEffect(() => {
    const subtitles = subtitlesIn(box.current);
    const show = () => {
      const time = currentTime();
      const own = cue && playing ? presenceAt(cue, time, style) : 1;
      // What stands below a verse can stay while that changes.
      const below = cue?.stays && playing ? presenceAt(cue.stays, time, style) : own;
      for (const subtitle of subtitles) {
        const lines = [...subtitle.children] as HTMLElement[];
        const all = lines.some(isBelow) ? below : own;
        subtitle.style.opacity = String(all);
        for (const line of lines) line.style.opacity = isBelow(line) || own >= all ? "" : String(own / all);
      }
    };
    show();
    return onTick(show);
  }, [parts, cue, playing, style]);
  // So nothing would be seen of a change to that: it's shown once.
  const { fadeIn, fadeOut } = style;
  const known = useRef(style);
  useEffect(() => {
    const isNew = known.current.fadeIn !== fadeIn || known.current.fadeOut !== fadeOut;
    known.current = style;
    const seconds = fadeIn + fadeOut;
    if (!isNew || playing || seconds === 0) return;
    let shown: Animation[] = [];
    const timer = setTimeout(() => {
      shown = subtitlesIn(box.current).map((subtitle) => subtitle.animate({ opacity: [1, 0, 1], offset: [0, fadeOut / seconds, 1] }, seconds * 1000));
    }, REST);
    return () => {
      clearTimeout(timer);
      for (const animation of shown) animation.cancel();
    };
  }, [fadeIn, fadeOut, playing]);

  if (words.length > 0 && !cue) return null;
  return (
    <div ref={box} className="contents">
      {parts.map((part) => (
        <Movable key={part.kind} {...part} spoken={spoken < 0 ? undefined : spoken} />
      ))}
    </div>
  );
}

let drags = 0;

/** What a subtitle shows in one place. It can be dragged, or moved with the arrow keys. */
function Movable({ kind, lines, style, spoken }: Part<Shown> & { spoken?: number }) {
  const m = useT();
  const box = useRef<HTMLButtonElement>(null);
  const grab = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  const [guides, setGuides] = useState<{ x: boolean; y: boolean } | null>(null);
  const name = kind === "verse" ? "verse" : kind === "reference" ? "reference" : style.versePlace && lines[0][0].below ? "below" : "all";
  const place = (left: number, top: number) => {
    const own = box.current;
    if (!own) return;
    const frame = frameOf(own);
    const [freeX, freeY] = [frame.clientWidth - own.offsetWidth, frame.clientHeight - own.offsetHeight];
    let x = freeX > 1 ? clamp((left / freeX) * 100) : 50;
    let y = freeY > 1 ? clamp((top / freeY) * 100) : 50;
    const middle = { x: Math.abs(x - 50) < SNAP * 1.5, y: Math.abs(y - 50) < SNAP };
    if (middle.x) x = 50;
    if (middle.y) y = 50;
    setGuides(middle);
    setPlace(kind, { x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 }, `drag ${drags}`, Infinity);
  };

  const onPointerDown = (e: PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 || !e.isPrimary) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drags++;
    const own = e.currentTarget.getBoundingClientRect();
    const frame = frameOf(e.currentTarget).getBoundingClientRect();
    grab.current = { x: e.clientX, y: e.clientY, left: own.left - frame.left, top: own.top - frame.top };
  };
  const onPointerMove = (e: PointerEvent) => {
    const from = grab.current;
    if (!from || Math.abs(e.clientX - from.x) + Math.abs(e.clientY - from.y) < 3) return;
    place(from.left + e.clientX - from.x, from.top + e.clientY - from.y);
  };
  const drop = () => {
    grab.current = null;
    setGuides(null);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    const step = e.shiftKey ? 5 : 1;
    const by = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (!by) return;
    e.preventDefault();
    e.stopPropagation();
    setPlace(kind, { x: clamp(style.x + by[0]), y: clamp(style.y + by[1]) });
  };

  return (
    <>
      {guides && <Guides {...guides} />}
      <button
        ref={box}
        type="button"
        aria-label={m.overlayPositionLabel(m.overlayParts[name], Math.round(style.x), Math.round(style.y))}
        className="cursor-grab touch-none select-none rounded-sm outline-1 outline-offset-4 outline-transparent transition-[outline-color] hover:outline-white/60 focus-visible:outline-2 focus-visible:outline-kumo-focus active:cursor-grabbing"
        style={placeOf(style)}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={drop}
        onPointerCancel={drop}
        onLostPointerCapture={drop}
        onKeyDown={onKeyDown}
      >
        <Subtitle lines={lines} style={style} spoken={spoken} />
      </button>
    </>
  );
}
