import type { StreamTargetChunk } from "mediabunny";
import type { Effect } from "../media/effect.ts";
import type { Cue } from "../pipeline/cues.ts";
import type { Stretch, Word } from "../pipeline/types.ts";
import { arabicFont, latinFont, nearestWeight } from "../style/fonts.ts";
import type { SubtitleStyle } from "../style/style.ts";
import type { Frame, Placed } from "./ass.ts";
import type { ReadyScene } from "./compose.ts";
import { runVideoEncode, type VideoExportProgress, type VideoExportQuality } from "./video-core.ts";

export interface SerializedFontFace {
  family: string;
  source: string;
  descriptors: FontFaceDescriptors;
}

export interface SaveFileHandleLike {
  createWritable: () => Promise<WritableStream<StreamTargetChunk> & { abort?: () => Promise<void> }>;
}

export type VideoWorkerRequest =
  | {
      type: "start";
      file: Blob;
      words: Word[];
      cues: Cue[];
      placed: Placed[];
      style: SubtitleStyle;
      frame: Frame;
      from: number;
      to: number;
      parts: Stretch[];
      quality: VideoExportQuality;
      maxFrameRate?: number;
      scene?: ReadyScene;
      effect?: Effect;
      fonts: SerializedFontFace[];
      latinSample: string;
      arabicSample: string;
      fileHandle?: SaveFileHandleLike;
      room?: number;
    }
  | { type: "cancel" };

export type VideoWorkerReply =
  | { type: "progress"; progress: VideoExportProgress }
  | { type: "done"; buffer: ArrayBuffer | null }
  | { type: "fallback"; reason: string }
  | { type: "error"; message: string; aborted: boolean };

const post = (reply: VideoWorkerReply, transfer: Transferable[] = []) => postMessage(reply, { transfer });

let controller: AbortController | null = null;

async function loadWorkerFonts(
  fonts: SerializedFontFace[],
  style: SubtitleStyle,
  latinSample: string,
  arabicSample: string,
): Promise<boolean> {
  const fontSet = (self as unknown as { fonts?: FontFaceSet }).fonts;
  if (!fontSet || typeof FontFace === "undefined") return false;
  for (const f of fonts) {
    const face = new FontFace(f.family, f.source, f.descriptors);
    fontSet.add(face);
  }
  const latin = latinFont(style.font);
  const arabic = arabicFont(style.arabicFont);
  await Promise.all([
    fontSet.load(`${nearestWeight(latin, style.weight)} 20px "${latin.css}"`, `A0${latinSample}`),
    ...(style.secondBelowItalic ? [fontSet.load(`italic ${nearestWeight(latin, style.weight)} 20px "${latin.css}"`, `A0${latinSample}`)] : []),
    fontSet.load(`${nearestWeight(arabic, style.weight)} 20px "${arabic.css}"`, `ب0${arabicSample}`),
  ]);
  return true;
}

addEventListener("message", async ({ data }: MessageEvent<VideoWorkerRequest>) => {
  if (data.type === "cancel") {
    controller?.abort();
    return;
  }

  if (typeof OffscreenCanvas === "undefined" || typeof VideoEncoder === "undefined") {
    post({ type: "fallback", reason: "Worker lacks OffscreenCanvas or VideoEncoder" });
    return;
  }

  controller = new AbortController();
  const { signal } = controller;

  let writable: (WritableStream<StreamTargetChunk> & { abort?: () => Promise<void> }) | undefined;
  let openedWritable = false;

  try {
    const fontsOk = await loadWorkerFonts(data.fonts, data.style, data.latinSample, data.arabicSample);
    if (!fontsOk) {
      post({ type: "fallback", reason: "Worker lacks FontFaceSet" });
      return;
    }

    if (data.fileHandle) {
      if (typeof data.fileHandle.createWritable !== "function") {
        post({ type: "fallback", reason: "FileSystemFileHandle.createWritable unavailable in worker" });
        return;
      }
      try {
        writable = await data.fileHandle.createWritable();
        openedWritable = true;
      } catch {
        post({ type: "fallback", reason: "Could not open file handle in worker" });
        return;
      }
    }

    signal.throwIfAborted();

    const buffer = await runVideoEncode({
      file: data.file,
      words: data.words,
      cues: data.cues,
      placed: data.placed,
      style: data.style,
      frame: data.frame,
      from: data.from,
      to: data.to,
      parts: data.parts,
      quality: data.quality,
      maxFrameRate: data.maxFrameRate,
      scene: data.scene,
      effect: data.effect,
      writable,
      room: data.room,
      signal,
      onProgress: (progress) => post({ type: "progress", progress }),
      createCanvas: (width, height) => new OffscreenCanvas(width, height),
    });

    post({ type: "done", buffer }, buffer ? [buffer] : []);
  } catch (error) {
    if (openedWritable && writable && !writable.locked) {
      await writable.abort?.().catch(() => {});
    }
    const aborted = signal.aborted || (error instanceof DOMException && error.name === "AbortError");
    const message = error instanceof Error ? error.message : String(error);
    post({ type: "error", message, aborted });
  } finally {
    controller = null;
  }
});
