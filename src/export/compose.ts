import { type CanvasSource, type InputVideoTrack, type VideoSample, VideoSampleSink } from "mediabunny";
import { secondsOf } from "../pipeline/clips.ts";
import type { Stretch } from "../pipeline/types.ts";
import { type Background, paintBackground } from "../scene/background.ts";
import { isSeen, type Layer, positionIn } from "../scene/scene.ts";
import type { Frame, Rect } from "./ass.ts";
import { type Canvas2D, containRect, type ExportCanvas, type SubtitlePainter } from "./draw.ts";
import { Footage } from "./footage.ts";
import { BLINK, pacer, type Writer } from "./splice.ts";

// Draws the pictures of a saved video that has more on it than the recording and its subtitles, as the preview does in
// app/Layers.tsx. What doesn't move is drawn before that, by the page: see ready.ts.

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
  /** An image, a shade or a text as it's seen in the frame, and where that is. */
  image?: { bitmap: ImageBitmap; x: number; y: number };
}

export interface ReadyScene {
  background: Background;
  layers: ReadyLayer[];
}

/** Players and files round times (s). */
const ROUNDING = 1e-4;

/** All that is given to a worker and not copied. Layers that look the same share one. */
export const bitmapsOf = ({ layers }: ReadyScene) => [...new Set(layers.flatMap(({ image }) => image?.bitmap ?? []))];

const isVideo = (part: ReadyLayer): part is ReadyLayer & { layer: { blob: Blob } } => part.layer.kind === "video" && part.layer.blob !== undefined;

/** Draws a scene, one time after the other. */
export class Composer implements Disposable {
  /** When something moves that isn't the recording. */
  readonly moving: Stretch[];
  /** How many pictures a second that has. */
  readonly rate: number;
  private readonly scene: ReadyScene;
  private readonly frame: Frame;
  /** The videos that are seen now. There can be many others, and every one that is open takes up memory. */
  private readonly footage = new Map<ReadyLayer, Footage>();
  /** What is at the back and stays as it is for a while: the background, and what doesn't move in front of it. */
  private readonly back: { canvas: ExportCanvas; ctx: Canvas2D; of: ReadyLayer[] | null };

  private constructor(scene: ReadyScene, frame: Frame, rate: number, canvas: ExportCanvas) {
    this.scene = scene;
    this.frame = frame;
    this.rate = rate;
    this.back = { canvas, ctx: canvas.getContext("2d", { alpha: false }) as Canvas2D, of: null };
    this.moving = scene.layers.filter(isVideo).map(({ layer }) => layer.shown);
  }

  static async open(scene: ReadyScene, frame: Frame, createCanvas: (width: number, height: number) => ExportCanvas): Promise<Composer> {
    let rate = 1;
    for (const blob of new Map(scene.layers.filter(isVideo).map(({ layer }) => [layer.file, layer.blob])).values()) {
      using footage = await Footage.open(blob);
      rate = Math.max(rate, footage.rate);
    }
    return new Composer(scene, frame, rate, createCanvas(frame.width, frame.height));
  }

  /** Opens the videos that are seen from now on, and closes those that are over. One that was split goes on with the same file, which is where it has to be. */
  private async goTo(seen: readonly ReadyLayer[]) {
    const over = [...this.footage.keys()].filter((part) => !seen.includes(part));
    for (const part of seen.filter(isVideo)) {
      if (this.footage.has(part)) continue;
      const at = over.findIndex(({ layer }) => layer.file === part.layer.file);
      const [before] = at < 0 ? [] : over.splice(at, 1);
      this.footage.set(part, (before && this.footage.get(before)) ?? (await Footage.open(part.layer.blob)));
      if (before) this.footage.delete(before);
    }
    for (const part of over) {
      this.footage.get(part)?.[Symbol.dispose]();
      this.footage.delete(part);
    }
  }

  /** Draws all that is seen at a time of what comes out. `recording` is the picture of it at that time. */
  async draw(ctx: Canvas2D, time: number, recording: VideoSample | null) {
    const seen = this.scene.layers.filter(({ layer }) => isSeen(layer.shown, time));
    await this.goTo(seen);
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
    return (await this.footage.get(part)?.pictureAt(positionIn(layer, layer.loop ? since + ROUNDING : since))) ?? null;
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
