import { cn } from "@cloudflare/kumo";
import { type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Frame, Rect } from "../export/ass.ts";
import type { Stretch } from "../pipeline/types.ts";
import { dragged, resized, type Side, widened } from "../scene/drag.ts";
import { type Lettering, linesOf, styleOf, titleOf } from "../scene/lettering.ts";
import { loadedAt } from "../scene/loading.ts";
import { cornerOf, isSeen, type Layer, positionIn, rectOf, shownOf } from "../scene/scene.ts";
import { shadeCss } from "../scene/shade.ts";
import { accompany } from "../state/accompany.ts";
import { lengthOf } from "../state/cut.ts";
import { files } from "../state/files.ts";
import { setLayer } from "../state/layers.ts";
import { togglePlay, useTime } from "../state/playback.ts";
import { layersOf, RECORDING, shownIn } from "../state/scene.ts";
import { useSession } from "../state/session.ts";
import { useStore } from "../state/store.ts";
import { placeOf } from "../style/style.ts";
import { arranged, BACKDROP, choose, textSizes, write } from "./arranged.ts";
import { nameOf, removeChosen } from "./arranging.ts";
import { useT } from "./i18n.ts";
import { tighten, useFonts } from "./layout.tsx";
import { Subtitle } from "./Subtitle.tsx";

const NONE: Layer[] = [];

/** All layers, from the back to the front, with texts as large as they are on the picture. */
export function useLayers(): Layer[] {
  const layers = useSession((s) => (s.project ? layersOf(s.project) : NONE));
  const sizes = useStore(textSizes, (s) => s);
  return useMemo(() => (layers.some(({ text }) => text) ? layers.map((layer) => (layer.text ? { ...layer, ...sizes[layer.id] } : layer)) : layers), [layers, sizes]);
}

/** When a layer is seen, in times of the player. */
export function useShown(layer: Layer): Stretch {
  const start = useSession((s) => (s.project ? shownIn(s.project, layer).start : 0));
  const end = useSession((s) => (s.project ? shownIn(s.project, layer).end : 0));
  return useMemo(() => ({ start, end }), [start, end]);
}

/** Whether a layer is seen now. One whose file is gone never is, nor a text that says nothing. */
export function useSeen(layer: Layer): boolean {
  const shown = useShown(layer);
  const isThere = useStore(files, (s) => (layer.text ? titleOf(layer.text) !== "" : !layer.file || Boolean(s.loaded[layer.file])));
  return useTime((time) => isSeen(shown, time)) && isThere && !layer.hidden;
}

const percent = (share: number) => `${share * 100}%`;

/** Where a layer is, for an element in a frame that is this wide next to its height. */
function boxOf(layer: Layer, ratio: number): CSSProperties & Record<"left" | "top" | "width" | "height", string> {
  const rect = rectOf(layer, { width: ratio, height: 1 });
  const corner = cornerOf(layer, rect);
  return {
    left: percent(rect.x / ratio),
    top: percent(rect.y),
    width: percent(rect.width / ratio),
    height: percent(rect.height),
    borderRadius: corner > 0 ? `${percent(corner / rect.width)} / ${percent(corner / rect.height)}` : undefined,
  };
}

/**
 * What a layer is taken by. For a text that is a little more than its letters, and always enough for something between the
 * handles to be free.
 */
function reachOf(layer: Layer, ratio: number) {
  const box = boxOf(layer, ratio);
  if (!layer.text) return box;
  const [width, height] = [`max(${box.width} + 12px, 64px)`, `max(${box.height} + 12px, 32px)`];
  return { left: `calc(${box.left} + ${box.width} / 2 - ${width} / 2)`, top: `calc(${box.top} + ${box.height} / 2 - ${height} / 2)`, width, height };
}

/** How the element of a layer looks that is now seen or not; `order`: more is further in front. */
export const lookOf = (layer: Layer, order: number, ratio: number, isSeen: boolean): CSSProperties => ({
  ...boxOf(layer, ratio),
  zIndex: order,
  opacity: layer.opacity,
  visibility: isSeen ? undefined : "hidden",
});

/** The added videos that are near the playhead, and so have a player on the page. */
export function useLoadedVideos(layers: readonly Layer[]): Set<string> {
  const clips = useSession((s) => s.project?.clips);
  const length = useSession((s) => (s.project ? lengthOf(s.project) : 0));
  const coming = useMemo(
    () =>
      layers
        .filter(({ kind, hidden }) => kind === "video" && !hidden)
        .map((layer) => ({ id: layer.id, ...shownOf(layer, clips, length), isHeard: (layer.volume ?? 0) > 0 }))
        .filter(({ start, end }) => end > start),
    [layers, clips, length],
  );
  // Joined so `useTime` only renders when the set changes, not on every frame.
  const ids = useTime((time) => (coming.length > 0 ? loadedAt(coming, time).join("\0") : ""));
  return useMemo(() => new Set(ids ? ids.split("\0") : []), [ids]);
}

/** What was added: an image, a video, a shade or a text. */
export function Added({ layer, order, ratio, isLoaded = true }: { layer: Layer; order: number; ratio: number; isLoaded?: boolean }) {
  const file = useStore(files, (s) => s.loaded[layer.file ?? ""]);
  const style = lookOf(layer, order, ratio, useSeen(layer));
  if (layer.shade) return <div style={{ ...style, background: shadeCss(layer.shade) }} />;
  if (layer.text) return <Written id={layer.id} x={layer.x} y={layer.y} text={layer.text} ratio={ratio} look={{ zIndex: style.zIndex, opacity: style.opacity, visibility: style.visibility }} />;
  if (!file) return null;
  if (layer.kind === "video") return isLoaded ? <Moving layer={layer} url={file.url} style={style} /> : null;
  return <img src={file.url} alt="" draggable={false} style={style} />;
}

function Moving({ layer, url, style }: { layer: Layer; url: string; style: CSSProperties }) {
  const video = useRef<HTMLVideoElement>(null);
  const shown = useShown(layer);
  const { duration, loop, from, volume = 0, hidden } = layer;
  useEffect(() => {
    const element = video.current;
    if (!element) return;
    element.src = url;
    // What isn't on the page any more keeps its file open, until the browser gets around to it.
    return () => {
      element.pause();
      element.removeAttribute("src");
      element.load();
    };
  }, [url]);
  useEffect(() => {
    if (!video.current) return;
    const positionAfter = (since: number) => positionIn({ duration, loop, from }, since);
    return accompany(video.current, { shown: hidden ? null : shown, positionAfter, loop: loop ? duration : undefined, volume });
  }, [shown, duration, loop, from, volume, hidden]);
  return <video ref={video} loop={loop} playsInline preload="auto" style={style} />;
}

/** A text, laid out as the subtitles are. Only here can be found how large that makes it. */
function Written({ id, x, y, text, ratio, look }: { id: string; x: number; y: number; text: Lettering; ratio: number; look: CSSProperties }) {
  const box = useRef<HTMLDivElement>(null);
  const fonts = useFonts();
  const style = styleOf({ x, y, text });
  useLayoutEffect(() => {
    const frame = box.current?.offsetParent?.getBoundingClientRect();
    if (!box.current || !frame?.width) return;
    if (text.width === null) tighten(box.current.querySelectorAll<HTMLElement>(".subtitle"));
    const { width, height } = box.current.getBoundingClientRect();
    const unit = Math.min(frame.width, frame.height) / 100;
    textSizes.set({ [id]: { width: width / unit, height: height / unit } });
  }, [id, text, fonts, ratio]);
  return (
    <div ref={box} style={{ ...placeOf(style), ...look }}>
      <Subtitle lines={linesOf(text)} style={style} />
    </div>
  );
}

/** The lines through the middle of the frame, while something is there that is dragged. */
export function Guides({ x, y }: { x: boolean; y: boolean }) {
  return (
    <span aria-hidden className="pointer-events-none absolute inset-0 z-50">
      <span className={cn("absolute inset-y-0 left-1/2 w-px bg-kumo-brand", !x && "opacity-0")} />
      <span className={cn("absolute inset-x-0 top-1/2 h-px bg-kumo-brand", !y && "opacity-0")} />
    </span>
  );
}

/** Whether a layer is a picture as large as the frame, or larger. */
const isWide = (layer: Layer, ratio: number) => {
  const { x, y, width, height } = rectOf(layer, { width: ratio, height: 1 });
  return x < 0.01 && y < 0.01 && x + width > ratio - 0.01 && y + height > 0.99;
};

const isInside = ({ x, y, width, height }: Rect, [left, top]: readonly [number, number]) => left >= x && left <= x + width && top >= y && top <= y + height;

/** What is dragged, and from where. */
interface Grab {
  layer: Layer;
  corner?: readonly [Side, Side];
  /** Of a text. */
  side?: Side;
  /** What a click means, that is, if it isn't dragged at all. */
  clicked: string;
  /** It's so large that it has to be chosen first: otherwise every slip would move it. */
  isHeld: boolean;
  frame: Frame;
  x: number;
  y: number;
  key: string;
  moved: boolean;
}

/** So near to the middle or an edge, a layer goes there (px). */
const NEAR = 6;
/** Less is a click (px). */
const SLIP = 4;
/** Two clicks within this time are one to write (ms). */
const TWICE = 400;
let drags = 0;

/**
 * Lets layers be dragged, and made larger or smaller by their corners; texts also get other lines by their sides. While they
 * are arranged, that is all of them, except shades, which have no place. Otherwise a click on the picture starts and stops the
 * player, so it's only those in front of it. `children` are in front of all layers. Only the handles of the chosen one are in
 * front of them, so they can be reached.
 */
export function Grips({ ratio, arranging, onArrange, children }: { ratio: number; arranging: boolean; onArrange: () => void; children: ReactNode }) {
  const all = useLayers();
  const layers = all.filter(({ shade }) => !shade);
  const chosen = useStore(arranged, (s) => s.chosen);
  const box = useRef<HTMLDivElement>(null);
  const grab = useRef<Grab | null>(null);
  const click = useRef({ id: "", at: 0 });
  const [guides, setGuides] = useState<{ x: boolean; y: boolean } | null>(null);
  const first = arranging ? 0 : layers.findLastIndex((layer) => layer.id === RECORDING || isWide(layer, ratio)) + 1;
  const current = arranging ? layers.find(({ id }) => id === chosen) : undefined;

  const take = (id: string) => {
    choose(id);
    onArrange();
    box.current?.querySelector<HTMLElement>(`[data-layer="${id}"]`)?.focus({ preventScroll: true });
  };
  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !e.isPrimary || !box.current) return;
    const target = e.target as Element;
    const handle = target.closest<HTMLElement>("[data-corner], [data-side]")?.dataset;
    const corner = handle?.corner?.split(" ").map(Number) as [Side, Side] | undefined;
    const top = layers.find(({ id }) => id === target.closest<HTMLElement>("[data-layer]")?.dataset.layer);
    const { left, top: above, width, height } = box.current.getBoundingClientRect();
    const frame = { width, height };
    // What is chosen can be dragged also where something else is in front of it.
    const isOnCurrent = current && (handle || isInside(rectOf(current, frame), [e.clientX - left, e.clientY - above]));
    const layer = isOnCurrent ? current : top;
    if (!layer) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    grab.current = {
      layer,
      corner,
      side: handle?.side ? (Number(handle.side) as Side) : undefined,
      clicked: top?.id ?? layer.id,
      isHeld: !isOnCurrent && isWide(layer, ratio),
      frame,
      x: e.clientX,
      y: e.clientY,
      key: `drag ${++drags}`,
      moved: false,
    };
  };
  const onPointerMove = (e: PointerEvent) => {
    const from = grab.current;
    if (!from) return;
    // It can have been let go where nobody told the page, such as over a menu of the system.
    if (!e.buttons) return drop(e);
    const [dx, dy] = [e.clientX - from.x, e.clientY - from.y];
    if (!from.moved && Math.hypot(dx, dy) < SLIP) return;
    const { layer, frame, corner, side, key } = from;
    if (!from.moved && !corner && !side) take(layer.id);
    from.moved = true;
    if (from.isHeld) return;
    if (corner) return setLayer(layer.id, resized(layer, frame, corner, dx, dy), key, Infinity);
    if (side && layer.text) return setLayer(layer.id, widened(layer, layer.text, frame, side, dx), key, Infinity);
    const { guides: near, ...place } = dragged(layer, frame, dx, dy, NEAR);
    setGuides(near);
    setLayer(layer.id, place, key, Infinity);
  };
  const drop = (e: PointerEvent) => {
    const from = grab.current;
    grab.current = null;
    setGuides(null);
    if (!from || from.moved || e.type !== "pointerup") return;
    take(from.clicked);
    const isSecond = click.current.id === from.clicked && e.timeStamp - click.current.at < TWICE;
    click.current = { id: from.clicked, at: e.timeStamp };
    const text = isSecond && layers.find(({ id }) => id === from.clicked)?.text;
    // A side that was dragged goes back to where the text ends.
    if (text && from.side) setLayer(from.clicked, { text: { ...text, width: null } });
    else if (text) write(from.clicked);
  };
  const dragging = { onPointerDown, onPointerMove, onPointerUp: drop, onPointerCancel: drop };

  return (
    <>
      <div ref={box} className="pointer-events-none absolute inset-0 isolate *:pointer-events-auto" {...dragging}>
        {layers.slice(first).map((layer) => (
          <Grip key={layer.id} layer={layer} order={all.indexOf(layer) + 1} ratio={ratio} isChosen={layer === current} onChoose={() => take(layer.id)} />
        ))}
        {guides && <Guides {...guides} />}
      </div>
      {children}
      {current && (
        <div aria-hidden className="pointer-events-none absolute inset-0" {...dragging}>
          <Frame layer={current} ratio={ratio} />
        </div>
      )}
    </>
  );
}

const MOVES: Record<string, readonly [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] };

/** Takes the place of a layer on the picture, to choose it and to move it with the arrow keys. */
function Grip({ layer, order, ratio, isChosen, onChoose }: { layer: Layer; order: number; ratio: number; isChosen: boolean; onChoose: () => void }) {
  const seen = useSeen(layer);
  const m = useT();
  if (!seen) return null;
  const onKeyDown = (e: KeyboardEvent) => {
    const move = MOVES[e.key];
    if (move) {
      const step = e.shiftKey ? 0.05 : 0.01;
      onChoose();
      const { x, y } = dragged(layer, { width: ratio, height: 1 }, move[0] * step * ratio, move[1] * step);
      setLayer(layer.id, { x, y }, "arrows");
    } else if ((e.key === "Delete" || e.key === "Backspace") && !e.repeat) {
      onChoose();
      removeChosen();
    } else if (e.key === "Enter" && isChosen && layer.text) {
      write(layer.id);
    } else if (e.key === " " && isChosen) {
      togglePlay();
    } else if (e.key === "Escape" && isChosen) {
      choose(BACKDROP);
    } else {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
  };
  return (
    <button
      type="button"
      data-layer={layer.id}
      aria-pressed={isChosen}
      aria-label={`${m.layerGripLabel(nameOf(layer), Math.round(layer.x), Math.round(layer.y))}${layer.text ? ` ${m.textGripHint}` : ""}`}
      className="absolute cursor-grab touch-none outline-1 -outline-offset-1 outline-transparent transition-[outline-color] hover:outline-white/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-kumo-focus active:cursor-grabbing"
      style={{ ...reachOf(layer, ratio), zIndex: order }}
      onClick={(e) => e.detail === 0 && onChoose()}
      onKeyDown={onKeyDown}
    />
  );
}

const CORNERS = [
  [-1, -1],
  [1, -1],
  [-1, 1],
  [1, 1],
] as const;

const SIDES = [-1, 1] as const;
/** What a layer is taken by, which also works a little beside it. */
const HANDLE = "pointer-events-auto absolute -translate-1/2 touch-none rounded-full bg-white shadow ring-2 ring-kumo-brand before:absolute";

/**
 * Shows which layer is chosen, with a handle at each corner, and one at either side of a text. Where it's larger than the
 * frame, they stay at its edge.
 */
function Frame({ layer, ratio }: { layer: Layer; ratio: number }) {
  const seen = useSeen(layer);
  if (!seen) return null;
  const { left, top, width, height } = reachOf(layer, ratio);
  const within = (at: string, by: string) => `clamp(${by}, ${at}, 100% - ${by})`;
  const [right, bottom] = [`${left} + ${width}`, `${top} + ${height}`];
  return (
    <>
      <span
        className="absolute rounded-xs ring-2 ring-kumo-brand"
        style={{ left: within(left, "2px"), top: within(top, "2px"), right: `calc(100% - ${within(right, "2px")})`, bottom: `calc(100% - ${within(bottom, "2px")})` }}
      />
      {CORNERS.map(([x, y]) => (
        <span
          key={`${x}${y}`}
          data-corner={`${x} ${y}`}
          className={cn(HANDLE, "size-3 before:-inset-2.5", x === y ? "cursor-nwse-resize" : "cursor-nesw-resize")}
          style={{ left: within(x < 0 ? left : right, "8px"), top: within(y < 0 ? top : bottom, "8px") }}
        />
      ))}
      {layer.text &&
        SIDES.map((x) => (
          <span
            key={x}
            data-side={x}
            className={cn(HANDLE, "w-1.5 cursor-ew-resize before:-inset-x-2.5 before:-inset-y-1")}
            style={{ left: within(x < 0 ? left : right, "5px"), top: `calc(${top} + ${height} / 2)`, height: `min(${height} - 20px, 16px)` }}
          />
        ))}
    </>
  );
}
