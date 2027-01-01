import type { StreamTargetChunk } from "mediabunny";
import { layOut } from "../app/layout.tsx";
import type { Effect } from "../media/effect.ts";
import { type Clip, partsBetween } from "../pipeline/clips.ts";
import type { Cue } from "../pipeline/cues.ts";
import type { Stretch, Word } from "../pipeline/types.ts";
import type { FrameShape } from "../state/library.ts";
import { arabicFont, latinFont } from "../style/fonts.ts";
import type { SubtitleStyle } from "../style/style.ts";
import type { Frame, Placed } from "./ass.ts";
import { roomInMemory } from "./bitrate.ts";
import { bitmapsOf, type ReadyScene, type Scene } from "./compose.ts";
import { type ExportResolution, outputDimensions } from "./draw.ts";
import { readyScene } from "./ready.ts";
import { runVideoEncode, type VideoExportProgress, type VideoExportQuality } from "./video-core.ts";
import type { SaveFileHandleLike, SerializedFontFace, VideoWorkerReply, VideoWorkerRequest } from "./video.worker.ts";

export { rateIn } from "./footage.ts";
export { canEncode, type VideoExportProgress, type VideoExportQuality } from "./video-core.ts";
export type { SaveFileHandleLike } from "./video.worker.ts";

export interface VideoExportOptions {
  file: Blob;
  words: Word[];
  cues: Cue[];
  style: SubtitleStyle;
  /** The size of the recording's picture, unless it's put in a frame of another shape. */
  picture?: Frame;
  shape: FrameShape;
  /** What is on the picture, unless that is only the recording's or a dark frame. */
  scene?: Scene;
  /** What is done to the sound of the recording. */
  effect?: Effect;
  /** The parts of the file that are kept. */
  clips: readonly Clip[];
  /** How long they are together (s). */
  duration: number;
  resolution: ExportResolution;
  quality: VideoExportQuality;
  /** Optional frame rate cap in fps (e.g. 30 for faster export of 60 fps recordings). */
  maxFrameRate?: number;
  /** Optional clip range in seconds of the transcript timeline. */
  range?: { from: number; to: number };
  /** Preferred over `writable`: passed into the export worker so output streams straight to disk off the main thread. */
  fileHandle?: SaveFileHandleLike;
  /** When given (from `showSaveFilePicker`), writes straight to disk with low memory usage. */
  writable?: WritableStream<StreamTargetChunk>;
  signal: AbortSignal;
  onProgress: (progress: VideoExportProgress) => void;
}

/** Whether this browser can encode video locally with WebCodecs. */
export const canExportVideo = () => typeof VideoEncoder !== "undefined";

/** Collects `@font-face` rules for the active Latin and Arabic subtitle fonts so a Web Worker can load them into `self.fonts`. */
function collectFontFaces(style: SubtitleStyle): SerializedFontFace[] {
  if (typeof document === "undefined") return [];
  const latinCss = latinFont(style.font).css;
  const arabicCss = arabicFont(style.arabicFont).css;
  const wanted = new Set([latinCss, arabicCss]);
  const found = new Set<string>();
  const stripQuotes = (s: string) => s.trim().replace(/^['"]|['"]$/g, "");
  const out: SerializedFontFace[] = [];

  const scan = (sheet: CSSStyleSheet) => {
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch {
      return;
    }
    const base = sheet.href || document.baseURI;
    for (const rule of rules) {
      if (typeof CSSImportRule !== "undefined" && rule instanceof CSSImportRule && rule.styleSheet) {
        scan(rule.styleSheet);
        continue;
      }
      if (typeof CSSFontFaceRule === "undefined" || !(rule instanceof CSSFontFaceRule)) continue;
      const decl = rule.style;
      const family = stripQuotes(decl.getPropertyValue("font-family"));
      if (!wanted.has(family)) continue;
      const rawSrc = decl.getPropertyValue("src");
      if (!rawSrc) continue;
      found.add(family);
      // Resolve relative url(...) entries against the stylesheet base URL so they work inside a Worker.
      const source = rawSrc.replace(/url\(\s*(['"]?)([^)'"]+)\1\s*\)/g, (_m, _q, url: string) => {
        try {
          return `url("${new URL(url, base).href}")`;
        } catch {
          return `url("${url}")`;
        }
      });
      const descriptors: FontFaceDescriptors = {};
      const weight = decl.getPropertyValue("font-weight").trim();
      const fontStyle = decl.getPropertyValue("font-style").trim();
      const unicodeRange = decl.getPropertyValue("unicode-range").trim();
      const stretch = decl.getPropertyValue("font-stretch").trim();
      if (weight) descriptors.weight = weight;
      if (fontStyle) descriptors.style = fontStyle;
      if (unicodeRange) descriptors.unicodeRange = unicodeRange;
      if (stretch) descriptors.stretch = stretch;
      out.push({ family, source, descriptors });
    }
  };

  for (const sheet of document.styleSheets) scan(sheet);
  return found.has(latinCss) && found.has(arabicCss) ? out : [];
}

/** Runs video encoding in a dedicated Web Worker (`OffscreenCanvas`). Returns `undefined` if worker export should fall back to main thread. */
function encodeInWorker(params: {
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
  fileHandle?: SaveFileHandleLike;
  room: number;
  signal: AbortSignal;
  onProgress: (progress: VideoExportProgress) => void;
}): Promise<{ fallback: true } | { fallback: false; buffer: ArrayBuffer | null }> {
  const { file, words, cues, placed, style, frame, from, to, parts, quality, maxFrameRate, scene, effect, fonts, fileHandle, room, signal, onProgress } = params;
  const worker = new Worker(new URL("./video.worker.ts", import.meta.url), { type: "module", name: "video-export" });

  /** All that is drawn in a script: also the numbers of verses, and what stands below. */
  const letters = (wanted: boolean) => {
    const chars = new Set<string>();
    for (const { lines } of placed) for (const { words } of lines) for (const { text, arabic } of words) if (arabic === wanted) for (const ch of text) chars.add(ch);
    return [...chars].join("");
  };

  return new Promise((resolve, reject) => {
    const onAbort = () => {
      const cancel: VideoWorkerRequest = { type: "cancel" };
      worker.postMessage(cancel);
    };
    const cleanup = () => {
      signal.removeEventListener("abort", onAbort);
      worker.terminate();
    };
    if (signal.aborted) {
      cleanup();
      return reject(signal.reason ?? new DOMException("Aborted", "AbortError"));
    }
    signal.addEventListener("abort", onAbort, { once: true });

    worker.onmessage = ({ data }: MessageEvent<VideoWorkerReply>) => {
      if (data.type === "progress") {
        onProgress(data.progress);
      } else if (data.type === "done") {
        cleanup();
        resolve({ fallback: false, buffer: data.buffer });
      } else if (data.type === "fallback") {
        cleanup();
        resolve({ fallback: true });
      } else if (data.type === "error") {
        cleanup();
        reject(data.aborted ? (signal.reason ?? new DOMException("Aborted", "AbortError")) : new Error(data.message));
      }
    };
    worker.onerror = (event) => {
      cleanup();
      reject(new Error(event.message || "The video export worker stopped unexpectedly."));
    };

    const request: VideoWorkerRequest = {
      type: "start",
      file,
      words,
      cues,
      placed,
      style,
      frame,
      from,
      to,
      parts,
      quality,
      maxFrameRate,
      scene,
      effect,
      fonts,
      latinSample: letters(false),
      arabicSample: letters(true),
      fileHandle,
      room,
    };
    worker.postMessage(request, scene ? bitmapsOf(scene) : []);
  });
}

/**
 * Exports the recording as an MP4 with the styled subtitles burned in. Works for both video files and audio-only files
 * (rendered onto the chosen aspect ratio). Returns null when streamed to disk, or the MP4 Blob otherwise.
 */
export async function exportVideo(options: VideoExportOptions): Promise<Blob | null> {
  if (!canExportVideo()) {
    throw new Error("Video export needs a modern browser over HTTPS (Chrome, Edge, Safari 16.4+ or Firefox 130+).");
  }
  const { file, words, cues, style, picture, shape, scene, effect, clips, duration, resolution, quality, maxFrameRate, fileHandle, writable, signal, onProgress } = options;
  const from = Math.max(0, options.range?.from ?? 0);
  const to = Math.min(duration, options.range?.to ?? duration);
  if (to - from < 0.1) throw new Error("Choose a range of at least a tenth of a second.");
  const parts = partsBetween(clips, from, to);
  const room = roomInMemory();

  const frame = outputDimensions(picture, shape, resolution);
  const seen = scene && { ...scene, layers: scene.layers.filter(({ shown }) => Math.min(to, shown.end) > Math.max(from, shown.start)) };
  const activeCues = cues.filter((c) => c.end > from && c.start < to);

  onProgress({ phase: "layout", done: 0 });
  const placed = await layOut(words, activeCues, style, frame, {
    signal,
    onProgress: (done) => onProgress({ phase: "layout", done }),
  });
  signal.throwIfAborted();

  // Prefer encoding in a dedicated Web Worker with OffscreenCanvas so the UI stays responsive and avoids main-thread
  // contention. Fall back seamlessly to main-thread encoding if worker fonts or fileHandle aren't supported.
  const canUseWorker =
    typeof Worker !== "undefined" && typeof OffscreenCanvas !== "undefined" && typeof FontFace !== "undefined" && !writable;

  if (canUseWorker) {
    const fonts = collectFontFaces(style);
    if (fonts.length > 0) {
      const result = await encodeInWorker({
        file,
        words,
        cues: activeCues,
        placed,
        style,
        frame,
        from,
        to,
        parts,
        quality,
        maxFrameRate,
        scene: seen && (await readyScene(seen, frame)),
        effect,
        fonts,
        fileHandle,
        room,
        signal,
        onProgress,
      });
      if (!result.fallback) {
        signal.throwIfAborted();
        return result.buffer ? new Blob([result.buffer], { type: "video/mp4" }) : null;
      }
    }
  }

  let mainWritable = writable;
  let openedHere = false;
  if (!mainWritable && fileHandle) {
    mainWritable = await fileHandle.createWritable();
    openedHere = true;
  }

  try {
    const buffer = await runVideoEncode({
      file,
      words,
      cues: activeCues,
      placed,
      style,
      frame,
      from,
      to,
      parts,
      quality,
      maxFrameRate,
      // The worker, if there was one, has taken the images with it.
      scene: seen && (await readyScene(seen, frame)),
      effect,
      writable: mainWritable,
      room,
      signal,
      onProgress,
      createCanvas: (width, height) => {
        const el = document.createElement("canvas");
        el.width = width;
        el.height = height;
        return el;
      },
    });
    signal.throwIfAborted();
    return buffer ? new Blob([buffer], { type: "video/mp4" }) : null;
  } catch (error) {
    if (openedHere && mainWritable && !mainWritable.locked) {
      await (mainWritable as WritableStream<StreamTargetChunk> & { abort?: () => Promise<void> }).abort?.().catch(() => {});
    }
    throw error;
  }
}
