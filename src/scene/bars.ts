import type { Stretch } from "../pipeline/types.ts";

// Layers that are seen only in a part of the time are bars on the timeline: where those go.

/** Puts each of these into the first row where it has room. */
export function inRows(stretches: readonly Stretch[]): number[] {
  const rows: number[] = [];
  const order = stretches.map((_, i) => i).sort((a, b) => stretches[a].start - stretches[b].start);
  const ends: number[] = [];
  for (const i of order) {
    const { start, end } = stretches[i];
    const free = ends.findIndex((last) => last <= start + 1e-3);
    rows[i] = free < 0 ? ends.length : free;
    ends[rows[i]] = end;
  }
  return rows;
}

/** No layer is seen for less (s). */
export const SHORTEST = 0.1;

/** Where a bar goes that is dragged by this much; `side`: by its start (-1), by its end (1), or all of it. It settles on `edges` within `near`. */
export function movedBar({ start, end }: Stretch, side: -1 | 0 | 1, by: number, length: number, edges: readonly number[], near: number): Stretch {
  const nearest = (distances: number[]) => distances.sort((a, b) => Math.abs(a) - Math.abs(b)).at(0);
  /** How far it is to an edge; none: none is near. */
  const pull = (time: number) => nearest(edges.map((edge) => edge - time).filter((distance) => Math.abs(distance) <= near));
  if (side < 0) return { start: Math.min(end - SHORTEST, Math.max(0, start + by + (pull(start + by) ?? 0))), end };
  if (side > 0) return { start, end: Math.max(start + SHORTEST, Math.min(length, end + by + (pull(end + by) ?? 0))) };
  const settled = nearest([start + by, end + by].flatMap((time) => pull(time) ?? [])) ?? 0;
  const at = Math.max(0, Math.min(length - (end - start), start + by + settled));
  return { start: at, end: at + end - start };
}
