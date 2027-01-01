import type { Frame, Rect } from "../export/ass.ts";
import { ANCHORS, pixelsOf, sizeOf } from "../style/style.ts";
import { LETTER_SIZES, type Lettering, WIDEST } from "./lettering.ts";
import { type Layer, rectOf, scaleOf } from "./scene.ts";

// Where a layer goes when it's dragged, by itself, by one of its corners or, if it's a text, by one of its sides. Lengths
// are those of the frame on the screen.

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

/** What share of its room is before something (%). Where it has none, it makes no difference. */
function shareOf(start: number, size: number, frame: number): number {
  const room = frame - size;
  return Math.abs(room) < frame / 1000 ? 50 : rounded(limit((start / room) * 100, 0, 100));
}

/** What `x` and `y` are of a layer that is there. A text goes no further than to the edges. */
function placeAt(layer: Layer, frame: Frame, rect: Rect): Place {
  if (layer.text) {
    const held = limit(rect.x, 0, frame.width - rect.width) + ANCHORS[layer.text.align] * rect.width;
    return { x: rounded((held / frame.width) * 100), y: shareOf(rect.y, rect.height, frame.height) };
  }
  const [x, y] = middleOf(rect);
  return { x: rounded((x / frame.width) * 100), y: rounded((y / frame.height) * 100) };
}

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
  const place = placeAt(layer, frame, { ...rect, x: across.at - rect.width / 2, y: down.at - rect.height / 2 });
  // One that covers the frame goes no further than it can without leaving a side free.
  if (layer.fill) return { ...placeAt(layer, frame, rectOf({ ...layer, ...place }, frame)), guides: { x: false, y: false } };
  return { ...place, guides: { x: across.centered, y: down.centered } };
}

export const withinScales = (scale: number) => limit(scale, SCALES.min, SCALES.max);

/** Makes a layer larger or smaller by a corner. The one opposite stays where it is. */
export function resized(layer: Layer, frame: Frame, [right, down]: readonly [Side, Side], dx: number, dy: number): Partial<Layer> {
  const rect = rectOf(layer, frame);
  const diagonal = Math.hypot(rect.width, rect.height);
  // How far the corner was dragged along the line between the two.
  const along = (dx * right * rect.width + dy * down * rect.height) / diagonal;
  const wanted = Math.max(0, 1 + along / diagonal);
  const spread = (width: number, height: number): Rect => ({
    x: right > 0 ? rect.x : rect.x + rect.width - width,
    y: down > 0 ? rect.y : rect.y + rect.height - height,
    width,
    height,
  });
  if (layer.text) {
    const { text } = layer;
    const size = sizeOf(limit(Math.round(pixelsOf(text.size) * wanted), LETTER_SIZES.min, LETTER_SIZES.max));
    const grown = size / text.size;
    // What doesn't fit next to each other any more goes on in another line.
    const width = Math.min(rect.width * grown, text.width === null ? (frame.width * WIDEST) / 100 : frame.width);
    const height = (rect.height * grown * (rect.width * grown)) / width;
    return { ...placeAt(layer, frame, spread(width, height)), text: { ...text, size, ...(text.width !== null && { width: rounded((width / frame.width) * 100) }) } };
  }
  const was = scaleOf(layer, frame);
  const scale = withinScales(was * wanted);
  return { ...placeAt(layer, frame, spread((rect.width * scale) / was, (rect.height * scale) / was)), scale: Math.round(scale * 1e4) / 1e4, fill: undefined };
}

/** A text is never narrower than this next to the frame. */
const NARROWEST = 0.05;

/** Makes a text wider or narrower by a side, and what it says ends its lines there. The other side stays where it is. */
export function widened(layer: Layer, text: Lettering, frame: Frame, side: Side, dx: number): Partial<Layer> {
  const rect = rectOf(layer, frame);
  const end = rect.x + rect.width;
  const width = limit(rect.width + dx * side, frame.width * NARROWEST, side > 0 ? frame.width - rect.x : end);
  const { x } = placeAt(layer, frame, { ...rect, x: side > 0 ? rect.x : end - width, width });
  return { x, text: { ...text, width: rounded((width / frame.width) * 100) } };
}

/** Aligns the lines of a text to another side. The text itself stays where it is. */
export function aligned(layer: Layer, text: Lettering, frame: Frame, align: Lettering["align"]): Partial<Layer> {
  const turned = { ...text, align };
  return { x: placeAt({ ...layer, text: turned }, frame, rectOf(layer, frame)).x, text: turned };
}

/** Between a layer and the edges of the frame, when it's put in a corner (share of the frame's shorter side). */
const MARGIN = 0.04;

/** Puts a layer at a side of the frame, in a corner or in the middle: each of -1, 0 and 1. */
export function placedAt(layer: Layer, frame: Frame, column: -1 | 0 | 1, row: -1 | 0 | 1): Place {
  const { width, height } = rectOf(layer, frame);
  const margin = MARGIN * Math.min(frame.width, frame.height);
  const startAt = (side: number, size: number, whole: number) => {
    const free = whole - size;
    return (free + side * (free > 0 ? Math.max(0, free - 2 * margin) : free)) / 2;
  };
  return placeAt(layer, frame, { x: startAt(column, width, frame.width), y: startAt(row, height, frame.height), width, height });
}

/** Whether a layer is where `placedAt` would put it. Where it has no room to either side, it's in the middle. */
export function isPlacedAt(layer: Layer, frame: Frame, column: -1 | 0 | 1, row: -1 | 0 | 1): boolean {
  const [there, middle] = [placedAt(layer, frame, column, row), placedAt(layer, frame, 0, 0)];
  const isSame = (a: number, b: number) => Math.abs(a - b) < 0.5;
  const isOne = (side: number, own: number, at: number, center: number) => isSame(own, at) && (side === 0 || !isSame(at, center));
  return isOne(column, layer.x, there.x, middle.x) && isOne(row, layer.y, there.y, middle.y);
}
