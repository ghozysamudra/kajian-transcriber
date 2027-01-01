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
  type MetadataTags,
  Mp4OutputFormat,
  Output,
  Quality,
  StreamTarget,
  type StreamTargetChunk,
  type VideoCodec,
  type VideoSample,
  canEncodeAudio,
  canEncodeVideo,
} from "mediabunny";
import type { Effect } from "../media/effect.ts";
import type { Cue } from "../pipeline/cues.ts";
import type { Stretch, Word } from "../pipeline/types.ts";
import type { SubtitleStyle } from "../style/style.ts";
import type { Frame, Placed } from "./ass.ts";
import { bitrateOf, leastBitrate, type VideoExportQuality } from "./bitrate.ts";
import { Composer, type ReadyScene, writeScene } from "./compose.ts";
import { audioFrameTimes, type Canvas2D, containRect, type ExportCanvas, SubtitlePainter } from "./draw.ts";
import { Footage, rateOf } from "./footage.ts";
import { MIX, piecesOfLayer, piecesOfParts, type Voice, writeMix } from "./mix.ts";
import { soundConfig, together, type Writer, writeCopy, writePictures, writeSound } from "./splice.ts";

export type { VideoExportQuality } from "./bitrate.ts";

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
  /** What is done to the sound of the recording. */
  effect?: Effect;
  /** Where it's written to, piece by piece. */
  writable?: WritableStream<StreamTargetChunk>;
  /** Without that, it stays in memory until it's finished, and shouldn't become larger than this (bytes). */
  room?: number;
  signal: AbortSignal;
  onProgress: (progress: VideoExportProgress) => void;
  createCanvas: (width: number, height: number) => ExportCanvas;
}

const AUDIO_BACKGROUND = "#0c0c0c";
const VIDEO_CODECS: readonly VideoCodec[] = ["avc", "hevc", "vp9", "av1"];
const KEY_FRAME_INTERVAL = 5;
/** So many pictures a second are usual, and what encoders expect. */
const USUAL_RATE = 30;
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

interface Encoding {
  codec: VideoCodec;
  quality: Quality;
  hardwareAcceleration: "prefer-hardware" | "no-preference";
  /** How many pictures a second the encoder is told to expect. */
  frameRate?: number;
}

/**
 * The best way this browser has to encode pictures of this size, or null. Not every encoder takes as many bits as a video
 * should have, or as many pictures a second: it's asked for less then, or not told.
 */
async function pickEncoding({ width, height }: Frame, bitrates: readonly number[], rate: number, allowHardware: boolean): Promise<Encoding | null> {
  for (const hardwareAcceleration of allowHardware ? (["prefer-hardware", "no-preference"] as const) : (["no-preference"] as const)) {
    for (const codec of VIDEO_CODECS) {
      for (const bitrate of bitrates) {
        for (const frameRate of [rate, undefined]) {
          const way = { quality: new Quality({ bitrate }), hardwareAcceleration, frameRate };
          if (await canEncodeVideo(codec, { width, height, ...way }).catch(() => false)) return { codec, ...way };
        }
      }
    }
  }
  return null;
}

/** Whether this browser can make a video of this size. */
export const canEncode = async (frame: Frame, quality: VideoExportQuality) =>
  (await pickEncoding(frame, [bitrateOf(frame, quality, USUAL_RATE), leastBitrate(frame, quality)], USUAL_RATE, true)) !== null;

/**
 * Runs the MP4 decode / subtitle composite / WebCodecs encode pipeline. Designed to work identically in a dedicated
 * Web Worker (`OffscreenCanvas`) or on the main thread (`HTMLCanvasElement`).
 */
export async function runVideoEncode(job: VideoEncodeJob): Promise<ArrayBuffer | null> {
  const { file, words, cues, placed, style, frame, from, to, parts, quality, maxFrameRate, scene, effect, writable, room, signal, onProgress, createCanvas } = job;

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

  const allowHardware = videoTrack ? await supportsHardwareDecode(videoTrack) : true;
  const first = await input.getFirstTimestamp();
  const origin = first > 1 ? first : 0;
  const inTracks = parts.map(({ start, end }) => ({ start: origin + start, end: origin + end }));
  const trim = inTracks.length === 1 ? inTracks[0] : null;
  const clipDuration = to - from;

  // Prefer AAC in MP4 when re-encoding non-AAC audio (so QuickTime, iOS, WhatsApp, etc. play it cleanly).
  const audioCodec = audioTrack ? await audioTrack.getCodec() : null;
  const audioOptions: ConversionAudioOptions =
    audioCodec && audioCodec !== "aac" && (await canEncodeAudio("aac")) ? { codec: "aac" } : {};

  /** The sound of the recording, where it can't be taken as it is: with an effect on it, or together with others. */
  const spoken = (): Voice[] => (audioTrack ? [{ track: audioTrack, volume: 1, pieces: piecesOfParts(inTracks), effect }] : []);
  const isChanged = audioTrack !== null && effect !== undefined && effect.kind !== "none";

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

  /**
   * Saves pictures that are drawn here one after the other, `rate` of them a second, and the sound with them: that of the
   * recording, or several voices.
   */
  const saveDrawn = async (canvas: ExportCanvas, rate: number, pictures: (out: CanvasSource) => Writer, voices: Voice[] = [], tags?: MetadataTags) => {
    const held = writable || !room ? undefined : { room, seconds: clipDuration };
    const encoding = await pickEncoding(frame, [bitrateOf(frame, quality, rate, held), leastBitrate(frame, quality)], rate, allowHardware);
    if (!encoding) throw new Error("This browser has no video encoder available for this size.");

    const output = new Output({ format: new Mp4OutputFormat({ fastStart: false }), target });
    if (tags) output.setMetadataTags(tags);
    const videoSource = new CanvasSource(canvas, {
      codec: encoding.codec,
      quality: encoding.quality,
      keyFrameInterval: KEY_FRAME_INTERVAL,
      hardwareAcceleration: encoding.hardwareAcceleration,
      // Encoders that aren't told expect 30 a second, and take twice as many bits for 60. Mediabunny itself only passes on a
      // rate that all times are rounded to.
      onEncoderConfig: (config) => {
        config.framerate = encoding.frameRate;
      },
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
        writers.push({ run: writeCopy(copy, clipDuration), close: () => {} });
      } else if (audioTrack) {
        const own = { numberOfChannels: await audioTrack.getNumberOfChannels(), sampleRate: await audioTrack.getSampleRate() };
        await addSound(own, (out) => writeSound(audioTrack, inTracks, out));
      }
      await output.start();
      await together(writers, signal, (time) => report(time / clipDuration));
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
      if (voices.length > 0 || isChanged) voices.unshift(...spoken());
      const moving = Math.max(shown ? await rateOf(shown) : 0, composer.moving.length > 0 ? composer.rate : 0);
      const rate = Math.min(moving || USUAL_RATE, maxFrameRate ?? Infinity);
      return await saveDrawn(canvas, rate, (out) => writeScene(shown, inTracks, out, { ctx, composer, painter, from, changes, maxRate: maxFrameRate }), voices);
    } finally {
      for (const footage of opened) footage[Symbol.dispose]();
    }
  }

  if (videoTrack) {
    if (!(await videoTrack.canDecode())) throw new Error("Could not export this video (undecodable_source_codec).");
    const recorded = await rateOf(videoTrack);
    const limit = maxFrameRate && recorded > maxFrameRate + 1 ? maxFrameRate : undefined;

    const canvas = createCanvas(frame.width, frame.height);
    const ctx = canvas.getContext("2d", { alpha: false }) as Canvas2D;
    const painter = new SubtitlePainter(words, cues, placed, style, frame, { overlay: createCanvas(frame.width, frame.height) });
    /** Draws a picture of the video, and the subtitle of this time on it. */
    const paint = (sample: VideoSample, time: number) => {
      const { x, y, width, height, letterboxed } = containRect(sample.displayWidth, sample.displayHeight, frame.width, frame.height);
      if (letterboxed) {
        ctx.fillStyle = AUDIO_BACKGROUND;
        ctx.fillRect(0, 0, frame.width, frame.height);
      }
      sample.draw(ctx, x, y, width, height);
      painter.paint(ctx, time);
    };
    const write = (out: CanvasSource) => writePictures(videoTrack, inTracks, out, (sample, time) => paint(sample, from + time), limit);
    // What the file says about itself is still true, but not when it was made. Its raw tags can tell where that was.
    const { raw: _raw, creationTime: _made, ...tags } = await input.getMetadataTags();
    return await saveDrawn(canvas, limit ?? recorded, write, isChanged ? spoken() : [], tags);
  }

  // Audio-only file: render directly onto a single opaque canvas with dirty-rect repaints and VFR timestamps.
  const canvas = createCanvas(frame.width, frame.height);
  const ctx = canvas.getContext("2d", { alpha: false }) as Canvas2D;
  const painter = new SubtitlePainter(words, cues, placed, style, frame, { overlay: null });
  const times = audioFrameTimes(words, cues, style, from, to);
  /** Draws the subtitles one after the other, and tells how far it is. */
  const write = async function* (out: CanvasSource): Writer {
    for (let i = 0; i < times.length; i++) {
      const next = i + 1 < times.length ? times[i + 1] : clipDuration;
      const dur = Math.max(1 / 60, next - times[i]);
      painter.paintDirect(ctx, from + times[i], AUDIO_BACKGROUND);
      await out.add(times[i], dur);
      yield times[i] + dur;
    }
  };
  return await saveDrawn(canvas, USUAL_RATE, write, isChanged ? spoken() : []);
}
