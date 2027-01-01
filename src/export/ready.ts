import { layOutText } from "../app/layout.tsx";
import { loadImage } from "../media/added.ts";
import { type Lettering, styleOf } from "../scene/lettering.ts";
import { cornerOf, type Layer, rectOf } from "../scene/scene.ts";
import { paintShade, type Shade } from "../scene/shade.ts";
import type { Frame } from "./ass.ts";
import type { ReadyLayer, ReadyScene, Scene, SeenLayer } from "./compose.ts";
import { castShadow, cueBounds, drawSubtitle } from "./draw.ts";

// Draws what doesn't move in a saved video, once: images, shades and texts. The page itself does that, as it can read every
// image that it shows, and has the fonts.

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

/** A text as it's laid out in the preview. */
async function written(layer: Layer & { text: Lettering }, frame: Frame): Promise<ReadyLayer["image"]> {
  const style = styleOf(layer);
  const placed = await layOutText(layer, frame);
  const { x, y, width, height } = cueBounds(placed, style, frame);
  if (width <= 0 || height <= 0) return;
  const letters = canvasFor(width, height);
  letters.ctx.translate(-x, -y);
  drawSubtitle(letters.ctx, placed, { ...style, shadow: 0 }, frame, -1);
  // The shadow is that of all letters together: otherwise it would fall on those before it, where they are close.
  const { canvas, ctx } = canvasFor(width, height);
  if (!style.box) castShadow(ctx, style, frame);
  ctx.drawImage(letters.canvas, 0, 0);
  return { bitmap: await createImageBitmap(canvas), x, y };
}

/** Draws what doesn't move of a layer; none: it moves, or there is nothing to be seen of it. */
async function still(placed: ReadyLayer, frame: Frame): Promise<ReadyLayer["image"]> {
  const { layer } = placed;
  if (layer.shade) return await shaded(layer.shade, frame);
  if (layer.text) return await written({ ...layer, text: layer.text }, frame);
  // Images that can't be read any more are left out.
  return layer.kind === "image" ? await drawn(placed, frame).catch(() => undefined) : undefined;
}

/** Places the layers in the frame, and draws what doesn't move. What was split still looks the same, so that is drawn once. */
export async function readyScene({ background, layers }: Scene, frame: Frame): Promise<ReadyScene> {
  const ready: ReadyLayer[] = [];
  const images = new Map<string, ReadyLayer["image"]>();
  for (const layer of layers) {
    const placed = placeIn(layer, frame);
    const { kind, file, shade, text, x, y } = layer;
    if (kind === "recording" || kind === "video") {
      ready.push(placed);
      continue;
    }
    const look = JSON.stringify([kind, file, shade, text, x, y, placed.rect, placed.corner]);
    if (!images.has(look)) images.set(look, await still(placed, frame));
    const image = images.get(look);
    // What was drawn already takes the place of the file.
    if (image) ready.push({ ...placed, layer: { ...layer, blob: undefined }, image });
  }
  return { background, layers: ready };
}
