import type { Frame, Rect } from "../export/ass.ts";
import { type Clip, fromFile } from "../pipeline/clips.ts";
import type { Stretch } from "../pipeline/types.ts";
import { ANCHORS } from "../style/style.ts";
import type { Lettering } from "./lettering.ts";
import type { Shade } from "./shade.ts";

// What is on the picture besides the subtitles: a background, and on it any number of layers, one in front of the other.
// Each is an image, a video, the picture of the recording itself, a text, or a shade that makes text easier to read. All
// lengths are relative, so that the same layers fit a frame of any size, in the preview as in a saved video.

export interface Layer {
  id: string;
  kind: "recording" | "image" | "video" | "shade" | "text";
  /** That of its file; others have none. */
  name: string;
  /** What its file is kept as; that of the recording isn't. */
  file?: string;
  /** A shade is over all of the frame, so nothing that follows about size, place and corners applies to it. */
  shade?: Shade;
  /**
   * What a text says and how it looks. How large it is follows from that, so its `width` and `height` are only known once
   * it's on the page (in percent of the frame's shorter side), and the corners and `scale` don't apply to it.
   */
  text?: Lettering;
  /** The size of its picture (px). */
  width: number;
  height: number;
  /**
   * Where its middle is in the frame (%). Of a text, `x` is where the side is that its lines are aligned to, and like a
   * subtitle it touches the edges when `y` is 0 and 100: it stays in the frame, however long it gets.
   */
  x: number;
  y: number;
  /** How large it is: at 1, all of it just fits into the frame. */
  scale: number;
  /** It is as large as it has to be to cover the frame, whatever `scale` says. */
  fill?: boolean;
  /** From 0 to 1. */
  opacity: number;
  /** How round its corners are: at 1, a square is a circle. */
  radius: number;
  hidden?: boolean;
  /** Which track of the timeline it's on, see tracks.ts. Those from before there were tracks have none. */
  track?: string;
  /** When it's seen, in times of the file: so it stays with what is said when the recording is cut. None: all the time. */
  start?: number;
  end?: number;
  /** Of a video: how long its file is (s), whether it starts again when it's over, and how loud it is, from 0 to 1. */
  duration?: number;
  loop?: boolean;
  volume?: number;
  /** Of a video: where in its file it starts (s). One that starts again does so at the beginning of the file. */
  from?: number;
}

const limit = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

/** How much larger than fitting into the frame a layer has to be to cover it. */
const coverOf = ({ width, height }: Pick<Layer, "width" | "height">, frame: Frame) => {
  const [across, down] = [frame.width / width, frame.height / height];
  return Math.max(across, down) / Math.min(across, down);
};

/** How large a layer is now, as `scale` would say it. */
export const scaleOf = (layer: Layer, frame: Frame) => (layer.fill ? coverOf(layer, frame) : layer.scale);

/** Where a layer is in the frame. One that covers it leaves no side of it free. */
export function rectOf(layer: Layer, frame: Frame): Rect {
  if (layer.shade) return { x: 0, y: 0, width: frame.width, height: frame.height };
  if (layer.text) {
    const unit = Math.min(frame.width, frame.height) / 100;
    const [width, height] = [layer.width * unit, layer.height * unit];
    const x = (layer.x / 100) * frame.width - ANCHORS[layer.text.align] * width;
    return { x: Math.max(0, Math.min(frame.width - width, x)), y: ((frame.height - height) * layer.y) / 100, width, height };
  }
  const size = Math.min(frame.width / layer.width, frame.height / layer.height) * scaleOf(layer, frame);
  const [width, height] = [layer.width * size, layer.height * size];
  let [x, y] = [(layer.x / 100) * frame.width, (layer.y / 100) * frame.height];
  if (layer.fill) {
    x = limit(x, frame.width - width / 2, width / 2);
    y = limit(y, frame.height - height / 2, height / 2);
  }
  return { x: x - width / 2, y: y - height / 2, width, height };
}

/** How far the corners of a layer are cut, in the unit of its sides. */
export const cornerOf = ({ radius }: Pick<Layer, "radius">, { width, height }: Rect) => (radius * Math.min(width, height)) / 2;

/** A layer is meant to last when it ends this close to the end of the recording, past which players can stop (s). */
const AT_THE_END = 0.05;

/** When a layer is seen, in times of what comes out. A video that doesn't start again is gone when it's over. */
export function shownOf({ start, end, duration, loop, from = 0 }: Pick<Layer, "start" | "end" | "duration" | "loop" | "from">, clips: readonly Clip[] | undefined, length: number): Stretch {
  const placed = (time: number) => (clips ? fromFile(clips, time) : time);
  const first = start === undefined ? 0 : placed(start);
  // What it was seen with is cut away at the end: it isn't seen where the player stops either.
  if (start !== undefined && length > 0 && first >= length - AT_THE_END) return { start: first, end: first };
  const last = end === undefined || placed(end) >= length - AT_THE_END ? Infinity : placed(end);
  return { start: first, end: duration !== undefined && !loop ? Math.min(last, first + duration - from) : last };
}

export const isSeen = ({ start, end }: Stretch, time: number) => time >= start && time < end;

/** Where a video is in its file after the layer has been seen for this long (s). */
export function positionIn({ duration, loop, from = 0 }: Pick<Layer, "duration" | "loop" | "from">, since: number): number {
  const at = from + Math.max(0, since);
  return loop && duration ? at % duration : at;
}
