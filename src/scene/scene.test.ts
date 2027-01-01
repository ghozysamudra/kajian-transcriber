import { describe, expect, test } from "vitest";
import { BACKGROUNDS, type Background, lineOf, matchesLook, PLAIN, stopsOf } from "./background.ts";
import { dragged, isPlacedAt, placedAt, resized } from "./drag.ts";
import { isSeen, type Layer, positionIn, rectOf, scaleOf, shownOf } from "./scene.ts";
import { type Shade, SHADE_SIDES, shadeCss, shadeStops } from "./shade.ts";

const layer = (more: Partial<Layer> = {}): Layer => ({ id: "a", kind: "image", name: "photo", width: 400, height: 300, x: 50, y: 50, scale: 1, opacity: 1, radius: 0, ...more });
const frame = { width: 1600, height: 900 };

describe("a layer in the frame", () => {
  test("just fits at 1, and covers it when it's told to", () => {
    expect(rectOf(layer(), frame)).toEqual({ x: 200, y: 0, width: 1200, height: 900 });
    expect(rectOf(layer({ scale: 0.5, x: 25, y: 50 }), frame)).toEqual({ x: 100, y: 225, width: 600, height: 450 });
    expect(rectOf(layer({ fill: true }), frame)).toEqual({ x: 0, y: -150, width: 1600, height: 1200 });
    expect(scaleOf(layer({ fill: true }), frame)).toBeCloseTo(4 / 3);
  });

  test("leaves no side free when it covers it, wherever it's put", () => {
    expect(rectOf(layer({ fill: true, x: 0, y: 0 }), frame)).toMatchObject({ x: 0, y: -300 });
    expect(rectOf(layer({ fill: true, x: 100, y: 100 }), frame)).toMatchObject({ x: 0, y: 0 });
  });

  test("stays with what is said when parts are cut away", () => {
    const clips = [{ start: 0, end: 10 }, { start: 20, end: 40 }];
    expect(shownOf({ start: 22, end: 30 }, clips, 30)).toEqual({ start: 12, end: 20 });
    expect(shownOf({ start: 5, end: 25 }, clips, 30)).toEqual({ start: 5, end: 15 });
    const gone = shownOf({ start: 12, end: 18 }, clips, 30);
    expect([9.99, 10, 10.01].some((time) => isSeen(gone, time))).toBe(false);
  });

  test("lasts to the very end, and a video that plays once only as long as it is", () => {
    expect(shownOf({}, undefined, 30)).toEqual({ start: 0, end: Infinity });
    expect(shownOf({ start: 3, end: 29.98 }, undefined, 30)).toEqual({ start: 3, end: Infinity });
    expect(shownOf({ start: 2, duration: 4 }, undefined, 30)).toEqual({ start: 2, end: 6 });
    expect(shownOf({ start: 2, end: 5, duration: 4 }, undefined, 30)).toEqual({ start: 2, end: 5 });
    expect(shownOf({ start: 2, duration: 4, loop: true }, undefined, 30)).toEqual({ start: 2, end: Infinity });
    expect(positionIn({ duration: 4 }, 9.5)).toBe(1.5);
    expect(positionIn({}, 9.5)).toBe(0);
  });
});

describe("the background", () => {
  const gradient = (more: Partial<Background>): Background => ({ ...PLAIN, kind: "linear", color: "#000000", end: "#ffffff", ...more });

  test("knows which of the looks it is", () => {
    for (const { name, look } of BACKGROUNDS) {
      const background = { ...PLAIN, ...look };
      expect(BACKGROUNDS.filter(({ look }) => matchesLook(background, look)).map(({ name }) => name)).toEqual([name]);
    }
    expect(BACKGROUNDS.some(({ look }) => matchesLook(gradient({}), look))).toBe(false);
    // What can't be seen doesn't count.
    expect(matchesLook({ ...PLAIN, end: "#123456", angle: 10 }, BACKGROUNDS[0].look)).toBe(true);
  });

  test("mixes colors as the eye sees them, and keeps those that were chosen", () => {
    expect(stopsOf(PLAIN)).toEqual([PLAIN.color]);
    const two = stopsOf(gradient({}));
    expect([two.length, two[0], two[6], two[12]]).toEqual([13, "#000000", "#636363", "#ffffff"]);
    const three = stopsOf(gradient({ middle: "#7a2f5d" }));
    expect([three.length, three[0], three[12], three[24]]).toEqual([25, "#000000", "#7a2f5d", "#ffffff"]);
  });

  test("goes from corner to corner as in CSS", () => {
    const line = (angle: number, size = frame) => lineOf(angle, size).map((n) => Math.round(n) + 0);
    expect(line(180)).toEqual([800, 0, 800, 900]);
    expect(line(90)).toEqual([0, 450, 1600, 450]);
    expect(line(45, { width: 100, height: 100 })).toEqual([0, 100, 100, 0]);
  });
});

describe("a shade", () => {
  const shade = (more: Partial<Shade> = {}): Shade => ({ from: "bottom", color: "#102030", reach: 0.5, ...more });
  /** How much of the color is left there, from 0 to 1. */
  const left = (shade: Shade, at: number) => Number.parseInt((shadeStops(shade).findLast(([stop]) => stop <= at + 1e-9) ?? shadeStops(shade)[0])[1].slice(7), 16) / 255;

  test("is over all of the frame, whatever its shape", () => {
    expect(rectOf(layer({ kind: "shade", shade: shade(), width: 1, height: 1, scale: 0.2 }), frame)).toEqual({ x: 0, y: 0, ...frame });
  });

  test("fades slowly at both ends, and is gone where its reach ends", () => {
    expect([0, 0.25, 0.5, 1].map((at) => Math.round(left(shade(), at) * 100))).toEqual([100, 50, 0, 0]);
    const steps = shadeStops(shade()).map(([, color]) => Number.parseInt(color.slice(7), 16));
    const falls = steps.slice(1).map((step, i) => steps[i] - step);
    expect(Math.min(...falls)).toBeGreaterThanOrEqual(0);
    expect(Math.max(falls[0], falls[11])).toBeLessThan(falls[5] / 4);
  });

  test("has the same color everywhere, so that it isn't gray in between", () => {
    for (const from of SHADE_SIDES) expect(shadeStops(shade({ from })).every(([, color]) => /^#102030[0-9a-f]{2}$/.test(color))).toBe(true);
  });

  test("goes to both sides from the middle, and nowhere if it's the same everywhere", () => {
    const middle = shadeStops(shade({ from: "middle" }));
    expect([middle[0], middle[12], middle[24]]).toEqual([[0.25, "#10203000"], [0.5, "#102030ff"], [0.75, "#10203000"]]);
    // A gradient takes only stops that are in order, and between 0 and 1.
    const ats = shadeStops(shade({ from: "middle", reach: 1 })).map(([at]) => at);
    expect(ats).toEqual([...ats].sort((a, b) => a - b));
    expect([ats[0], ats[24]]).toEqual([0, 1]);
    expect(new Set(shadeStops(shade({ from: "all" })).map(([, color]) => color))).toEqual(new Set(["#102030ff"]));
    expect(shadeCss(shade({ from: "left" }))).toMatch(/^linear-gradient\(90deg, #102030ff 0%, .*#10203000 50%\)$/);
  });
});

describe("dragging a layer", () => {
  // 240 × 180 in the frame, 800/450 in its middle.
  const small = layer({ scale: 0.2 });

  test("settles in the middle and at the edges when it's near", () => {
    expect(dragged(small, frame, 4, 100, 6)).toEqual({ x: 50, y: 61.11, guides: { x: true, y: false } });
    expect(dragged(small, frame, 10, 0, 6)).toEqual({ x: 50.63, y: 50, guides: { x: false, y: true } });
    expect(dragged(small, frame, -676, 200, 6).x).toBe(7.5);
    expect(dragged(small, frame, -676, 200).x).toBe(7.75);
  });

  test("never leaves the frame altogether", () => {
    const { x, y } = dragged(small, frame, 5000, -5000, 6);
    const rect = rectOf({ ...small, x, y }, frame);
    expect(rect.x).toBeCloseTo(1552, 0);
    expect(rect.y + rect.height).toBeCloseTo(27, 0);
  });

  test("moves one that covers the frame only as far as it goes", () => {
    const wide = layer({ fill: true });
    expect(dragged(wide, frame, 300, 90)).toMatchObject({ x: 50, y: 60 });
    expect(dragged(wide, frame, 300, 900)).toMatchObject({ x: 50, y: 66.67 });
  });

  test("keeps the opposite corner in its place when a corner is dragged", () => {
    const was = rectOf(small, frame);
    for (const [right, down] of [[1, 1], [-1, 1], [1, -1], [-1, -1]] as const) {
      const now = rectOf({ ...small, ...resized(small, frame, [right, down], 80 * right, 60 * down) }, frame);
      expect(now.width).toBeCloseTo(320, 0);
      expect(right > 0 ? now.x : now.x + now.width).toBeCloseTo(right > 0 ? was.x : was.x + was.width, 0);
      expect(down > 0 ? now.y : now.y + now.height).toBeCloseTo(down > 0 ? was.y : was.y + was.height, 0);
    }
    expect(resized(small, frame, [1, 1], -5000, -5000).scale).toBe(0.03);
    expect(resized(layer({ fill: true }), frame, [1, 1], 0, 0)).toMatchObject({ fill: undefined, scale: 1.3333 });
  });

  test("puts it in a corner, with the same room on both sides", () => {
    const corner = rectOf({ ...small, ...placedAt(small, frame, 1, -1) }, frame);
    expect([frame.width - corner.x - corner.width, corner.y].map(Math.round)).toEqual([36, 36]);
    expect(placedAt(small, frame, 0, 0)).toEqual({ x: 50, y: 50 });
  });

  test("tells where it is, and only the middle where there is no room", () => {
    const places = (layer: Layer) => ([-1, 0, 1] as const).flatMap((row) => ([-1, 0, 1] as const).filter((column) => isPlacedAt(layer, frame, column, row)).map((column) => `${column} ${row}`));
    expect(places({ ...small, ...placedAt(small, frame, -1, 1) })).toEqual(["-1 1"]);
    expect(places(layer({ width: 1600, height: 900 }))).toEqual(["0 0"]);
    expect(places(layer({ ...placedAt(layer(), frame, 1, 0) }))).toEqual(["1 0"]);
    expect(places({ ...small, x: 40 })).toEqual([]);
  });
});
