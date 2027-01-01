import { useMemo } from "react";
import type { Stretch } from "../pipeline/types.ts";
import { type Row, targetAt } from "../scene/rows.ts";
import { type Layer, shownOf } from "../scene/scene.ts";
import { type Target, tracksOf } from "../scene/tracks.ts";
import { lengthOf } from "../state/cut.ts";
import { currentTime } from "../state/playback.ts";
import { layersOf, RECORDING } from "../state/scene.ts";
import { useSession } from "../state/session.ts";
import { createStore, useStore } from "../state/store.ts";
import { zoom } from "./zoom.ts";

// The tracks of the timeline are rows, and each layer is a bar on one of them, as long as it's seen.

export interface Bar extends Stretch {
  layer: Layer;
}

export interface BarRow {
  track: string;
  bars: Bar[];
}

/** What is being dragged on the timeline. */
export const sliding = createStore<{
  /** A layer: all of them as they were, as the rows stay until it's let go, and where it would go now. */
  held: { id: string; before: readonly Layer[]; landing: Target } | null;
  /** The start (-1) or the end (1) of a part of the recording, and by how much. */
  trim: { part: number; side: -1 | 1; by: number } | null;
}>({ held: null, trim: null });

const NONE: Layer[] = [];

/** The rows in front of the recording and those behind it, from the front to the back. */
export function useRows(): { front: BarRow[]; behind: BarRow[] } {
  const layers = useSession((s) => (s.project ? layersOf(s.project) : NONE));
  const clips = useSession((s) => s.project?.clips);
  const length = useSession((s) => (s.project ? lengthOf(s.project) : 0));
  const before = useStore(sliding, (s) => s.held?.before);
  return useMemo(() => {
    const now = new Map(layers.map((layer) => [layer.id, layer]));
    const barOf = ({ id }: Layer): Bar[] => {
      const layer = now.get(id);
      if (!layer) return [];
      const { start, end } = shownOf(layer, clips, length);
      // What it was seen with can be cut away.
      return end > start ? [{ layer, start, end: Math.min(length, end) }] : [];
    };
    const rows = tracksOf(before ?? layers)
      .map(({ id, layers }) => ({ track: id, bars: layers.flatMap(barOf) }))
      .filter(({ bars }) => bars.length > 0)
      .reverse();
    // Without a picture there is none, and nothing is behind what is only heard.
    const at = rows.findIndex(({ track }) => track === RECORDING);
    return at < 0 ? { front: rows, behind: [] } : { front: rows.slice(0, at), behind: rows.slice(at + 1) };
  }, [layers, clips, length, before]);
}

/** How many rows there are besides that of the recording. */
export function useRowCount(): number {
  const { front, behind } = useRows();
  return front.length + behind.length;
}

/** How long a pixel of the timeline is (s). */
export const perPixel = () => zoom.get().seconds / 100;

/** The time at a place on the timeline, whose middle is where the player is. */
export function timeAt(timeline: Element, x: number): number {
  const { left, width } = timeline.getBoundingClientRect();
  return currentTime() + (x - left - width / 2) * perPixel();
}

/** What holds the rows, and is scrolled if there are many. */
export const scrollerIn = (timeline: Element) => timeline.querySelector<HTMLElement>("[data-rows]");
export const barIn = (timeline: Element, id: string) => timeline.querySelector<HTMLElement>(`[data-bar="${id}"]`);

/** Where the rows are now, from the front to the back. */
export const rowsIn = (timeline: Element): Row[] =>
  [...timeline.querySelectorAll<HTMLElement>("[data-track]")].map((row) => {
    const [{ top, bottom }, { track, recording }] = [row.getBoundingClientRect(), row.dataset];
    return { track: track || null, isRecording: recording !== undefined, top, bottom };
  });

/** The time and the track at a point of the page, for what is dropped there; none: it isn't on the timeline. */
export function spotAt(x: number, y: number): { time: number; target: Target } | undefined {
  const timeline = document.elementFromPoint(x, y)?.closest("[data-closeup]");
  return timeline ? { time: timeAt(timeline, x), target: targetAt(rowsIn(timeline), y) } : undefined;
}
