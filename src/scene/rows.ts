import type { Layer } from "./scene.ts";
import { type Target, type Timing, type Track, tracksOf, withLayer } from "./tracks.ts";

// On the timeline, tracks are rows, with the one in front of all at the top. This is where a layer goes that is dragged up or
// down there, or moved with the keys.

/** A row, and from where to where it is (px). */
export interface Row {
  /** null: it's the sound of a recording without a picture, which everything is in front of. */
  track: string | null;
  /** Nothing else goes on it, only in front of it or behind it. It can be in front of other rows, which are scrolled behind it. */
  isRecording?: boolean;
  top: number;
  bottom: number;
}

/** So much of a row, at its upper and its lower side, is for a new track between two. */
const BETWEEN = 0.25;

/** Where a layer goes whose middle is at this height. The rows are from the front to the back. */
export function targetAt(rows: readonly Row[], y: number): Target {
  const isIn = ({ top, bottom }: Row) => y >= top && y < bottom;
  const at = [rows.findIndex((row) => row.isRecording && isIn(row)), rows.findIndex(({ bottom }) => y < bottom), rows.length - 1].find((i) => i >= 0) ?? 0;
  const row = rows.at(at);
  if (!row) return { above: null };
  const [share, edge] = [(y - row.top) / (row.bottom - row.top), row.isRecording ? 0.5 : BETWEEN];
  if (row.track === null || share >= 1 - edge) return { above: rows.at(at + 1)?.track ?? null };
  return share < edge ? { above: row.track } : { track: row.track };
}

const placeOf = (tracks: readonly Track[], id: string) => tracks.findIndex(({ layers }) => layers.some((layer) => layer.id === id));

/** Where a layer went, seen from the tracks that were there before: on one of these, or on a new one in front of one; null: behind all of them. */
export function landingOf(before: readonly Layer[], after: readonly Layer[], id: string): Target {
  const [were, are] = [tracksOf(before), tracksOf(after)];
  const at = placeOf(are, id);
  const track = are[at];
  const isUnmoved = were.length === are.length && were[at].id === track.id;
  const isShared = track.layers.length > 1 && were.some(({ id }) => id === track.id);
  return isUnmoved || isShared ? { track: track.id } : { above: are[at - 1]?.id ?? null };
}

/** What is on which track, to tell whether that is the same. */
const arrangementOf = (layers: readonly Layer[]) => JSON.stringify(tracksOf(layers).map(({ layers }) => layers.map(({ id }) => id)));

/**
 * Puts a layer one place further to the front (1) or to the back (-1): on the next track that is free at its time, or on a new
 * one between two. null: there is none.
 */
export function shifted(layers: readonly Layer[], layer: Layer, direction: 1 | -1, timing: Timing, fresh: string): Layer[] | null {
  const others = tracksOf(layers.filter(({ id }) => id !== layer.id));
  const targets: Target[] = [{ above: null }, ...others.flatMap(({ id }): Target[] => [{ track: id }, { above: id }])];
  // On a track that isn't free, it comes right in front of it, as it does on the next one.
  const places = targets.map((target) => withLayer(layers, layer, target, timing, fresh)).filter((place, i, all) => i === 0 || arrangementOf(place) !== arrangementOf(all[i - 1]));
  const now = places.findIndex((place) => arrangementOf(place) === arrangementOf(layers));
  return places[now + direction] ?? null;
}

/**
 * The part of the recording whose start (-1) or end (1) is this near to a time: inside of it, as another one can be right
 * beside it. Of one so short that there is no room between the two, it's neither.
 */
export function endNear(starts: readonly number[], length: number, time: number, near: number): { part: number; side: -1 | 1 } | undefined {
  const part = Math.max(0, starts.findLastIndex((start) => start <= time));
  const [start, end] = [starts[part], starts[part + 1] ?? length];
  if (end - start < 3 * near) return;
  if (Math.abs(time - start) < near) return { part, side: -1 };
  if (Math.abs(end - time) < near) return { part, side: 1 };
}
