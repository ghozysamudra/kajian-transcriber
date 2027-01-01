import { createStore } from "../state/store.ts";

// How close the timeline is: a few words, to cut between them, or as much as the whole recording.

/** Seconds of the recording in 100 pixels of width. */
const CLOSEST = 0.4;
const USUAL = 3.2;
/** A press of a button or a key. */
export const ZOOM_STEP = 1.5;

export const zoom = createStore({ seconds: USUAL, farthest: USUAL });

export function setZoom(seconds: number) {
  const { farthest, seconds: now } = zoom.get();
  const next = Math.min(farthest, Math.max(CLOSEST, seconds));
  if (next !== now) zoom.set({ seconds: next });
}

/** Above 1, less of the recording is shown, larger. */
export const zoomBy = (factor: number) => setZoom(zoom.get().seconds / factor);

/** How far a wheel zooms: a turn of a mouse's is one event, a pinch on a trackpad many small ones. */
const WHEEL = { most: 20, factor: 0.02 };

/** Zooms by how far a wheel was turned (px). That is also how most browsers tell of a pinch on a trackpad. */
export const zoomByWheel = (turned: number) => zoomBy(Math.exp(-Math.min(WHEEL.most, Math.max(-WHEEL.most, turned)) * WHEEL.factor));

/** Zooms by how much further apart two fingers are on a trackpad. There is little room for them, so that counts twice, as for a wheel. */
export const zoomByPinch = (growth: number) => zoomBy(growth ** 2);

/** From as far as it goes until all of the recording is in view. */
export function fitZoom(duration: number, width: number) {
  const farthest = width > 0 ? Math.max(USUAL, (duration / width) * 100) : USUAL;
  const { farthest: was, seconds } = zoom.get();
  if (farthest !== was) zoom.set({ farthest, seconds: Math.min(farthest, seconds) });
}

/** Where it is between the farthest (0) and the closest (1): every step there is as large to the eye. */
export const zoomLevel = ({ seconds, farthest }: { seconds: number; farthest: number }) => 1 - Math.log(seconds / CLOSEST) / Math.log(farthest / CLOSEST);
export const setZoomLevel = (level: number) => setZoom(CLOSEST * (zoom.get().farthest / CLOSEST) ** (1 - level));

/** Seconds between two times that are written, and in how many parts marks divide them. */
const STEPS = [
  [0.1, 2],
  [0.2, 2],
  [0.5, 5],
  [1, 5],
  [2, 4],
  [5, 5],
  [10, 5],
  [15, 3],
  [30, 3],
  [60, 4],
  [120, 4],
  [300, 5],
  [600, 5],
  [900, 3],
  [1800, 3],
  [3600, 4],
] as const;
/** So that times don't run into each other (px). */
const APART = 70;

/** What is written above the timeline when 100 pixels are this many seconds. */
export function rulerSteps(seconds: number): { step: number; parts: number } {
  const [step, parts] = STEPS.find(([step]) => (step / seconds) * 100 >= APART) ?? STEPS[STEPS.length - 1];
  return { step, parts };
}
