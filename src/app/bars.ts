import { type PointerEvent, type RefObject, useMemo, useRef } from "react";
import type { Stretch } from "../pipeline/types.ts";
import { inRows, movedBar } from "../scene/bars.ts";
import { isSeen, type Layer, shownOf } from "../scene/scene.ts";
import { lengthOf } from "../state/cut.ts";
import { showBetween } from "../state/layers.ts";
import { currentTime, seek } from "../state/playback.ts";
import { useSession } from "../state/session.ts";
import { choose } from "./arranged.ts";
import { nameOf } from "./arranging.ts";
import { useLayers } from "./Layers.tsx";
import { zoom } from "./zoom.ts";

// Layers that are seen only in a part of the time are bars on the timeline, which can be dragged to another time, or by
// their ends. The same can be done with the fields in the panel, which is how it's done without a pointer.

export interface Bar extends Stretch {
  id: string;
  name: string;
  /** From the top. Those that are seen one after the other share one. */
  row: number;
}

/** How high a row is, with the space above it (px). */
export const ROW = 22;

const isPartly = ({ start, end }: Layer) => start !== undefined || end !== undefined;

export function useBars(): Bar[] {
  const layers = useLayers();
  const clips = useSession((s) => s.project?.clips);
  const length = useSession((s) => (s.project ? lengthOf(s.project) : 0));
  return useMemo(() => {
    const partly = layers.filter((layer) => isPartly(layer) && !layer.hidden);
    const shown = partly.map((layer) => shownOf(layer, clips, length)).map(({ start, end }) => ({ start, end: Math.min(length, end) }));
    const rows = inRows(shown);
    return partly.map((layer, i) => ({ id: layer.id, name: nameOf(layer), ...shown[i], row: rows[i] }));
  }, [layers, clips, length]);
}

export const rowCount = (bars: readonly Bar[]) => bars.reduce((count, { row }) => Math.max(count, row + 1), 0);

/** So near to the end of a bar, that is what is dragged (px). */
const GRIP = 7;
const SLIP = 4;
/** So near to something else, a bar goes there (px). */
const NEAR = 6;
let drags = 0;

interface Options {
  closeup: RefObject<HTMLCanvasElement | null>;
  bars: readonly Bar[];
  /** Where the first row is (px). */
  top: number;
  /** Times a bar settles on, besides the ends of the others and the playhead. */
  edges: readonly number[];
  length: number;
  onArrange: () => void;
}

/** Each of these tells whether it was about a bar. */
export function useBarDrag({ closeup, bars, top, edges, length, onArrange }: Options) {
  const grab = useRef<{ bar: Bar; side: -1 | 0 | 1; time: number; x: number; key: string; moved: boolean } | null>(null);
  const perPixel = () => zoom.get().seconds / 100;

  const at = (e: PointerEvent) => {
    const box = closeup.current?.getBoundingClientRect();
    return box ? { time: currentTime() + (e.clientX - box.left - box.width / 2) * perPixel(), y: e.clientY - box.top - top } : { time: 0, y: -1 };
  };
  const find = (e: PointerEvent): { bar: Bar; side: -1 | 0 | 1 } | undefined => {
    const { time, y } = at(e);
    const [grip, row] = [GRIP * perPixel(), Math.floor(y / ROW)];
    const bar = bars.findLast((bar) => bar.row === row && time > bar.start - grip / 2 && time < bar.end + grip / 2);
    if (!bar) return;
    const isWide = bar.end - bar.start > 3 * grip;
    const side = isWide && time < bar.start + grip ? -1 : (isWide && time > bar.end - grip) || time > bar.end ? 1 : 0;
    return { bar, side };
  };

  return {
    take(e: PointerEvent): boolean {
      const found = find(e);
      if (!found) return false;
      grab.current = { ...found, time: at(e).time, x: e.clientX, key: `bar ${++drags}`, moved: false };
      choose(found.bar.id);
      onArrange();
      return true;
    },
    drag(e: PointerEvent): boolean {
      const from = grab.current;
      if (!from) {
        const side = e.buttons === 0 ? find(e)?.side : undefined;
        if (closeup.current) closeup.current.style.cursor = side === undefined ? "" : side === 0 ? "move" : "ew-resize";
        return false;
      }
      if (!from.moved && Math.abs(e.clientX - from.x) < SLIP) return true;
      from.moved = true;
      const others = bars.filter(({ id }) => id !== from.bar.id).flatMap(({ start, end }) => [start, end]);
      const next = movedBar(from.bar, from.side, at(e).time - from.time, length, [currentTime(), 0, length, ...others, ...edges], NEAR * perPixel());
      showBetween(from.bar.id, next, from.key, Infinity);
      return true;
    },
    drop(): boolean {
      const from = grab.current;
      grab.current = null;
      if (from && !from.moved && !isSeen(from.bar, currentTime())) seek(from.bar.start);
      return from !== null;
    },
  };
}
