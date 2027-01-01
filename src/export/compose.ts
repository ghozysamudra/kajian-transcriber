import { type CanvasSource, type InputVideoTrack, type VideoSample, VideoSampleSink } from "mediabunny";
import { loadImage } from "../media/added.ts";
import { secondsOf } from "../pipeline/clips.ts";
import type { Stretch } from "../pipeline/types.ts";
import { type Background, paintBackground } from "../scene/background.ts";
import { cornerOf, isSeen, type Layer, positionIn, rectOf } from "../scene/scene.ts";
import { paintShade, type Shade } from "../scene/shade.ts";
import type { Frame, Rect } from "./ass.ts";
import { type Canvas2D, containRect, type ExportCanvas, type SubtitlePainter } from "./draw.ts";
import { Footage } from "./footage.ts";
import { BLINK, pacer, type Writer } from "./splice.ts";

// Draws the pictures of a saved video that has more on it than the recording and its subtitles, as the preview does in
// app/Layers.tsx. Images and shades are drawn once, images by the page itself: it reads all that it shows.

/** A layer that is seen, and when that is in what comes out. */
export type SeenLayer = Layer & { shown: Stretch; blob?: Blob };

export interface Scene {
  background: Background;
  /** From the back to the front. */
  layers: SeenLayer[];
}

/** A layer in a frame of a certain size. */
export interface ReadyLayer {
  layer: SeenLayer;
  /** On whole pixels: between them, its edges would be blurred. */
  rect: Rect;
  corner: number;
  /** An image or a shade as it's seen in the frame, and where that is. */
  image?: { bitmap: ImageBitmap; x: number; y: number };
}

export interface ReadyScene {
  background: Background;
  layers: ReadyLayer[];
}

/** Players and files round times (s). */
const ROUNDING = 1e-4;

function placeIn(layer: SeenLayer, frame: Frame): ReadyLayer {
  const { x, y, width, height } = rectOf(layer, frame);
  const [left, top] = [Math.round(x), Math.round(y)];
  const rect = { x: left, y: top, width: Math.max(1, Math.round(x + width) - left), height: Math.max(1, Math.round(y + height) - top) };
  return { layer, rect, corner: cornerOf(layer, rect) };
}

function canvasFor(width: number, height: number) {
  const canvas = document.createElement("canvas");
  Object.assign(canvas, { width, height });
  const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
  ctx.imageSmoothingQuality = "high";
  return { canvas, ctx };
}

/** An image as large as it is in the frame, without what is outside of it. */
async function drawn({ layer, rect, corner }: ReadyLayer, frame: Frame): Promise<ReadyLayer["image"]> {
  const [x, y] = [Math.max(0, rect.x), Math.max(0, rect.y)];
  const [width, height] = [Math.min(frame.width, rect.x + rect.width) - x, Math.min(frame.height, rect.y + rect.height) - y];
  if (!layer.blob || width <= 0 || height <= 0) return;
  const image = await loadImage(layer.blob);
  let [from, w, h]: [CanvasImageSource, number, number] = [image, image.naturalWidth, image.naturalHeight];
  // At once, some browsers would leave out most pixels of one that is much larger.
  while (w > 2 * rect.width && h > 2 * rect.height) {
    const half = canvasFor(Math.ceil(w / 2), Math.ceil(h / 2));
    half.ctx.drawImage(from, 0, 0, half.canvas.width, half.canvas.height);
    [from, w, h] = [half.canvas, half.canvas.width, half.canvas.height];
  }
  const { canvas, ctx } = canvasFor(width, height);
  ctx.beginPath();
  ctx.roundRect(rect.x - x, rect.y - y, rect.width, rect.height, corner);
  ctx.clip();
  ctx.drawImage(from, rect.x - x, rect.y - y, rect.width, rect.height);
  return { bitmap: await createImageBitmap(canvas), x, y };
}

async function shaded(shade: Shade, frame: Frame): Promise<ReadyLayer["image"]> {
  const { canvas, ctx } = canvasFor(frame.width, frame.height);
  paintShade(ctx, shade, frame);
  return { bitmap: await createImageBitmap(canvas), x: 0, y: 0 };
}

/** Places the layers in the frame, and draws what doesn't move. Images that can't be read any more are left out. */
export async function readyScene({ background, layers }: Scene, frame: Frame): Promise<ReadyScene> {
  const ready: ReadyLayer[] = [];
  for (const layer of layers) {
    const placed = placeIn(layer, frame);
    if (layer.shade) {
      ready.push({ ...placed, image: await shaded(layer.shade, frame) });
    } else if (layer.kind === "image") {
      const image = await drawn(placed, frame).catch(() => undefined);
      // What was drawn already takes the place of the file.
      if (image) ready.push({ ...placed, layer: { ...layer, blob: undefined }, image });
    } else {
      ready.push(placed);
    }
  }
  return { background, layers: ready };
}

/** All that is given to a worker and not copied. */
export const bitmapsOf = ({ layers }: ReadyScene) => layers.flatMap(({ image }) => image?.bitmap ?? []);

/** Draws a scene, one time after the other. */
export class Composer implements Disposable {
  /** When something moves that isn't the recording. */
  readonly moving: Stretch[];
  /** How many pictures a second that has. */
  readonly rate: number;
  private readonly scene: ReadyScene;
  private readonly frame: Frame;
  private readonly footage: Map<ReadyLayer, Footage>;
  /** What is at the back and stays as it is for a while: the background, and images and shades in front of it. */
  private readonly back: { canvas: ExportCanvas; ctx: Canvas2D; of: ReadyLayer[] | null };

  private constructor(scene: ReadyScene, frame: Frame, footage: Map<ReadyLayer, Footage>, canvas: ExportCanvas) {
    this.scene = scene;
    this.frame = frame;
    this.footage = footage;
    this.back = { canvas, ctx: canvas.getContext("2d", { alpha: false }) as Canvas2D, of: null };
    this.moving = [...footage.keys()].map(({ layer }) => layer.shown);
    this.rate = Math.max(1, ...[...footage.values()].map(({ rate }) => rate));
  }

  static async open(scene: ReadyScene, frame: Frame, createCanvas: (width: number, height: number) => ExportCanvas): Promise<Composer> {
    const footage = new Map<ReadyLayer, Footage>();
    for (const part of scene.layers) if (part.layer.kind === "video" && part.layer.blob) footage.set(part, await Footage.open(part.layer.blob));
    return new Composer(scene, frame, footage, createCanvas(frame.width, frame.height));
  }

  /** Draws all that is seen at a time of what comes out. `recording` is the picture of it at that time. */
  async draw(ctx: Canvas2D, time: number, recording: VideoSample | null) {
    const seen = this.scene.layers.filter(({ layer }) => isSeen(layer.shown, time));
    const pictures = await Promise.all(seen.map((part) => (part.layer.kind === "recording" ? recording : this.pictureOf(part, time))));
    // Most often that is the recording, with a few things in front of it.
    const cover = seen.findLastIndex((part, i) => this.isCover(part, pictures[i]));
    const moving = seen.findIndex(({ image }) => !image);
    const first = cover >= 0 ? cover : moving >= 0 ? moving : seen.length;
    if (cover < 0) {
      this.drawBack(seen.slice(0, first));
      ctx.drawImage(this.back.canvas, 0, 0);
    }
    seen.forEach((part, i) => i >= first && drawLayer(ctx, part, pictures[i] ?? null));
  }

  private async pictureOf(part: ReadyLayer, time: number): Promise<VideoSample | null> {
    const { layer } = part;
    const since = time - layer.shown.start;
    return (await this.footage.get(part)?.pictureAt(layer.loop ? positionIn(layer, since + ROUNDING) : since)) ?? null;
  }

  private isCover({ layer, rect, corner }: ReadyLayer, picture: VideoSample | null): boolean {
    if (!picture || layer.kind !== "recording" || layer.opacity < 1 || corner > 0) return false;
    const { width, height } = this.frame;
    if (rect.x > 0 || rect.y > 0 || rect.x + rect.width < width || rect.y + rect.height < height) return false;
    return !containRect(picture.displayWidth, picture.displayHeight, rect.width, rect.height).letterboxed;
  }

  private drawBack(layers: ReadyLayer[]) {
    const { ctx, of } = this.back;
    if (of?.length === layers.length && of.every((layer, i) => layer === layers[i])) return;
    this.back.of = layers;
    paintBackground(ctx, this.scene.background, this.frame);
    for (const layer of layers) drawLayer(ctx, layer, null);
  }

  [Symbol.dispose]() {
    for (const footage of this.footage.values()) footage[Symbol.dispose]();
    for (const bitmap of bitmapsOf(this.scene)) bitmap.close();
  }
}

function drawLayer(ctx: Canvas2D, { layer, rect, corner, image }: ReadyLayer, picture: VideoSample | null) {
  ctx.save();
  ctx.globalAlpha = layer.opacity;
  if (image) {
    ctx.drawImage(image.bitmap, image.x, image.y);
  } else if (picture) {
    if (corner > 0) {
      ctx.beginPath();
      ctx.roundRect(rect.x, rect.y, rect.width, rect.height, corner);
      ctx.clip();
    }
    const inside = containRect(picture.displayWidth, picture.displayHeight, rect.width, rect.height);
    picture.draw(ctx, rect.x + inside.x, rect.y + inside.y, inside.width, inside.height);
  }
  ctx.restore();
}

/** A recording with more pictures a second than this shows every change soon enough, and stays as even as it is. */
const FLUENT = 22;

/**
 * When other pictures are needed after the one at `from` and before `to`, while that of the recording stays the same:
 * where a video moves, as many a second as it has, and elsewhere at the `changes`.
 */
export function timesBetween(from: number, to: number, changes: readonly number[], moving: readonly Stretch[], rate: number): number[] {
  // No picture is seen for less than half as long as one of the videos.
  const least = 0.5 / Math.max(30, rate);
  const seen = moving.map(({ start, end }) => ({ start: Math.max(from, start), end: Math.min(to, end) })).filter(({ start, end }) => end > start);
  const even = seen.flatMap(({ start, end }) => Array.from({ length: Math.ceil((end - start) * rate - ROUNDING) }, (_, k) => start + k / rate));
  const other = (to - from) * FLUENT < 1 ? [] : changes.filter((time) => time > from && time < to && !seen.some(({ start, end }) => time >= start && time < end));
  const times: number[] = [];
  // A change comes a little later rather than not at all. Of two that are next to each other the later one counts, as that is what stays.
  for (const time of [...even.filter((time) => time - from >= least), ...other.map((time) => Math.max(time, from + least))].sort((a, b) => a - b)) {
    if (to - time < least) break;
    if (times.length > 0 && time - times[times.length - 1] < least) times.pop();
    times.push(time);
  }
  return times;
}

export interface Drawing {
  ctx: Canvas2D;
  composer: Composer;
  painter: SubtitlePainter;
  /** When what is saved starts, in times of what comes out (s). */
  from: number;
  /** When something changes that doesn't move, after `from`. */
  changes: readonly number[];
  /** No more pictures a second than this. */
  maxRate?: number;
}

/** Writes the pictures of a scene. `track` is the recording's, if its picture is seen; `parts` are those of it that are saved. */
export async function* writeScene(track: InputVideoTrack | null, parts: readonly Stretch[], out: CanvasSource, { ctx, composer, painter, from, changes, maxRate }: Drawing): Writer {
  const moving = composer.moving.map(({ start, end }) => ({ start: start - from, end: end - from }));
  const rate = Math.min(maxRate ?? 60, composer.rate);

  /** Draws what there is from one time to another, while the recording shows the same picture. */
  async function* hold(recording: VideoSample | null, start: number, end: number, isFirst: boolean): Writer {
    const times = [start, ...timesBetween(start, end, changes, moving, rate)];
    for (const [i, time] of times.entries()) {
      const next = times[i + 1] ?? end;
      await composer.draw(ctx, from + time, recording);
      painter.paint(ctx, from + time);
      await out.add(time, next - time, { keyFrame: isFirst && i === 0 });
      yield next;
    }
  }

  if (!track) return yield* hold(null, 0, secondsOf(parts), true);
  const sink = new VideoSampleSink(track);
  let at = 0;
  for (const { start, end } of parts) {
    const isDue = pacer(maxRate);
    let shown: VideoSample | null = null;
    let since = at;
    let isFirst = true;
    try {
      // The first one is what is seen at `start`, though it may have appeared earlier.
      for await (const sample of sink.samples(start, end)) {
        const into = Math.max(0, sample.timestamp - start);
        if (end - start - into < BLINK || !isDue(into)) {
          sample.close();
          continue;
        }
        if (shown && at + into - since >= BLINK) {
          yield* hold(shown, since, at + into, isFirst);
          [since, isFirst] = [at + into, false];
        }
        shown?.close();
        shown = sample;
      }
      at += end - start;
      if (at > since) yield* hold(shown, since, at, isFirst);
    } finally {
      shown?.close();
    }
  }
}
