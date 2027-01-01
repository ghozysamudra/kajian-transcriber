import type { Canvas2D } from "../export/draw.ts";

// Images and videos that are put on the picture: what they are, and in a form that every part of the app can show.

/** Why a file can't be added: it can't be read here, or has no picture. */
export class AddError extends Error {
  readonly reason: "image" | "video" | "sound";
  constructor(reason: AddError["reason"]) {
    super(reason);
    this.reason = reason;
  }
}

export interface AddedImage {
  blob: Blob;
  width: number;
  height: number;
  /** Something behind it can be seen, as with a logo. */
  clear: boolean;
  /** It moves, but only its first picture is used. */
  moved: boolean;
}

export interface AddedVideo {
  blob: Blob;
  width: number;
  height: number;
  /** Seconds. */
  duration: number;
  /** It can be heard. */
  sound: boolean;
}

/** Larger ones are made smaller: some phones can't draw them, and no video shows that much (px). */
const LARGEST = 4096;
/** How large an image is drawn that has no size of its own (px). */
const DRAWN = 2048;

/** GIF, and WebP or PNG with more than one picture, by how they begin. */
const MOVING = /^GIF8|^RIFF....WEBP.*ANIM|^.PNG.*acTL/s;

export async function loadImage(blob: Blob): Promise<HTMLImageElement> {
  const image = new Image();
  const url = URL.createObjectURL(blob);
  try {
    image.src = url;
    await image.decode();
    return image;
  } catch {
    throw new AddError("image");
  } finally {
    // What is decoded stays.
    URL.revokeObjectURL(url);
  }
}

/** A drawing (SVG) as large as it has to be: some browsers don't know how large one is that only says its proportions. */
async function sized(file: Blob): Promise<Blob> {
  const root = new DOMParser().parseFromString(await file.text(), "image/svg+xml").documentElement;
  if (root.nodeName !== "svg") throw new AddError("image");
  const own = ["width", "height"].map((side) => (/^[\d.]+(px)?$/.test(root.getAttribute(side) ?? "") ? Number.parseFloat(root.getAttribute(side) ?? "") : 0));
  const box = (root.getAttribute("viewBox") ?? "").split(/[\s,]+/).map(Number);
  const [width, height] = box.length === 4 && box[2] > 0 && box[3] > 0 ? [box[2], box[3]] : own[0] > 0 && own[1] > 0 ? own : [1, 1];
  if (box.length !== 4 && own[0] > 0 && own[1] > 0) root.setAttribute("viewBox", `0 0 ${own[0]} ${own[1]}`);
  const scale = DRAWN / Math.max(width, height);
  root.setAttribute("width", String(Math.round(width * scale)));
  root.setAttribute("height", String(Math.round(height * scale)));
  return new Blob([new XMLSerializer().serializeToString(root)], { type: "image/svg+xml" });
}

function drawn(image: HTMLImageElement, width: number, height: number) {
  const canvas = document.createElement("canvas");
  Object.assign(canvas, { width, height });
  const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(image, 0, 0, width, height);
  return { canvas, ctx: ctx as Canvas2D & CanvasRenderingContext2D };
}

/** Whether something behind an image can be seen. */
function isClear(image: HTMLImageElement): boolean {
  const { data } = drawn(image, 64, 64).ctx.getImageData(0, 0, 64, 64);
  return data.some((value, i) => i % 4 === 3 && value < 200);
}

/** Reads an image as the browser shows it. Drawings, moving ones and very large ones are drawn anew. */
export async function readImage(file: File): Promise<AddedImage> {
  const start = new TextDecoder("latin1").decode(await file.slice(0, 4096).arrayBuffer());
  const isDrawing = file.type === "image/svg+xml" || /\.svg$/i.test(file.name);
  const moved = MOVING.test(start);
  const image = await loadImage(isDrawing ? await sized(file) : file);
  const [own, large] = [Math.max(image.naturalWidth, image.naturalHeight), isDrawing ? DRAWN : LARGEST];
  if (own === 0) throw new AddError("image");
  const scale = Math.min(1, large / own);
  const [width, height] = [image.naturalWidth, image.naturalHeight].map((side) => Math.max(1, Math.round(side * scale)));
  const isPhoto = /^image\/jpe?g$/.test(file.type);
  const clear = !isPhoto && isClear(image);
  if (!isDrawing && !moved && scale === 1) return { blob: file, width, height, clear, moved };
  const { canvas } = drawn(image, width, height);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, isPhoto ? "image/jpeg" : "image/png", 0.92));
  if (!blob) throw new AddError("image");
  return { blob, width, height, clear, moved };
}

/** A browser that hasn't read the beginning of a video by then doesn't say that it can't (ms). */
const PATIENCE = 15_000;

/** How large a video is, as the browser shows it. */
async function measure(file: Blob): Promise<{ width: number; height: number; duration: number }> {
  const video = document.createElement("video");
  const url = URL.createObjectURL(file);
  try {
    await new Promise<void>((resolve, reject) => {
      video.onloadedmetadata = () => resolve();
      const fail = () => reject(new AddError("video"));
      video.onerror = fail;
      setTimeout(fail, PATIENCE);
      video.preload = "metadata";
      video.muted = true;
      video.src = url;
    });
    return { width: video.videoWidth, height: video.videoHeight, duration: video.duration };
  } finally {
    video.removeAttribute("src");
    video.load();
    URL.revokeObjectURL(url);
  }
}

/** Reads a video that this browser can both play and save. */
export async function readVideo(file: File): Promise<AddedVideo> {
  const shown = await measure(file);
  if (!shown.width || !shown.height) throw new AddError("sound");
  const { probe } = await import("../export/footage.ts");
  const found = await probe(file);
  if (!found) throw new AddError("video");
  return { blob: file, ...shown, ...found };
}
