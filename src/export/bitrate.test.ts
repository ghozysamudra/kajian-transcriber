import { describe, expect, test } from "vitest";
import type { Frame } from "./ass.ts";
import { bitrateOf, largestSize, leastBitrate } from "./bitrate.ts";

const HD: Frame = { width: 1920, height: 1080 };
const SMALL: Frame = { width: 640, height: 360 };
const LARGE: Frame = { width: 3840, height: 2160 };
const mega = (bitrate: number) => bitrate / 1e6;

describe("how many bits a video gets", () => {
  test("twice what YouTube recommends for 1080p, or as much", () => {
    expect(mega(bitrateOf(HD, "high", 30))).toBe(16);
    expect(mega(bitrateOf(HD, "medium", 30))).toBe(8);
    expect(mega(bitrateOf(HD, "medium", 60))).toBeCloseTo(12, 0);
    expect(bitrateOf({ width: 1080, height: 1920 }, "high", 30)).toBe(bitrateOf(HD, "high", 30));
  });

  test("a small picture gets more for each pixel, and one that follows soon gets less", () => {
    expect(mega(bitrateOf(SMALL, "high", 30))).toBeGreaterThan(3);
    expect(bitrateOf(SMALL, "high", 30) / (640 * 360)).toBeGreaterThan(1.5 * (bitrateOf(HD, "high", 30) / (1920 * 1080)));
    expect(mega(bitrateOf(LARGE, "high", 30))).toBeCloseTo(45, 0);
    expect(bitrateOf(HD, "high", 60) / bitrateOf(HD, "high", 30)).toBeCloseTo(1.5, 1);
    expect(bitrateOf(HD, "high", 12)).toBe(bitrateOf(HD, "high", 30));
  });

  test("always more than before, which was too little", () => {
    for (const frame of [SMALL, HD, LARGE]) for (const quality of ["high", "medium"] as const) expect(bitrateOf(frame, quality, 30)).toBeGreaterThan(1.9 * leastBitrate(frame, quality));
  });

  test("a file that has to stay in memory keeps to its room, as long as that is enough for what it needs", () => {
    const held = (minutes: number) => bitrateOf(HD, "high", 30, { room: 2e9, seconds: 60 * minutes });
    expect(held(10)).toBe(16e6);
    expect(held(30)).toBeLessThan(9e6);
    expect(largestSize(held(30), 1800)).toBeCloseTo(2e9, -7);
    expect(held(120)).toBe(leastBitrate(HD, "high"));
  });
});
