import { type PointerEvent, type RefObject, useEffect, useRef } from "react";
import { flushSync } from "react-dom";
import { trimmed } from "../pipeline/clips.ts";
import { movedBar } from "../scene/bars.ts";
import { endNear, landingOf, targetAt } from "../scene/rows.ts";
import { isSeen } from "../scene/scene.ts";
import { slid, type Target, trackOf, withLayer } from "../scene/tracks.ts";
import { clipsOf, partAt } from "../state/cut.ts";
import { putLayers } from "../state/layers.ts";
import { currentTime, seek } from "../state/playback.ts";
import { layersOf, shownIn, timingOf } from "../state/scene.ts";
import { canCut, newId, session, trimPart } from "../state/session.ts";
import { BACKDROP, choose, write } from "./arranged.ts";
import { barIn, perPixel, rowsIn, scrollerIn, sliding, timeAt } from "./bars.ts";
import { RULER } from "./strips.ts";
import { setZoom, zoom, zoomByPinch, zoomByWheel } from "./zoom.ts";

// Dragging on the timeline: the timeline itself, which moves below the playhead; a layer, to another time or another track, or
// by its ends; and the ends of the parts of the recording.

/** So near to the end of something, that is what is dragged, with a mouse and with a finger (px). */
export const GRIP = { mouse: 7, touch: 22 };
/** Less is a click (px). */
const SLIP = 4;
/** So near to something else, a layer goes there (px). */
const NEAR = 6;
/** So little up or down, it stays on its track (px). */
const LEVEL = 8;
/** So near to a side of the timeline, that moves along (px), and so fast at most (px/s). */
const EDGE = { x: 28, y: 14 };
const FAST = { x: 900, y: 300 };
/** Two clicks within this time are one to write (ms). */
const TWICE = 400;

interface Point {
  x: number;
  y: number;
}

/** Something that is being dragged. */
interface Drag {
  /** Puts it where the pointer is. False: somebody else has changed it, so it's over. */
  move: (to: Point) => boolean;
  /** `isCancelled`: it goes back to where it was. */
  end: (isCancelled: boolean) => void;
}

let drags = 0;

/** Takes a layer by its bar, or only by the start (-1) or the end (1) of it. It settles on `edges`, besides those of the others. */
function takeBar(timeline: HTMLElement, id: string, side: -1 | 0 | 1, from: Point, edges: readonly number[]): Drag | undefined {
  const { project } = session.get();
  const before = project ? layersOf(project) : [];
  const layer = before.find((layer) => layer.id === id);
  const scroller = scrollerIn(timeline);
  if (!project || !layer || !scroller) return;
  const timing = timingOf(project);
  const own: Target = { track: trackOf(layer) };
  const others = before.filter((other) => other !== layer).map((other) => shownIn(project, other));
  const all = [0, timing.length, ...others.flatMap(({ start, end }) => (end > start ? [start, end] : [])), ...edges];
  const [time, scrolled, fresh, key] = [timeAt(timeline, from.x), scroller.scrollTop, newId(), `drag ${++drags}`];
  let layers = project.layers;
  const isOurs = () => session.get().project?.layers === layers;
  const show = (landing: Target) => {
    const was = sliding.get().held?.landing;
    if (JSON.stringify(was) !== JSON.stringify(landing)) sliding.set({ held: { id, before, landing } });
  };
  const put = (next: typeof layers) => {
    putLayers(next, key);
    layers = session.get().project?.layers;
  };

  return {
    move({ x, y }) {
      if (!isOurs()) return false;
      const bar = barIn(timeline, id);
      const row = bar?.parentElement?.getBoundingClientRect();
      const down = side === 0 ? y - from.y + scroller.scrollTop - scrolled : 0;
      // Stays glued to its track for small wobbles, then catches up to 1:1 by the next row.
      const far = Math.abs(down);
      const lift = far <= LEVEL ? 0 : far >= 3 * LEVEL ? down : Math.sign(down) * (far - LEVEL) * 1.5;
      const next = slid(before, layer, side, timeAt(timeline, x) - time, timing, [currentTime(), ...all], NEAR * perPixel());
      const target = lift && row ? targetAt(rowsIn(timeline), (row.top + row.bottom) / 2 + lift) : own;
      const isBack = next === layer && "track" in target && target.track === own.track;
      const after = isBack ? before : withLayer(before, next, target, timing, fresh);
      // The rows have to stay before anything changes.
      show(landingOf(before, after, id));
      put(isBack ? project.layers : after);
      if (bar) bar.style.translate = lift ? `0 ${lift}px` : "";
      return true;
    },
    end(isCancelled) {
      const was = barIn(timeline, id)?.getBoundingClientRect().top;
      if (isCancelled && isOurs()) put(project.layers);
      const hadFocus = timeline.contains(document.activeElement);
      flushSync(() => sliding.set({ held: null }));
      // It can be another element, in another row.
      const bar = barIn(timeline, id);
      if (!bar) return;
      bar.style.translate = "";
      if (hadFocus) bar.focus({ preventScroll: true });
      if (was !== undefined) settle(bar, was - bar.getBoundingClientRect().top);
    },
  };
}

/** What is let go this far from its place goes there (px). */
function settle(bar: HTMLElement, by: number) {
  if (Math.abs(by) < 1 || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  bar.animate({ translate: [`0 ${by}px`, "0 0"] }, { duration: 150, easing: "cubic-bezier(0.23, 1, 0.32, 1)" });
}

/** Takes a part of the recording by its start or its end. It's only cut when that is let go, as it takes everything after it along. */
function takeEnd(timeline: HTMLElement, part: number, side: -1 | 1, from: Point, edges: readonly number[]): Drag | undefined {
  const { project } = session.get();
  if (!project || !canCut()) return;
  const clips = clipsOf(project);
  const heard = partAt(project, part);
  const time = timeAt(timeline, from.x);
  let by = 0;
  return {
    move({ x }) {
      // What comes back isn't on the timeline yet, so there is nothing to settle on.
      const inside = [currentTime(), ...edges].filter((edge) => edge > heard.start && edge < heard.end);
      const moved = movedBar(heard, side, timeAt(timeline, x) - time, { start: -Infinity, end: Infinity }, inside, NEAR * perPixel());
      const next = trimmed(clips, part, side, side < 0 ? moved.start - heard.start : moved.end - heard.end, project.duration);
      by = side < 0 ? next.start - clips[part].start : next.end - clips[part].end;
      sliding.set({ trim: { part, side, by } });
      return true;
    },
    end(isCancelled) {
      sliding.set({ trim: null });
      if (!isCancelled) trimPart(part, side, by);
    },
  };
}

/** What is at a point of the timeline. */
type Hit = { zone: "times" | "cues" | "sound" | "rows" } | { zone: "bar"; id: string; side: -1 | 0 | 1 } | { zone: "end"; part: number; side: -1 | 1 };

/** The pointer that is down, and what it's about. */
interface Press extends Point {
  /** Where it is now. */
  now: Point;
  /** What was in the middle of the timeline when it went down. */
  time: number;
  hit: Hit;
  /** None: it's the timeline that is dragged. */
  drag?: Drag;
  moved: boolean;
}

/** How fast the timeline moves along when something is dragged to one of its sides: from -1 to 1. Not as long as it's only held where it was taken. */
function pushAt(now: number, from: number, start: number, end: number, edge: number): number {
  const by = now < start + edge ? (now - start - edge) / edge : now > end - edge ? (now - end + edge) / edge : 0;
  return Math.sign(by) === Math.sign(now - from) ? Math.max(-1, Math.min(1, by)) : 0;
}

interface Options {
  /** All of the timeline, which wheels and trackpads move. */
  root: RefObject<HTMLElement | null>;
  /** What is around the playhead, closer. */
  closeup: RefObject<HTMLElement | null>;
  isNear: boolean;
  duration: number;
  /** When each part of the recording starts. */
  starts: readonly number[];
  /** Times that are good to start or to end at, besides those of the layers. */
  edges: readonly number[];
  /** The layer that is chosen. Only that one is dragged with a finger: the others are in the way of one that moves the timeline. */
  chosen?: string;
  /** Whether the part of the recording that is played now can be dragged by its ends with a finger. */
  isTaken: boolean;
  onChoose: (id: string) => void;
  onClick: (time: number, zone: "times" | "cues" | "sound" | "rows") => void;
}

/**
 * Dragging the close-up moves it below the playhead, unless it's a bar that is dragged, or the end of something; two fingers
 * zoom. On a trackpad, two fingers do both anywhere on the timeline, as does a wheel with Shift or Ctrl.
 */
export function useSlides({ root, closeup, isNear, duration, starts, edges, chosen, isTaken, onChoose, onClick }: Options) {
  const fingers = useRef(new Map<number, number>());
  const press = useRef<Press | null>(null);
  const pinch = useRef<{ gap: number; seconds: number } | null>(null);
  const clicked = useRef({ id: "", at: 0 });
  const frame = useRef(0);
  const gap = () => {
    const [a, b] = fingers.current.values();
    return Math.max(20, Math.abs(a - b));
  };

  useEffect(() => {
    const all = root.current;
    if (!all || !isNear) return;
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
    all.addEventListener("wheel", onWheel, { passive: false });
    for (const type of GESTURES) all.addEventListener(type, onGesture, { passive: false });
    return () => {
      all.removeEventListener("wheel", onWheel);
      for (const type of GESTURES) all.removeEventListener(type, onGesture);
    };
  }, [root, isNear, duration]);

  const stop = (isCancelled: boolean) => {
    const from = press.current;
    press.current = null;
    cancelAnimationFrame(frame.current);
    if (from?.moved) from.drag?.end(isCancelled);
  };
  const latest = useRef(stop);
  latest.current = stop;
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || !press.current?.drag || !press.current.moved) return;
      e.preventDefault();
      e.stopPropagation();
      latest.current(true);
    };
    addEventListener("keydown", onKeyDown, true);
    return () => {
      removeEventListener("keydown", onKeyDown, true);
      press.current = null;
      cancelAnimationFrame(frame.current);
      sliding.set({ held: null, trim: null });
    };
  }, []);

  /** Something that is dragged to a side of the timeline takes that along, for as long as it's held there. */
  const creep = (last: number) => {
    frame.current = requestAnimationFrame((at) => {
      const [from, timeline] = [press.current, closeup.current];
      const scroller = timeline && scrollerIn(timeline);
      if (!from?.drag || !timeline || !scroller) return;
      const [box, rows, seconds] = [timeline.getBoundingClientRect(), scroller.getBoundingClientRect(), Math.min(0.05, (at - last) / 1000)];
      const along = pushAt(from.now.x, from.x, box.left, box.right, EDGE.x);
      const across = from.hit.zone === "bar" && from.hit.side === 0 ? pushAt(from.now.y, from.y, rows.top, rows.bottom, EDGE.y) : 0;
      if (along) seek(Math.min(duration, currentTime() + along * FAST.x * seconds * perPixel()));
      if (across) scroller.scrollTop += across * FAST.y * seconds;
      if ((along || across) && !from.drag.move(from.now)) return stop(false);
      creep(at);
    });
  };

  const hitAt = (e: PointerEvent): Hit => {
    const [timeline, target, isTouch] = [closeup.current, e.target as Element, e.pointerType === "touch"];
    const bar = target.closest<HTMLElement>("[data-bar]");
    if (bar?.dataset.bar) {
      const handle = target.closest<HTMLElement>("[data-side]")?.dataset.side;
      const { left, right, width } = bar.getBoundingClientRect();
      // Where it goes on out of view, that isn't its end.
      const isAt = (side: "start" | "end", by: number) => !isTouch && width > 3 * GRIP.mouse && by < GRIP.mouse && !bar.dataset.cut?.includes(side);
      const side = handle ? (Number(handle) as -1 | 1) : isAt("start", e.clientX - left) ? -1 : isAt("end", right - e.clientX) ? 1 : 0;
      return { zone: "bar", id: bar.dataset.bar, side };
    }
    if (target.closest("[data-recording]") && timeline) {
      const end = (!isTouch || isTaken) && canCut() ? endNear(starts, duration, timeAt(timeline, e.clientX), (isTouch ? GRIP.touch : GRIP.mouse) * perPixel()) : undefined;
      return end ? { zone: "end", ...end } : { zone: "sound" };
    }
    if (target.closest("[data-rows]")) return { zone: "rows" };
    return { zone: e.clientY - (timeline?.getBoundingClientRect().top ?? 0) < RULER ? "times" : "cues" };
  };

  const click = ({ hit, time, x }: Press, at: number) => {
    const timeline = closeup.current;
    const { project } = session.get();
    if (!timeline || !project) return;
    if (hit.zone !== "bar") {
      const zone = hit.zone === "end" ? "sound" : hit.zone;
      if (zone === "sound" || zone === "rows") choose(BACKDROP);
      return onClick(timeAt(timeline, x) - currentTime() + time, zone);
    }
    const layer = layersOf(project).find(({ id }) => id === hit.id);
    if (!layer) return;
    onChoose(layer.id);
    const isSecond = clicked.current.id === layer.id && at - clicked.current.at < TWICE;
    clicked.current = { id: layer.id, at };
    if (isSecond && layer.text) write(layer.id);
    const shown = shownIn(project, layer);
    if (!isSeen(shown, currentTime())) seek(shown.start);
  };

  const release = (e: PointerEvent, isCancelled: boolean) => {
    fingers.current.delete(e.pointerId);
    pinch.current = null;
    stop(isCancelled);
  };
  return {
    onPointerDown: (e: PointerEvent<HTMLElement>) => {
      const timeline = closeup.current;
      // With Ctrl, a Mac opens a menu, and nobody tells when the button is released.
      if (!timeline || e.button !== 0 || e.ctrlKey || (press.current?.drag && press.current.moved)) return;
      // The bar that scrolls the rows isn't ours.
      const scroller = scrollerIn(timeline);
      if (e.target === scroller && e.clientX > scroller.getBoundingClientRect().left + scroller.clientWidth) return;
      timeline.setPointerCapture(e.pointerId);
      fingers.current.set(e.pointerId, e.clientX);
      if (fingers.current.size > 1) {
        press.current = null;
        pinch.current = fingers.current.size === 2 ? { gap: gap(), seconds: zoom.get().seconds } : null;
        return;
      }
      const [hit, from] = [hitAt(e), { x: e.clientX, y: e.clientY }];
      const isBar = hit.zone === "bar" && (e.pointerType !== "touch" || hit.id === chosen);
      if (isBar) onChoose(hit.id);
      const drag = isBar ? takeBar(timeline, hit.id, hit.side, from, edges) : hit.zone === "end" ? takeEnd(timeline, hit.part, hit.side, from, edges) : undefined;
      press.current = { ...from, now: from, time: currentTime(), hit, drag, moved: false };
    },
    onPointerMove: (e: PointerEvent<HTMLElement>) => {
      if (!fingers.current.has(e.pointerId)) {
        const hit = e.buttons === 0 ? hitAt(e) : undefined;
        closeup.current?.toggleAttribute("data-edge", hit?.zone === "end" || (hit?.zone === "bar" && hit.side !== 0));
        return;
      }
      // It can have been let go where nobody told the page, such as over a menu of the system.
      if (!e.buttons) return release(e, false);
      fingers.current.set(e.pointerId, e.clientX);
      if (pinch.current) return setZoom((pinch.current.seconds * pinch.current.gap) / gap());
      const from = press.current;
      if (!from) return;
      from.now = { x: e.clientX, y: e.clientY };
      const [right, down] = [from.now.x - from.x, from.now.y - from.y];
      if (!from.moved) {
        if (Math.hypot(right, down) < SLIP) return;
        from.moved = true;
        if (from.drag && Math.abs(right) > Math.abs(down) && isStuck(from.hit)) from.drag = undefined;
        if (from.drag) creep(e.timeStamp);
      }
      if (!from.drag) return seek(Math.min(duration, from.time - right * perPixel()));
      if (!from.drag.move(from.now)) stop(false);
    },
    onPointerUp: (e: PointerEvent<HTMLElement>) => {
      const from = press.current;
      release(e, false);
      if (from && !from.moved) click(from, e.timeStamp);
    },
    onPointerCancel: (e: PointerEvent<HTMLElement>) => release(e, true),
  };
}

/** Whether a layer can't go to another time, as it's seen all the time. Somebody who drags it to a side wants to see what is there. */
function isStuck(hit: Hit): boolean {
  const { project } = session.get();
  const layer = project && hit.zone === "bar" && hit.side === 0 ? layersOf(project).find(({ id }) => id === hit.id) : undefined;
  return Boolean(layer) && project !== null && [-1, 1].every((by) => slid([], layer as NonNullable<typeof layer>, 0, by, timingOf(project)) === layer);
}
