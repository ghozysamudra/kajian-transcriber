import {
  ALL_FORMATS,
  BlobSource,
  BufferTarget,
  CanvasSource,
  Conversion,
  type ConversionAudioOptions,
  Input,
  Mp4OutputFormat,
  Output,
  QUALITY_HIGH,
  QUALITY_MEDIUM,
  StreamTarget,
  type StreamTargetChunk,
  canEncodeAudio,
  getFirstEncodableVideoCodec,
} from "mediabunny";
import { layOut } from "../app/layout.tsx";
import type { Cue } from "../pipeline/cues.ts";
import type { Word } from "../pipeline/types.ts";
import type { FrameShape } from "../state/library.ts";
import type { SubtitleStyle } from "../style/style.ts";
import type { Frame } from "./ass.ts";
import { audioFrameTimes, type ExportResolution, outputDimensions, SubtitlePainter } from "./draw.ts";

export type VideoExportQuality = "high" | "medium";

export interface VideoExportProgress {
  phase: "layout" | "encode";
  /** 0 to 1. */
  done: number;
  /** Estimated seconds remaining, once enough has run to tell. */
  left?: number;
}

export interface VideoExportOptions {
  file: Blob;
  words: Word[];
  cues: Cue[];
  style: SubtitleStyle;
  picture?: Frame;
  shape: FrameShape;
  duration: number;
  resolution: ExportResolution;
  quality: VideoExportQuality;
  /** Optional clip range in seconds of the transcript timeline. */
  range?: { from: number; to: number };
  /** When given (from `showSaveFilePicker`), writes straight to disk with low memory usage. */
  writable?: WritableStream<StreamTargetChunk>;
  signal: AbortSignal;
  onProgress: (progress: VideoExportProgress) => void;
}

const AUDIO_BACKGROUND = "#0c0c0c";

/** Whether this browser can encode video locally with WebCodecs. */
export const canExportVideo = () => typeof VideoEncoder !== "undefined";

/**
 * Exports the recording as an MP4 with the styled subtitles burned in. Works for both video files and audio-only files
 * (rendered onto the chosen aspect ratio). Returns null when streamed to `writable`, or the MP4 Blob otherwise.
 */
export async function exportVideo(options: VideoExportOptions): Promise<Blob | null> {
  if (!canExportVideo()) {
    throw new Error("Video export needs a modern browser over HTTPS (Chrome, Edge, Safari 16.4+ or Firefox 130+).");
  }
  const { file, words, cues, style, picture, shape, duration, resolution, quality, writable, signal, onProgress } = options;
  const from = Math.max(0, options.range?.from ?? 0);
  const to = Math.min(duration, options.range?.to ?? duration);
  if (to - from < 0.1) throw new Error("Choose a range of at least a tenth of a second.");

  const frame = outputDimensions(picture, shape, resolution);
  const activeCues = cues.filter((c) => c.end > from && c.start < to);

  onProgress({ phase: "layout", done: 0 });
  const placed = await layOut(words, activeCues, style, frame);
  signal.throwIfAborted();

  const videoCodec = await getFirstEncodableVideoCodec(["avc", "hevc", "vp9", "av1"], {
    width: frame.width,
    height: frame.height,
  });
  if (!videoCodec) {
    throw new Error("This browser has no video encoder available for this size.");
  }

  using input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  if (!(await input.canRead())) throw new Error("This file could not be read.");
  const videoTrack = await input.getPrimaryVideoTrack().catch(() => null);
  const audioTrack = await input.getPrimaryAudioTrack().catch(() => null);

  if (audioTrack) {
    const codec = await audioTrack.getCodec();
    if (!(await audioTrack.canDecode()) && (codec === "ac3" || codec === "eac3")) {
      const { registerAc3Decoder } = await import("@mediabunny/ac3");
      registerAc3Decoder();
    }
  }

  const first = await input.getFirstTimestamp();
  const origin = first > 1 ? first : 0;
  const trim = { start: origin + from, end: origin + to };
  const clipDuration = to - from;

  // Prefer AAC in MP4 when re-encoding non-AAC audio (so QuickTime, iOS, WhatsApp, etc. play it cleanly).
  const audioCodec = audioTrack ? await audioTrack.getCodec() : null;
  const audioOptions: ConversionAudioOptions =
    audioCodec && audioCodec !== "aac" && (await canEncodeAudio("aac")) ? { codec: "aac" } : {};

  const target = writable ? new StreamTarget(writable, { chunked: true }) : new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: false }), target });
  const painter = new SubtitlePainter(words, activeCues, placed, style, frame);
  const canvas = document.createElement("canvas");
  canvas.width = frame.width;
  canvas.height = frame.height;
  const ctx = canvas.getContext("2d") as CanvasRenderingContext2D;
  const preset = quality === "high" ? QUALITY_HIGH : QUALITY_MEDIUM;

  let started = 0;
  const report = (done: number) => {
    started ||= performance.now();
    const clamped = Math.min(1, Math.max(0, done));
    const spent = (performance.now() - started) / 1000;
    const left = spent > 2 && clamped > 0.02 ? (spent / clamped) * (1 - clamped) : undefined;
    onProgress({ phase: "encode", done: clamped, left });
  };
  onProgress({ phase: "encode", done: 0 });

  if (videoTrack) {
    const conversion = await Conversion.init({
      input,
      output,
      tracks: "primary",
      trim,
      showWarnings: false,
      video: {
        width: frame.width,
        height: frame.height,
        fit: "contain",
        allowTransformationMetadata: false,
        codec: videoCodec,
        quality: preset,
        process: (sample) => {
          ctx.fillStyle = AUDIO_BACKGROUND;
          ctx.fillRect(0, 0, frame.width, frame.height);
          sample.draw(ctx, 0, 0, frame.width, frame.height);
          painter.paint(ctx, from + sample.timestamp);
          return canvas;
        },
      },
      audio: audioTrack ? audioOptions : { discard: true },
    });
    if (!conversion.isValid) {
      const reason = conversion.discardedTracks.map((d) => d.reason).join(", ");
      throw new Error(`Could not export this video${reason ? ` (${reason})` : ""}.`);
    }
    conversion.onProgress = (progress) => report(progress);
    const onAbort = () => void conversion.cancel();
    signal.addEventListener("abort", onAbort, { once: true });
    try {
      await conversion.execute();
    } finally {
      signal.removeEventListener("abort", onAbort);
    }
  } else {
    // Audio-only file: render subtitles onto a dark frame in the chosen aspect ratio using event-driven timestamps.
    const videoSource = new CanvasSource(canvas, { codec: videoCodec, bitrate: preset, keyFrameInterval: 2 });
    output.addVideoTrack(videoSource);
    const audioConv = audioTrack
      ? await Conversion.init({
          input,
          output,
          tracks: "primary",
          composable: true,
          trim,
          showWarnings: false,
          video: { discard: true },
          audio: audioOptions,
        })
      : null;

    const onAbort = () => {
      void audioConv?.cancel();
      void output.cancel();
    };
    signal.addEventListener("abort", onAbort, { once: true });
    try {
      await output.start();
      const audioRun = audioConv ? audioConv.execute() : Promise.resolve();
      const times = audioFrameTimes(words, activeCues, style.highlight, from, to);
      let painted = false;
      for (let i = 0; i < times.length; i++) {
        signal.throwIfAborted();
        const timestamp = times[i];
        const next = i + 1 < times.length ? times[i + 1] : clipDuration;
        const dur = Math.max(1 / 60, next - timestamp);
        const { changed } = painter.prepare(from + timestamp);
        if (!painted || changed) {
          ctx.fillStyle = AUDIO_BACKGROUND;
          ctx.fillRect(0, 0, frame.width, frame.height);
          painter.paint(ctx, from + timestamp);
          painted = true;
        }
        await videoSource.add(timestamp, dur);
        report((timestamp + dur) / clipDuration);
      }
      videoSource.close();
      await audioRun;
      signal.throwIfAborted();
      await output.finalize();
    } catch (error) {
      await output.cancel().catch(() => {});
      throw error;
    } finally {
      signal.removeEventListener("abort", onAbort);
    }
  }

  signal.throwIfAborted();
  return target instanceof BufferTarget && target.buffer ? new Blob([target.buffer], { type: "video/mp4" }) : null;
}
