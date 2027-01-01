import { cn } from "@cloudflare/kumo";
import { type CSSProperties, type KeyboardEvent, type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { clock, exact } from "../export/plain.ts";
import { tracksOf } from "../scene/tracks.ts";
import { lengthOf } from "../state/cut.ts";
import { files } from "../state/files.ts";
import { nudgeLayer, shiftLayer } from "../state/layers.ts";
import { currentTime, onTick, playback, seek, togglePlay } from "../state/playback.ts";
import { layersOf, RECORDING, shownIn } from "../state/scene.ts";
import { session, useSession } from "../state/session.ts";
import { useStore } from "../state/store.ts";
import { BACKDROP, choose, write } from "./arranged.ts";
import { nameOf, removeChosen } from "./arranging.ts";
import { type Bar, barIn, type BarRow, perPixel, sliding, useRows } from "./bars.ts";
import { t, useT } from "./i18n.ts";
import { ImageMissingIcon, KIND_ICONS } from "./icons.tsx";
import { GRIP } from "./slide.ts";
import { zoom } from "./zoom.ts";

interface RowsProps {
  /** The layer that is chosen. */
  chosen?: string;
  onChoose: (id: string) => void;
  /** The sound of the recording, which is always in view. */
  children: ReactNode;
}

/** The tracks of the timeline, with the recording between those in front of it and those behind it. */
export function Rows({ chosen, onChoose, children }: RowsProps) {
  const box = useRef<HTMLDivElement>(null);
  const rows = useRows();
  const { front, behind } = rows;
  const held = useStore(sliding, (s) => s.held);
  const picture = useSession((s) => Boolean(s.project?.picture));
  const [said, setSaid] = useState("");
  const m = useT();

  // While it plays, bars move with every frame: that is done without rendering anything.
  useLayoutEffect(() => {
    const root = box.current;
    if (!root) return;
    const bars = new Map([...rows.front, ...rows.behind].flatMap(({ bars }) => bars).map((bar) => [bar.layer.id, bar]));
    const placed = [...root.querySelectorAll<HTMLElement>("[data-bar]")].map((element) => ({ element, bar: bars.get(element.dataset.bar ?? ""), was: "" }));
    const place = () => {
      // Aligned to the full timeline width, also where a vertical scrollbar narrows the scrolling box.
      const full = root.parentElement?.offsetWidth ?? 0;
      const visible = root.clientWidth;
      const [now, scale] = [currentTime(), perPixel()];
      for (const one of placed) {
        if (!one.bar) continue;
        // Two that follow each other have a little space between them.
        const [a, b] = [one.bar.start, one.bar.end].map((time, i) => full / 2 + (time - now) / scale + (i ? -0.75 : 0.75));
        const isAway = b < 1 || a > visible - 1;
        const [left, right] = isAway ? [0, 0] : [Math.max(0, a), Math.min(visible, b)];
        const cut = isAway ? "away" : [a < 0 ? "start" : "", b > visible ? "end" : ""].join(" ").trim();
        const next = `${left.toFixed(2)} ${right.toFixed(2)} ${cut}`;
        if (next === one.was) continue;
        one.was = next;
        one.element.style.transform = `translateX(${left}px)`;
        one.element.style.width = `${Math.max(3, right - left)}px`;
        one.element.dataset.cut = cut;
        one.element.toggleAttribute("data-narrow", right - left < 3 * GRIP.mouse);
      }
    };
    const size = new ResizeObserver(place);
    size.observe(root);
    place();
    const stops = [onTick(place), zoom.subscribe(place)];
    return () => {
      size.disconnect();
      for (const stop of stops) stop();
    };
  }, [rows]);

  // What is chosen somewhere else can be in a row that is scrolled out of view; if focus was on another bar, it follows.
  useLayoutEffect(() => {
    const bar = chosen && box.current ? barIn(box.current, chosen) : null;
    if (!bar) return;
    bar.scrollIntoView({ block: "nearest", inline: "nearest" });
    if (box.current?.contains(document.activeElement) && document.activeElement !== bar) bar.focus({ preventScroll: true });
  }, [chosen]);

  /** Moves a layer to another time (s), or to another track, and says where it is then. */
  const move = (id: string, by: number, direction: -1 | 0 | 1) => {
    onChoose(id);
    // In another row it's another element, which doesn't have the focus.
    flushSync(() => (direction ? shiftLayer(id, direction) : nudgeLayer(id, by)));
    if (box.current) barIn(box.current, id)?.focus();
    const { project } = session.get();
    const tracks = project ? tracksOf(layersOf(project)) : [];
    const at = tracks.findIndex(({ layers }) => layers.some((layer) => layer.id === id));
    const layer = tracks.at(at)?.layers.find((layer) => layer.id === id);
    if (!project || !layer) return;
    const { start, end } = shownIn(project, layer);
    setSaid(direction ? t().layerMoved(nameOf(layer), tracks.length - at, tracks.length) : `${exact(start)} – ${exact(Math.min(lengthOf(project), end))}`);
  };

  const row = ({ track, bars }: BarRow, isBehind: boolean) => (
    <li key={track} data-track={track} className={cn("relative h-(--track)", landingAt(track), isBehind ? "*:scroll-mt-9" : "*:scroll-mb-9")}>
      {bars.map((bar) => (
        <BarButton key={bar.layer.id} bar={bar} isChosen={bar.layer.id === chosen} isHeld={bar.layer.id === held?.id} onChoose={onChoose} onMove={move} />
      ))}
    </li>
  );
  /** Shows where something would go that is dragged: on a track, or between two. */
  const landingAt = (track: string | null) => {
    if (!held) return;
    if ("track" in held.landing) return track !== null && held.landing.track === track && "rounded-md bg-kumo-brand/10";
    return held.landing.above === track && LINE;
  };

  return (
    <div data-rows className="rows scroll-area" style={{ "--rows": front.length + behind.length } as CSSProperties}>
      <div ref={box} className="overflow-x-clip">
        <ul aria-label={m.timelineRows}>
          {front.map((one) => row(one, false))}
          <li aria-hidden data-track={picture ? RECORDING : ""} data-recording className={cn("sticky inset-y-0 z-1 bg-kumo-canvas", landingAt(picture ? RECORDING : null))}>
            {children}
          </li>
          {behind.map((one) => row(one, true))}
        </ul>
        {/* Behind all of them is below the last one. */}
        {picture && <div className={cn("relative h-px", landingAt(null))} />}
      </div>
      <span role="status" className="sr-only">
        {said}
      </span>
    </div>
  );
}

/** The line where a new track would be. */
const LINE = "before:absolute before:inset-x-0 before:-top-px before:z-3 before:h-0.5 before:rounded before:bg-kumo-brand";

interface BarButtonProps {
  bar: Bar;
  isChosen: boolean;
  /** It's being dragged, and so in front of all others. */
  isHeld: boolean;
  onChoose: (id: string) => void;
  onMove: (id: string, by: number, direction: -1 | 0 | 1) => void;
}

/** A layer on its track. What a pointer does with it is in slide.ts. */
function BarButton({ bar: { layer, start, end }, isChosen, isHeld, onChoose, onMove }: BarButtonProps) {
  const isMissing = useStore(files, (s) => s.loaded[layer.file ?? ""] === null);
  const m = useT();
  const Icon = isMissing ? ImageMissingIcon : KIND_ICONS[layer.kind];
  const name = nameOf(layer);

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const step = e.shiftKey ? 1 : 0.1;
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") onMove(layer.id, e.key === "ArrowLeft" ? -step : step, 0);
    else if (e.key === "ArrowUp" || e.key === "ArrowDown") onMove(layer.id, 0, e.key === "ArrowUp" ? 1 : -1);
    else if ((e.key === "Delete" || e.key === "Backspace") && !e.repeat) {
      onChoose(layer.id);
      removeChosen();
    } else if (e.key === "Enter" && isChosen && layer.text) write(layer.id);
    else if (e.key === " " && isChosen) togglePlay();
    else if (e.key === "Escape" && isChosen) choose(BACKDROP);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  /** What is reached with the keys has to be seen. */
  const onFocus = ({ currentTarget }: { currentTarget: HTMLElement }) => {
    if (currentTarget.dataset.cut === "away" && !playback.get().playing && currentTarget.matches(":focus-visible")) seek(start);
  };
  return (
    <button
      type="button"
      data-bar={layer.id}
      aria-pressed={isChosen}
      aria-label={`${m.barLabel(name, clock(start), clock(end))}${layer.hidden ? ` ${m.layerHidden}.` : ""}`}
      className={cn(
        "group absolute inset-y-0.5 start-0 flex cursor-grab items-center rounded-[5px] text-start text-xs outline-kumo-focus focus-visible:z-2 focus-visible:outline-2",
        // Where it goes on out of view, it has no end.
        "data-[cut~=start]:rounded-s-none data-[cut~=end]:rounded-e-none data-[cut=away]:pointer-events-none data-[cut=away]:opacity-0",
        isChosen ? "touch-none bg-kumo-brand/35 ring-[1.5px] ring-kumo-brand" : "bg-kumo-brand/18 hover:bg-kumo-brand/25",
        isHeld && "z-3",
        layer.hidden && "opacity-50",
      )}
      onClick={(e) => e.detail === 0 && onChoose(layer.id)}
      onKeyDown={onKeyDown}
      onFocus={onFocus}
    >
      <span className="flex min-w-0 items-center gap-1.5 overflow-hidden px-2 whitespace-nowrap">
        <Icon size={12} className="opacity-60" />
        <span className="truncate">{name}</span>
      </span>
      {isChosen && (
        <>
          <span data-side={-1} className={cn(HANDLE, "start-0 before:-start-8 before:-end-1 group-data-[cut~=start]:hidden")} />
          <span data-side={1} className={cn(HANDLE, "end-0 before:-start-1 before:-end-8 group-data-[cut~=end]:hidden")} />
        </>
      )}
    </button>
  );
}

/** What the chosen bar is stretched by. Fingers can also take it beside the bar; for a mouse, one that is narrow only has room to be moved. */
const HANDLE =
  "absolute inset-y-0 grid w-2 cursor-ew-resize place-items-center before:absolute before:inset-y-0 after:h-2.5 after:w-[3px] after:rounded-full after:bg-kumo-brand pointer-fine:before:hidden pointer-fine:group-data-narrow:hidden";
