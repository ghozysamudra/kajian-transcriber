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
import { Composer, type ReadyScene, writeScene } from "./compose.ts";
import { audioFrameTimes, type Canvas2D, containRect, type ExportCanvas, SubtitlePainter } from "./draw.ts";
import { Footage } from "./footage.ts";
import { MIX, piecesOfLayer, piecesOfParts, type Voice, writeMix } from "./mix.ts";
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
  /** What is on the picture, unless that is only the recording's or a dark frame. */
  scene?: ReadyScene;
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

const QUALITIES: Record<VideoExportQuality, Quality> = { high: QUALITY_HIGH, medium: QUALITY_MEDIUM };

/** Whether this browser can make a video of this size. */
export const canEncode = async ({ width, height }: Frame, quality: VideoExportQuality) =>
  (await pickVideoEncoder(width, height, QUALITIES[quality], true)) !== null;

/**
 * Runs the MP4 decode / subtitle composite / WebCodecs encode pipeline. Designed to work identically in a dedicated
 * Web Worker (`OffscreenCanvas`) or on the main thread (`HTMLCanvasElement`).
 */
export async function runVideoEncode(job: VideoEncodeJob): Promise<ArrayBuffer | null> {
  const { file, words, cues, placed, style, frame, from, to, parts, quality, maxFrameRate, scene, writable, signal, onProgress, createCanvas } = job;
  const preset = QUALITIES[quality];

  // It's closed when this function ends, so whatever still reads it has to be awaited, also in a `return`.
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

  /** Saves pictures that are drawn here one after the other, and the sound with them: that of the recording, or several voices. */
  const saveDrawn = async (canvas: ExportCanvas, pictures: (out: CanvasSource) => Writer, voices: Voice[] = []) => {
    const output = new Output({ format: new Mp4OutputFormat({ fastStart: false }), target });
    const videoSource = new CanvasSource(canvas, {
      codec: picked.codec,
      quality: preset,
      keyFrameInterval: KEY_FRAME_INTERVAL,
      hardwareAcceleration: picked.hardwareAcceleration,
    });
    output.addVideoTrack(videoSource);
    const writers = [{ run: pictures(videoSource), close: () => videoSource.close() }];
    const addSound = async (own: { numberOfChannels: number; sampleRate: number }, write: (out: AudioSampleSource) => Writer) => {
      const sound = new AudioSampleSource(await soundConfig(own, output.format.getSupportedAudioCodecs()));
      output.addAudioTrack(sound);
      writers.push({ run: write(sound), close: () => sound.close() });
    };
    /** In one piece, the sound is copied as it is wherever that can be done. */
    let copy: Conversion | null = null;
    const onAbort = () => {
      void copy?.cancel();
      void output.cancel();
    };
    signal.addEventListener("abort", onAbort, { once: true });
    try {
      if (voices.length > 0) {
        await addSound(MIX, (out) => writeMix(voices, clipDuration, out));
      } else if (audioTrack && trim) {
        copy = await Conversion.init({ input, output, tracks: "primary", composable: true, trim, showWarnings: false, video: { discard: true }, audio: audioOptions });
      } else if (audioTrack) {
        const own = { numberOfChannels: await audioTrack.getNumberOfChannels(), sampleRate: await audioTrack.getSampleRate() };
        await addSound(own, (out) => writeSound(audioTrack, inTracks, out));
      }
      await output.start();
      const copied = copy?.execute();
      // It also fails when the pictures do; that is told once.
      copied?.catch(() => {});
      await together(writers, signal, (time) => report(time / clipDuration));
      await copied;
      signal.throwIfAborted();
      await output.finalize();
      report(1, true);
    } catch (error) {
      await output.cancel().catch(() => {});
      throw error;
    } finally {
      signal.removeEventListener("abort", onAbort);
    }
    return finished();
  };

  if (scene) {
    const canvas = createCanvas(frame.width, frame.height);
    const ctx = canvas.getContext("2d", { alpha: false }) as Canvas2D;
    const painter = new SubtitlePainter(words, cues, placed, style, frame, { overlay: createCanvas(frame.width, frame.height) });
    using composer = await Composer.open(scene, frame, createCanvas);
    const layers = scene.layers.map(({ layer }) => layer);
    const shown = videoTrack && layers.some(({ kind }) => kind === "recording") ? videoTrack : null;
    if (shown && !(await shown.canDecode())) throw new Error("Could not export this video (undecodable_source_codec).");

    const changes = [...audioFrameTimes(words, cues, style, from, to), ...layers.flatMap(({ shown }) => [shown.start - from, shown.end - from])];
    const voices: Voice[] = [];
    const opened: Footage[] = [];
    try {
      for (const { kind, blob, volume, ...layer } of layers) {
        const pieces = kind === "video" && volume ? piecesOfLayer(layer, from, to) : [];
        if (!blob || !volume || pieces.length === 0) continue;
        const footage = await Footage.open(blob);
        opened.push(footage);
        const track = await footage.sound().catch(() => null);
        if (track) voices.push({ track, volume, pieces: pieces.map(({ at, start, end }) => ({ at, start: footage.first + start, end: footage.first + end })) });
      }
      if (voices.length > 0 && audioTrack) voices.unshift({ track: audioTrack, volume: 1, pieces: piecesOfParts(inTracks) });
      return await saveDrawn(canvas, (out) => writeScene(shown, inTracks, out, { ctx, composer, painter, from, changes, maxRate: maxFrameRate }), voices);
    } finally {
      for (const footage of opened) footage[Symbol.dispose]();
    }
  }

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
      return await saveDrawn(canvas, (out) => writePictures(videoTrack, inTracks, out, (sample, time) => paint(sample, from + time), targetFrameRate));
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
    return finished();
  }

  // Audio-only file: render directly onto a single opaque canvas with dirty-rect repaints and VFR timestamps.
  const canvas = createCanvas(frame.width, frame.height);
  const ctx = canvas.getContext("2d", { alpha: false }) as Canvas2D;
  const painter = new SubtitlePainter(words, cues, placed, style, frame, { overlay: null });
  const times = audioFrameTimes(words, cues, style, from, to);
  /** Draws the subtitles one after the other, and tells how far it is. */
  return await saveDrawn(canvas, async function* (out) {
    for (let i = 0; i < times.length; i++) {
      const next = i + 1 < times.length ? times[i + 1] : clipDuration;
      const dur = Math.max(1 / 60, next - times[i]);
      painter.paintDirect(ctx, from + times[i], AUDIO_BACKGROUND);
      await out.add(times[i], dur);
      yield times[i] + dur;
    }
  });
}
