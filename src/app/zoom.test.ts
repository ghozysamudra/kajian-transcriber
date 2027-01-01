import { beforeEach, describe, expect, test } from "vitest";
import { fitZoom, rulerSteps, setZoom, setZoomLevel, zoom, ZOOM_STEP, zoomBy, zoomByPinch, zoomByWheel, zoomLevel } from "./zoom.ts";

beforeEach(() => {
  zoom.set({ seconds: 3.2, farthest: 3.2 });
});

describe("zoom", () => {
  test("goes from a few words to the whole recording", () => {
    fitZoom(3600, 720);
    expect(zoom.get()).toEqual({ seconds: 3.2, farthest: 500 });
    setZoom(10_000);
    expect(zoom.get().seconds).toBe(500);
    expect(zoomLevel(zoom.get())).toBe(0);
    setZoom(0);
    expect(zoomLevel(zoom.get())).toBe(1);
    zoomBy(1 / 2);
    expect(zoom.get().seconds).toBeCloseTo(0.8);
  });

  test("keeps to what a shorter recording needs, as after a cut", () => {
    fitZoom(3600, 720);
    setZoom(400);
    fitZoom(72, 720);
    expect(zoom.get()).toEqual({ seconds: 10, farthest: 10 });
    fitZoom(5, 720);
    expect(zoom.get()).toEqual({ seconds: 3.2, farthest: 3.2 });
  });

  test("a level can be set as it is read", () => {
    fitZoom(3600, 720);
    for (const level of [0, 0.3, 0.75, 1]) {
      setZoomLevel(level);
      expect(zoomLevel(zoom.get())).toBeCloseTo(level);
    }
  });

  test("a pinch goes as far in every browser, and a turn of a wheel about as far as a button", () => {
    fitZoom(3600, 720);
    const from = (act: () => void) => {
      setZoom(100);
      act();
      return 100 / zoom.get().seconds;
    };
    // As Chrome and Firefox tell of it: −100 ln(scale), in many small events.
    const pinched = from(() => {
      for (let i = 0; i < 20; i++) zoomByWheel((-100 * Math.log(1.5)) / 20);
    });
    expect(pinched).toBeCloseTo(2.25);
    expect(from(() => zoomByPinch(1.5))).toBeCloseTo(pinched);
    expect(from(() => zoomByPinch(1 / 1.5))).toBeCloseTo(1 / pinched);
    for (const notch of [-48, -100, -120]) expect(from(() => zoomByWheel(notch))).toBeCloseTo(ZOOM_STEP, 1);
  });

  test("times on the ruler are never too close to each other", () => {
    for (let seconds = 0.4; seconds < 1500; seconds *= 1.1) {
      const { step, parts } = rulerSteps(seconds);
      expect((step / seconds) * 100).toBeGreaterThanOrEqual(70);
      expect((step / parts / seconds) * 100).toBeGreaterThan(6);
    }
    expect(rulerSteps(3.2).step).toBe(5);
  });
});
