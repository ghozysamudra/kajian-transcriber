import {
  ALL_FORMATS,
  AudioSampleSource,
  BlobSource,
  BufferTarget,
  CanvasSource,
  Conversion,
  type ConversionAudioOptions,
  Input,
  type InputVideoTrack,
  Mp4OutputFormat,
  Output,
  QUALITY_HIGH,
  QUALITY_MEDIUM,
  type Quality,
  StreamTarget,
  type StreamTargetChunk,
  type VideoCodec,
  type VideoSample,
  canEncodeAudio,
  canEncodeVideo,
  getFirstEncodableVideoCodec,
} from "mediabunny";
import type { Cue } from "../pipeline/cues.ts";
import type { Stretch, Word } from "../pipeline/types.ts";
import type { SubtitleStyle } from "../style/style.ts";
import type { Frame, Placed } from "./ass.ts";
import { audioFrameTimes, type Canvas2D, containRect, type ExportCanvas, SubtitlePainter } from "./draw.ts";
import { soundConfig, together, type Writer, writePictures, writeSound } from "./splice.ts";

export type VideoExportQuality = "high" | "medium";

export interface VideoExportProgress {
  phase: "layout" | "encode";
  /** 0 to 1. */
  done: number;
  /** Estimated seconds remaining, once enough has run to tell. */
  left?: number;
}

export interface VideoEncodeJob {
  file: Blob;
  words: Word[];
  cues: Cue[];
  placed: Placed[];
  style: SubtitleStyle;
  frame: Frame;
  /** What is saved, in times of the words (s). */
  from: number;
  to: number;
  /** The parts of the file that are heard in this time, one after the other. There are several when it was cut. */
  parts: Stretch[];
  quality: VideoExportQuality;
  /** Optional frame rate cap in fps (e.g. 30 to halve work on 60 fps source videos). Never upsamples. */
  maxFrameRate?: number;
  writable?: WritableStream<StreamTargetChunk>;
  signal: AbortSignal;
  onProgress: (progress: VideoExportProgress) => void;
  createCanvas: (width: number, height: number) => ExportCanvas;
}

const AUDIO_BACKGROUND = "#0c0c0c";
const VIDEO_CODECS: readonly VideoCodec[] = ["avc", "hevc", "vp9", "av1"];
const KEY_FRAME_INTERVAL = 5;
const PROGRESS_INTERVAL_MS = 150;

async function supportsHardwareDecode(track: InputVideoTrack): Promise<boolean> {
  if (typeof VideoDecoder === "undefined") return false;
  try {
    const config = await track.getDecoderConfig();
    if (!config) return false;
    const support = await VideoDecoder.isConfigSupported({ ...config, hardwareAcceleration: "prefer-hardware" });
    return support.supported === true;
  } catch {
    return false;
  }
}

async function pickVideoEncoder(
  width: number,
  height: number,
  quality: Quality,
  allowHardware: boolean,
): Promise<{ codec: VideoCodec; hardwareAcceleration: "prefer-hardware" | "no-preference" } | null> {
  if (allowHardware) {
    for (const codec of VIDEO_CODECS) {
      try {
        if (await canEncodeVideo(codec, { width, height, quality, hardwareAcceleration: "prefer-hardware" })) {
          return { codec, hardwareAcceleration: "prefer-hardware" };
        }
      } catch {
        // Probe next codec.
      }
    }
  }
  const fallback = await getFirstEncodableVideoCodec([...VIDEO_CODECS], { width, height, quality });
  return fallback ? { codec: fallback, hardwareAcceleration: "no-preference" } : null;
}

/**
 * Runs the MP4 decode / subtitle composite / WebCodecs encode pipeline. Designed to work identically in a dedicated
 * Web Worker (`OffscreenCanvas`) or on the main thread (`HTMLCanvasElement`).
 */
export async function runVideoEncode(job: VideoEncodeJob): Promise<ArrayBuffer | null> {
  const { file, words, cues, placed, style, frame, from, to, parts, quality, maxFrameRate, writable, signal, onProgress, createCanvas } = job;
  const preset = quality === "high" ? QUALITY_HIGH : QUALITY_MEDIUM;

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

  const hwDecodeOk = videoTrack ? await supportsHardwareDecode(videoTrack) : true;
  const picked = await pickVideoEncoder(frame.width, frame.height, preset, hwDecodeOk);
  if (!picked) {
    throw new Error("This browser has no video encoder available for this size.");
  }

  const first = await input.getFirstTimestamp();
  const origin = first > 1 ? first : 0;
  const inTracks = parts.map(({ start, end }) => ({ start: origin + start, end: origin + end }));
  const trim = inTracks.length === 1 ? inTracks[0] : null;
  const clipDuration = to - from;

  // Prefer AAC in MP4 when re-encoding non-AAC audio (so QuickTime, iOS, WhatsApp, etc. play it cleanly).
  const audioCodec = audioTrack ? await audioTrack.getCodec() : null;
  const audioOptions: ConversionAudioOptions =
    audioCodec && audioCodec !== "aac" && (await canEncodeAudio("aac")) ? { codec: "aac" } : {};

  let started = 0;
  let lastReportedAt = 0;
  const report = (done: number, force = false) => {
    const now = performance.now();
    started ||= now;
    const clamped = Math.min(1, Math.max(0, done));
    if (!force && clamped < 1 && now - lastReportedAt < PROGRESS_INTERVAL_MS) return;
    lastReportedAt = now;
    const spent = (now - started) / 1000;
    const left = spent > 2 && clamped > 0.02 ? (spent / clamped) * (1 - clamped) : undefined;
    onProgress({ phase: "encode", done: clamped, left });
  };
  onProgress({ phase: "encode", done: 0 });

  const target = writable ? new StreamTarget(writable, { chunked: true }) : new BufferTarget();
  const finished = () => {
    signal.throwIfAborted();
    return target instanceof BufferTarget ? (target.buffer ?? null) : null;
  };

  /** Saves several parts as one. The picture is there already; the sound comes with it. */
  const splice = async (output: Output, pictures: Writer, videoSource: CanvasSource) => {
    const writers = [{ run: pictures, close: () => videoSource.close() }];
    try {
      if (audioTrack) {
        const sound = new AudioSampleSource(await soundConfig(audioTrack, output.format.getSupportedAudioCodecs()));
        output.addAudioTrack(sound);
        writers.push({ run: writeSound(audioTrack, inTracks, sound), close: () => sound.close() });
      }
      await output.start();
      await together(writers, signal, (time) => report(time / clipDuration));
      await output.finalize();
      report(1, true);
    } catch (error) {
      await output.cancel().catch(() => {});
      throw error;
    }
  };

  if (videoTrack) {
    let targetFrameRate: number | undefined;
    if (maxFrameRate && maxFrameRate > 0) {
      const stats = await videoTrack.computePacketStats(100).catch(() => null);
      if (stats && Number.isFinite(stats.averagePacketRate) && stats.averagePacketRate > maxFrameRate + 1) {
        targetFrameRate = maxFrameRate;
      }
    }

    const canvas = createCanvas(frame.width, frame.height);
    const ctx = canvas.getContext("2d", { alpha: false }) as Canvas2D;
    const overlay = createCanvas(frame.width, frame.height);
    const painter = new SubtitlePainter(words, cues, placed, style, frame, { overlay });

    let cachedSrcW = -1;
    let cachedSrcH = -1;
    let dstRect = { x: 0, y: 0, width: frame.width, height: frame.height, letterboxed: false };

    /** Draws a picture of the video, and the subtitle of this time on it. */
    const paint = (sample: VideoSample, t: number) => {
      if (sample.displayWidth !== cachedSrcW || sample.displayHeight !== cachedSrcH) {
        cachedSrcW = sample.displayWidth;
        cachedSrcH = sample.displayHeight;
        dstRect = containRect(cachedSrcW, cachedSrcH, frame.width, frame.height);
      }
      if (dstRect.letterboxed) {
        ctx.fillStyle = AUDIO_BACKGROUND;
        ctx.fillRect(0, 0, frame.width, frame.height);
      }
      sample.draw(ctx, dstRect.x, dstRect.y, dstRect.width, dstRect.height);
      painter.paint(ctx, t);
    };

    if (!trim) {
      if (!(await videoTrack.canDecode())) throw new Error("Could not export this video (undecodable_source_codec).");
      const output = new Output({ format: new Mp4OutputFormat({ fastStart: false }), target });
      const videoSource = new CanvasSource(canvas, {
        codec: picked.codec,
        quality: preset,
        keyFrameInterval: KEY_FRAME_INTERVAL,
        hardwareAcceleration: picked.hardwareAcceleration,
      });
      output.addVideoTrack(videoSource);
      await splice(output, writePictures(videoTrack, inTracks, videoSource, (sample, time) => paint(sample, from + time), targetFrameRate), videoSource);
      return finished();
    }

    const initConversion = async (hardwareAcceleration: "prefer-hardware" | "no-preference") => {
      const output = new Output({ format: new Mp4OutputFormat({ fastStart: false }), target });
      const conversion = await Conversion.init({
        input,
        output,
        tracks: "primary",
        trim,
        showWarnings: false,
        video: {
          // Do not pass width/height/fit here: Mediabunny would otherwise pre-scale onto an intermediate canvas
          // before calling `process`. Signal our output size via processedWidth/Height and scale in one pass.
          processedWidth: frame.width,
          processedHeight: frame.height,
          allowTransformationMetadata: false,
          frameRate: targetFrameRate,
          codec: picked.codec,
          quality: preset,
          keyFrameInterval: KEY_FRAME_INTERVAL,
          hardwareAcceleration,
          process: (sample) => {
            const t = from + sample.timestamp;
            const { cueIndex } = painter.prepare(t);

            // Zero-copy GPU pass-through when no subtitle is visible and the frame already matches output geometry.
            if (
              cueIndex < 0 &&
              sample.codedWidth === frame.width &&
              sample.codedHeight === frame.height &&
              sample.displayWidth === frame.width &&
              sample.displayHeight === frame.height &&
              sample.squarePixelWidth === frame.width &&
              sample.squarePixelHeight === frame.height &&
              sample.rotation === 0 &&
              !sample.flip
            ) {
              return sample;
            }

            paint(sample, t);
            return canvas;
          },
        },
        audio: audioTrack ? audioOptions : { discard: true },
      });
      return conversion;
    };

    let conversion = await initConversion(picked.hardwareAcceleration);
    if (!conversion.isValid && picked.hardwareAcceleration === "prefer-hardware") {
      conversion = await initConversion("no-preference");
    }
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
    report(1, true);
  } else {
    // Audio-only file: render directly onto a single opaque canvas with dirty-rect repaints and VFR timestamps.
    const canvas = createCanvas(frame.width, frame.height);
    const ctx = canvas.getContext("2d", { alpha: false }) as Canvas2D;
    const painter = new SubtitlePainter(words, cues, placed, style, frame, { overlay: null });

    const output = new Output({ format: new Mp4OutputFormat({ fastStart: false }), target });
    const videoSource = new CanvasSource(canvas, {
      codec: picked.codec,
      quality: preset,
      keyFrameInterval: KEY_FRAME_INTERVAL,
      hardwareAcceleration: picked.hardwareAcceleration,
    });
    output.addVideoTrack(videoSource);
    const times = audioFrameTimes(words, cues, style.highlight, from, to);
    /** Draws the subtitles one after the other, and tells how far it is. */
    async function* drawAll(): Writer {
      for (let i = 0; i < times.length; i++) {
        const next = i + 1 < times.length ? times[i + 1] : clipDuration;
        const dur = Math.max(1 / 60, next - times[i]);
        painter.paintDirect(ctx, from + times[i], AUDIO_BACKGROUND);
        await videoSource.add(times[i], dur);
        yield times[i] + dur;
      }
    }

    if (!trim) {
      await splice(output, drawAll(), videoSource);
      return finished();
    }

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
      await together([{ run: drawAll(), close: () => videoSource.close() }], signal, (time) => report(time / clipDuration));
      await audioRun;
      signal.throwIfAborted();
      await output.finalize();
      report(1, true);
    } catch (error) {
      await output.cancel().catch(() => {});
      throw error;
    } finally {
      signal.removeEventListener("abort", onAbort);
    }
  }

  return finished();
}
