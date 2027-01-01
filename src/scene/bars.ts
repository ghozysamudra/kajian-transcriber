import type { Stretch } from "../pipeline/types.ts";

// Layers are bars on the timeline, as long as they are seen: where those go when they are dragged.

/** No layer is seen for less (s). */
export const SHORTEST = 0.1;

/**
 * Where a bar goes that is dragged by this much; `side`: by its start (-1), by its end (1), or all of it. It stays within
 * `limits`, and settles on `edges` within `near`.
 */
export function movedBar({ start, end }: Stretch, side: -1 | 0 | 1, by: number, limits: Stretch, edges: readonly number[], near: number): Stretch {
  const nearest = (distances: number[]) => distances.sort((a, b) => Math.abs(a) - Math.abs(b)).at(0);
  /** How far it is to an edge; none: none is near. */
  const pull = (time: number) => nearest(edges.map((edge) => edge - time).filter((distance) => Math.abs(distance) <= near));
  if (side < 0) return { start: Math.max(limits.start, Math.min(end - SHORTEST, start + by + (pull(start + by) ?? 0))), end };
  if (side > 0) return { start, end: Math.min(limits.end, Math.max(start + SHORTEST, end + by + (pull(end + by) ?? 0))) };
  const settled = nearest([start + by, end + by].flatMap((time) => pull(time) ?? [])) ?? 0;
  const at = Math.max(limits.start, Math.min(limits.end - (end - start), start + by + settled));
  return at === start ? { start, end } : { start: at, end: at + end - start };
}
