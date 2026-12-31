import { cn } from "@cloudflare/kumo";
import { type KeyboardEvent, type PointerEvent, useEffect, useLayoutEffect, useReducer, useRef, useState } from "react";
import { cueAt, cueWords } from "../pipeline/cues.ts";
import { useSubtitles } from "../state/cues.ts";
import { usePlayback, useTime } from "../state/playback.ts";
import { setStyle } from "../state/session.ts";
import { placeOf, type SubtitleStyle } from "../style/style.ts";
import { tighten } from "./layout.tsx";
import { Subtitle } from "./Subtitle.tsx";

/** Shown until there is a transcript, so that the look can be set up in the meantime. */
const SAMPLE = [
  [
    ..."مَنْ خَرَجَ فِي طَلَبِ الْعِلْمِ".split(" "),
    ..."siapa yang keluar menuntut ilmu".split(" "),
  ].map((text) => ({ text })),
];

const SNAP = 1.6;
const clamp = (n: number) => Math.min(100, Math.max(0, n));

/** The subtitle of the moment on the picture. It can be dragged, or moved with the arrow keys. */
export function Overlay({ style }: { style: SubtitleStyle }) {
  const { words, cues } = useSubtitles();
  const playing = usePlayback((s) => s.playing);
  // While paused, the nearest subtitle stays so there is something to look at.
  const at = useTime((time) => cueAt(cues, time, !playing));
  const cue = cues[at] ?? (playing ? undefined : cues[0]);
  const spoken = useTime((time) => {
    if (!cue || style.highlight === "none") return -1;
    let i = cue.from;
    while (i + 1 < cue.to && words[i + 1].start <= time) i++;
    return i;
  });

  const box = useRef<HTMLButtonElement>(null);
  const grab = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  const [guides, setGuides] = useState<{ x: boolean; y: boolean } | null>(null);

  // Text that wraps leaves its box too wide; fonts that arrive later change where it wraps.
  const [fonts, fontsChanged] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    document.fonts.addEventListener("loadingdone", fontsChanged);
    return () => document.fonts.removeEventListener("loadingdone", fontsChanged);
  }, []);
  useLayoutEffect(() => {
    if (box.current) tighten(box.current.querySelectorAll<HTMLElement>(".subtitle"));
  }, [words, cue, style, fonts]);

  if (words.length > 0 && !cue) return null;
  const lines = cue ? cueWords(words, cue) : SAMPLE;

  const place = (left: number, top: number) => {
    const [own, frame] = [box.current, box.current?.parentElement];
    if (!own || !frame) return;
    const [freeX, freeY] = [frame.clientWidth - own.offsetWidth, frame.clientHeight - own.offsetHeight];
    let x = freeX > 1 ? clamp((left / freeX) * 100) : 50;
    let y = freeY > 1 ? clamp((top / freeY) * 100) : 50;
    const middle = { x: Math.abs(x - 50) < SNAP * 1.5, y: Math.abs(y - 50) < SNAP };
    if (middle.x) x = 50;
    if (middle.y) y = 50;
    setGuides(middle);
    setStyle({ x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10 });
  };

  const onPointerDown = (e: PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 || !e.isPrimary) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const own = e.currentTarget.getBoundingClientRect();
    const frame = (e.currentTarget.parentElement as HTMLElement).getBoundingClientRect();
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
    const move = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    if (!move) return;
    e.preventDefault();
    e.stopPropagation();
    setStyle({ x: clamp(style.x + move[0]), y: clamp(style.y + move[1]) });
  };

  return (
    <>
      {guides && (
        <span aria-hidden>
          <span className={cn("absolute inset-y-0 left-1/2 w-px bg-kumo-brand", !guides.x && "opacity-0")} />
          <span className={cn("absolute inset-x-0 top-1/2 h-px bg-kumo-brand", !guides.y && "opacity-0")} />
        </span>
      )}
      <button
        ref={box}
        type="button"
        aria-label={`Subtitle position: ${Math.round(style.x)}% from the left, ${Math.round(style.y)}% from the top. Move it with the arrow keys.`}
        className="cursor-grab touch-none select-none rounded-sm outline-1 outline-offset-4 outline-transparent transition-[outline-color] hover:outline-white/60 focus-visible:outline-2 focus-visible:outline-kumo-focus active:cursor-grabbing"
        style={placeOf(style)}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={drop}
        onPointerCancel={drop}
        onKeyDown={onKeyDown}
      >
        <Subtitle lines={lines} style={style} spoken={cue ? words[spoken] : undefined} />
      </button>
    </>
  );
}
