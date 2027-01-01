import type { Frame } from "./ass.ts";

// How many bits a second a saved video gets. Mediabunny has levels for that, but gives a small picture so few that the
// letters on it blur, and Firefox so few that everything does: it says that it can keep to a quality, and then doesn't.

export type VideoExportQuality = "high" | "medium";

/**
 * For 1080p with 30 pictures a second (bits/s). The lower one is what YouTube recommends for that. Twice as much leaves
 * enough for the edges of letters, also on a picture that is never still.
 */
const WANTED: Record<VideoExportQuality, number> = { high: 16e6, medium: 8e6 };
/** What does where more isn't possible (bits/s). */
const LEAST: Record<VideoExportQuality, number> = { high: 6e6, medium: 3e6 };
/** The sound (bits/s). */
const SOUND = 192e3;

/** A file that has to stay in memory until it's finished. */
export interface Held {
  /** How large it may become (bytes), unless that is too little for what it needs. */
  room: number;
  /** How long the video is (s). */
  seconds: number;
}

const areaOf = ({ width, height }: Frame) => (width * height) / (1920 * 1080);

/** What a video needs at the least. */
export const leastBitrate = (frame: Frame, quality: VideoExportQuality) => Math.round((LEAST[quality] * areaOf(frame) ** 0.95) / 1e4) * 1e4;

/** What a video gets that has `rate` pictures a second. */
export function bitrateOf(frame: Frame, quality: VideoExportQuality, rate: number, held?: Held): number {
  // In a small picture there is more to see in each pixel, and the sooner a picture follows, the less is new in it.
  const wanted = WANTED[quality] * areaOf(frame) ** 0.75 * Math.max(1, rate / 30) ** 0.6;
  const most = held ? Math.max(leastBitrate(frame, quality), (held.room * 8) / held.seconds - SOUND) : Infinity;
  return Math.round(Math.min(wanted, most) / 1e4) * 1e4;
}

/** How large a video can become (bytes), if there is always something new in it. */
export const largestSize = (bitrate: number, seconds: number) => ((bitrate + SOUND) * seconds) / 8;

/** How much a browser that can't write straight to disk should hold (bytes). Phones and tablets have less, and close a page that takes too much. */
export const roomInMemory = () => (typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches ? 0.75e9 : 2e9);
