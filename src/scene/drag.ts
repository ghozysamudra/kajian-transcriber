import type { Frame, Rect } from "../export/ass.ts";
import { type Layer, rectOf, scaleOf } from "./scene.ts";

// Where a layer goes when it's dragged, by itself or by one of its corners. Lengths are those of the frame on the screen.

export type Place = Pick<Layer, "x" | "y">;
/** Which side a corner is on: -1 is left or top, 1 right or bottom. */
export type Side = -1 | 1;

/** A layer is never smaller than this next to the frame, and never larger. */
const SCALES = { min: 0.03, max: 10 };
/** So much of a layer stays in the frame that it can be taken again (share of the frame). */
const LEFT = 0.03;

const limit = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));
const rounded = (n: number) => Math.round(n * 100) / 100;

const middleOf = ({ x, y, width, height }: Rect) => [x + width / 2, y + height / 2] as const;

/** One side of moving: to the middle or an edge of the frame, if that is near. */
function settle(middle: number, size: number, frame: number, near: number): { at: number; centered: boolean } {
  const centered = Math.abs(middle - frame / 2) < near;
  const edge = [size / 2, frame - size / 2].find((at) => Math.abs(middle - at) < near);
  return { at: centered ? frame / 2 : (edge ?? limit(middle, frame * LEFT - size / 2, frame * (1 - LEFT) + size / 2)), centered };
}

/** Moves a layer from where it is. What comes near the middle or an edge of the frame goes there. */
export function dragged(layer: Layer, frame: Frame, dx: number, dy: number, near = 0): Place & { guides: { x: boolean; y: boolean } } {
  const rect = rectOf(layer, frame);
  const [x, y] = middleOf(rect);
  const [across, down] = [settle(x + dx, rect.width, frame.width, near), settle(y + dy, rect.height, frame.height, near)];
  const place = { x: rounded((across.at / frame.width) * 100), y: rounded((down.at / frame.height) * 100) };
  // One that covers the frame goes no further than it can without leaving a side free.
  const [left, top] = layer.fill ? middleOf(rectOf({ ...layer, ...place }, frame)) : [across.at, down.at];
  return {
    x: rounded((left / frame.width) * 100),
    y: rounded((top / frame.height) * 100),
    guides: { x: across.centered && !layer.fill, y: down.centered && !layer.fill },
  };
}

export const withinScales = (scale: number) => limit(scale, SCALES.min, SCALES.max);

/** Makes a layer larger or smaller by a corner. The one opposite stays where it is. */
export function resized(layer: Layer, frame: Frame, [right, down]: readonly [Side, Side], dx: number, dy: number): Place & Pick<Layer, "scale" | "fill"> {
  const rect = rectOf(layer, frame);
  const diagonal = Math.hypot(rect.width, rect.height);
  // How far the corner was dragged along the line between the two.
  const along = (dx * right * rect.width + dy * down * rect.height) / diagonal;
  const was = scaleOf(layer, frame);
  const scale = withinScales(was * Math.max(0, 1 + along / diagonal));
  const grown = scale / was - 1;
  const [x, y] = middleOf(rect);
  return {
    x: rounded(((x + (right * rect.width * grown) / 2) / frame.width) * 100),
    y: rounded(((y + (down * rect.height * grown) / 2) / frame.height) * 100),
    scale: Math.round(scale * 1e4) / 1e4,
    fill: undefined,
  };
}

/** Between a layer and the edges of the frame, when it's put in a corner (share of the frame's shorter side). */
const MARGIN = 0.04;

/** Puts a layer at a side of the frame, in a corner or in the middle: each of -1, 0 and 1. */
export function placedAt(layer: Layer, frame: Frame, column: -1 | 0 | 1, row: -1 | 0 | 1): Place {
  const { width, height } = rectOf(layer, frame);
  const margin = MARGIN * Math.min(frame.width, frame.height);
  const at = (side: number, size: number, whole: number) => {
    const free = whole - size;
    return ((whole + side * (free > 0 ? Math.max(0, free - 2 * margin) : free)) / 2 / whole) * 100;
  };
  return { x: rounded(at(column, width, frame.width)), y: rounded(at(row, height, frame.height)) };
}

/** Whether a layer is where `placedAt` would put it. Where it has no room to either side, it's in the middle. */
export function isPlacedAt(layer: Layer, frame: Frame, column: -1 | 0 | 1, row: -1 | 0 | 1): boolean {
  const [there, middle] = [placedAt(layer, frame, column, row), placedAt(layer, frame, 0, 0)];
  const isSame = (a: number, b: number) => Math.abs(a - b) < 0.5;
  const isOne = (side: number, own: number, at: number, center: number) => isSame(own, at) && (side === 0 || !isSame(at, center));
  return isOne(column, layer.x, there.x, middle.x) && isOne(row, layer.y, there.y, middle.y);
}
