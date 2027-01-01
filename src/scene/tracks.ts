import { type Clip, fromFile, toFile } from "../pipeline/clips.ts";
import type { Stretch } from "../pipeline/types.ts";
import { movedBar, SHORTEST } from "./bars.ts";
import { type Layer, positionIn, shownOf } from "./scene.ts";

// The timeline has tracks, one in front of the other. On each of them are layers that are seen one after the other, never at
// the same time. There is no list of tracks: layers that follow each other and say the same one are on it, in the order in
// which they are seen.

export interface Track {
  id: string;
  layers: Layer[];
}

/** What the times of layers depend on: the parts of the recording that are kept, if it's cut, and how long these are together (s). */
export interface Timing {
  clips?: readonly Clip[];
  length: number;
}

/** Where a layer goes: on a track, or on a new one right in front of another; null: behind all of them. */
export type Target = { track: string } | { above: string | null };

/** Layers from before there were tracks each have their own, which is called as they are. */
export const trackOf = ({ id, track }: Pick<Layer, "id" | "track">) => track ?? id;

/** From the back to the front. */
export function tracksOf(layers: readonly Layer[]): Track[] {
  const tracks: Track[] = [];
  for (const layer of layers) {
    const [id, last] = [trackOf(layer), tracks.at(-1)];
    if (last?.id === id) last.layers.push(layer);
    else tracks.push({ id, layers: [layer] });
  }
  return tracks;
}

const toMs = (time: number) => Math.round(time * 1000) / 1000;

/** Where a time of what comes out is in the file, as it's kept. */
export const inFile = ({ clips }: Timing, time: number) => toMs(clips ? toFile(clips, time) : time);

/** When a layer is seen, in times of what comes out. */
const shownWith = (layer: Layer, { clips, length }: Timing) => shownOf(layer, clips, length);

const isLong = ({ start, end }: Stretch) => end > start;
/** Whether there is a time when it's seen. There is none when what it was seen with is cut away. */
const isThere = (layer: Layer, timing: Timing) => isLong(shownWith(layer, timing));

/** A video that is over at some time by itself. */
export const playsOnce = ({ duration, loop }: Pick<Layer, "duration" | "loop">) => duration !== undefined && !loop;

/** Times are rounded: layers that overlap by no more than this are seen one after the other (s). */
const ROUNDING = 2e-3;

/** Where another layer on a track is, seen from this one: before it (-1), after it (1), or in the way (0). */
function sideOf(other: Layer, layer: Layer, timing: Timing): -1 | 0 | 1 {
  const [own, its] = [shownWith(layer, timing), shownWith(other, timing)];
  // What is cut away is nowhere in what comes out, but it has its time in the file.
  if (!isLong(own)) return endOf(other) <= startOf(layer) ? -1 : startOf(other) >= endOf(layer) ? 1 : 0;
  // What starts with the recording, wherever that is cut, can't come after anything.
  if (layer.start !== undefined && its.end <= own.start + ROUNDING) return -1;
  return other.start !== undefined && its.start >= own.end - ROUNDING ? 1 : 0;
}

const startOf = ({ start = 0 }: Layer) => start;
const endOf = ({ end = Infinity }: Layer) => end;

/**
 * Puts a layer on a track, or back on its own after its times have changed. Where another one is seen at that time, it gets a
 * new track right in front of that one: nothing is covered or lost. That is called `fresh`, unless it was alone on its own,
 * which then goes with it.
 */
export function withLayer(layers: readonly Layer[], layer: Layer, target: Target, timing: Timing, fresh: string): Layer[] {
  const tracks = tracksOf(layers.filter(({ id }) => id !== layer.id));
  const wanted = "track" in target ? target.track : target.above;
  const at = tracks.findIndex(({ id }) => id === wanted);
  const there = "track" in target && at >= 0 ? tracks[at].layers : [];
  const on = (side: -1 | 0 | 1) => there.filter((other) => sideOf(other, layer, timing) === side);
  const inTheWay = on(0);
  const isFree = there.length > 0 && there[0].kind !== "recording" && (inTheWay.length === 0 || (isThere(layer, timing) && !inTheWay.some((other) => isThere(other, timing))));
  if (isFree) {
    const placed = trackOf(layer) === wanted ? layer : { ...layer, track: tracks[at].id };
    // What is cut away can't be seen, so it's that which makes room. It comes back in front.
    const away = inTheWay.map((other) => ({ ...other, track: fresh }));
    return [...tracks.slice(0, at), { layers: [...inOrder(on(-1), placed, on(1), timing), ...away] }, ...tracks.slice(at + 1)].flatMap(({ layers }) => layers);
  }
  // Alone on its track, it stays where that is, or comes in front of all if it's new.
  const was = layers.findIndex(({ id }) => id === layer.id);
  const gap = at >= 0 ? at + 1 : wanted === null ? 0 : was < 0 ? tracks.length : tracksOf(layers.slice(0, was)).length;
  const isTaken = tracks.some(({ id }) => id === trackOf(layer));
  return [...tracks.slice(0, gap), { layers: [isTaken ? { ...layer, track: fresh } : layer] }, ...tracks.slice(gap)].flatMap(({ layers }) => layers);
}

/**
 * A layer between others on a track. None lasts longer than until the next one starts, in times of the file: so they never
 * overlap, however the recording is cut later.
 */
function inOrder(before: Layer[], layer: Layer, after: Layer[], timing: Timing): Layer[] {
  const last = before.at(-1);
  // Where the two only overlap in what is cut away, the later one starts a little later there.
  const isAway = last?.end !== undefined && shownAt(last.end, timing) <= shownWith(layer, timing).start + ROUNDING;
  const start = isAway && last?.end !== undefined && startOf(layer) < last.end ? last.end : layer.start;
  const placed = until(start === layer.start ? layer : { ...layer, start }, after.at(0));
  return [...before.slice(0, -1), ...(last ? [until(last, placed)] : []), placed, ...after];
}

/** A layer that lasts no longer than until another one starts. */
function until(layer: Layer, next: Layer | undefined): Layer {
  if (next?.start === undefined || (layer.end !== undefined && layer.end <= next.start)) return layer;
  return { ...layer, end: next.start };
}

/** Moves a whole track; `to`: how many others are behind it then. */
export function withTrackAt(layers: readonly Layer[], track: string, to: number): Layer[] {
  const tracks = tracksOf(layers);
  const moved = tracks.filter(({ id }) => id === track);
  const others = tracks.filter(({ id }) => id !== track);
  return [...others.slice(0, to), ...moved, ...others.slice(to)].flatMap(({ layers }) => layers);
}

/** How far a layer can be stretched: up to those next to it on its track, and as far as its video goes. */
function limitsOf(layers: readonly Layer[], layer: Layer, timing: Timing): Stretch {
  const { start, end } = shownWith(layer, timing);
  const others = layers.filter((other) => other.id !== layer.id && trackOf(other) === trackOf(layer)).map((other) => shownWith(other, timing)).filter(isLong);
  const { duration = 0, from = 0 } = layer;
  const own = playsOnce(layer) ? { start: start - from, end: start - from + duration } : { start: 0, end: timing.length };
  return {
    start: Math.max(0, own.start, ...others.filter((other) => other.end <= start + ROUNDING).map((other) => other.end)),
    end: Math.min(timing.length, own.end, ...others.filter((other) => other.start >= end - ROUNDING).map((other) => other.start)),
  };
}

/**
 * A layer that is moved on the timeline by this much (0), or stretched by its start (-1) or its end (1). It settles on
 * `edges` within `near`. What its video shows stays at the same time when it's stretched, and goes with it when it's moved.
 */
export function slid(layers: readonly Layer[], layer: Layer, side: -1 | 0 | 1, by: number, timing: Timing, edges: readonly number[] = [], near = 0): Layer {
  const shown = shownWith(layer, timing);
  // What is cut away can't be taken.
  if (!isLong(shown)) return layer;
  // A video that is over by itself stays as long as it is, also where the recording ends before: so it can go as far as that.
  const isFree = side === 0 && layer.end === undefined && playsOnce(layer);
  const was = { start: shown.start, end: isFree ? shown.end : Math.min(timing.length, shown.end) };
  const limits = side !== 0 ? limitsOf(layers, layer, timing) : { start: 0, end: isFree ? timing.length - SHORTEST + was.end - was.start : timing.length };
  const next = movedBar(was, side, by, limits, edges, near);
  if (next.start === was.start && next.end === was.end) return layer;
  const [start, end] = [inFile(timing, next.start), inFile(timing, next.end)];
  if (side > 0) return { ...layer, end };
  if (side === 0) return { ...layer, start, ...(!isFree && { end }) };
  if (layer.duration === undefined) return { ...layer, start };
  return { ...layer, start, from: positionAfter(layer, shownAt(start, timing) - was.start) };
}

/** Where a time of the file is in what comes out. */
const shownAt = (time: number, { clips }: Timing) => (clips ? fromFile(clips, time) : time);

/** Where a video is when it has gone on for so long (s), or back. */
function positionAfter({ duration = 0, loop, from = 0 }: Layer, by: number): number | undefined {
  const at = loop && duration > 0 ? (((from + by) % duration) + duration) % duration : Math.min(duration, Math.max(0, from + by));
  const position = toMs(at);
  return position > 0 && !(loop && position >= duration) ? position : undefined;
}

/** Whether a layer is seen on both sides of a time, so that it can be split there. */
export function isSplitAt(layer: Layer, time: number, timing: Timing): boolean {
  const { start, end } = shownWith(layer, timing);
  return time - start >= SHORTEST && Math.min(timing.length, end) - time >= SHORTEST;
}

/** Splits a layer in two at a time. The second one is called `id`. null: it isn't seen on both sides of that. */
export function splitLayer(layers: readonly Layer[], layer: Layer, time: number, timing: Timing, id: string): Layer[] | null {
  if (!isSplitAt(layer, time, timing)) return null;
  const shown = shownWith(layer, timing);
  const at = inFile(timing, time);
  const from = layer.duration === undefined ? undefined : toMs(positionIn(layer, shownAt(at, timing) - shown.start));
  const second: Layer = { ...layer, id, track: trackOf(layer), start: at, ...(from !== undefined && { from }) };
  return layers.flatMap((other) => (other.id === layer.id ? [{ ...layer, end: at }, second] : other));
}
