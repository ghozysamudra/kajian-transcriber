import { describe, expect, test } from "vitest";
import { BACKGROUNDS, type Background, lineOf, matchesLook, PLAIN, stopsOf } from "./background.ts";
import { pixelsOf, sizeOf } from "../style/style.ts";
import { aligned, dragged, isPlacedAt, placedAt, resized, widened } from "./drag.ts";
import { LETTERING } from "./lettering.ts";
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
  });

  test("shows its video from where that is said to start, and again from the beginning if it does so", () => {
    expect(shownOf({ start: 2, duration: 4, from: 1 }, undefined, 30)).toEqual({ start: 2, end: 5 });
    expect(shownOf({ start: 2, duration: 4, from: 1, loop: true }, undefined, 30)).toEqual({ start: 2, end: Infinity });
    expect([positionIn({ duration: 4 }, 1.5), positionIn({ duration: 4, from: 1 }, 1.5)]).toEqual([1.5, 2.5]);
    expect([0, 2.5, 3, 9.5].map((since) => positionIn({ duration: 4, loop: true, from: 1 }, since))).toEqual([1, 3.5, 0, 2.5]);
  });

  test("isn't seen where the player stops if what it was seen with is cut away at the end", () => {
    const shown = shownOf({ start: 22, end: 28 }, [{ start: 0, end: 20 }], 20);
    expect([19.9, 20, 20.1].some((time) => isSeen(shown, time))).toBe(false);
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

describe("a text on the picture", () => {
  // 360 × 90 in the frame: sizes are in percent of its shorter side.
  const text = (more: Partial<Layer> = {}) => ({ ...layer({ kind: "text", name: "", width: 40, height: 10, ...more }), text: { ...LETTERING, content: "Adab", size: sizeOf(60), ...more.text } });
  const corners = (layer: Layer, size = frame) => {
    const { x, y, width, height } = rectOf(layer, size);
    return { left: x, top: y, right: x + width, bottom: y + height };
  };

  const towards = (align: "left" | "center" | "right", more: Partial<Layer> = {}) => text({ ...more, text: { ...LETTERING, align } });

  test("is held by the side that its lines are aligned to, and stays in the frame", () => {
    expect(rectOf(text(), frame)).toEqual({ x: 620, y: 405, width: 360, height: 90 });
    expect(rectOf(text({ y: 100 }), { width: 900, height: 1600 })).toEqual({ x: 270, y: 1510, width: 360, height: 90 });
    for (const width of [40, 60]) {
      expect(corners(towards("left", { x: 25, width })).left).toBe(400);
      expect(corners(towards("right", { x: 75, width })).right).toBe(1200);
      // There is no room for more.
      expect(corners(towards("left", { x: 90, width })).right).toBe(1600);
      expect(corners(towards("right", { x: 5, width })).left).toBe(0);
    }
  });

  test("stays where it is when its lines are aligned to another side", () => {
    for (const from of ["left", "center", "right"] as const) {
      const was = towards(from, { x: 40 });
      for (const to of ["left", "center", "right"] as const) {
        const now = aligned(was, was.text, frame, to);
        expect(now.text?.align).toBe(to);
        expect(corners({ ...was, ...now }).left).toBeCloseTo(corners(was).left);
      }
    }
  });

  test("stays in the frame wherever it's dragged, and settles in the middle and at the edges", () => {
    expect(corners({ ...text(), ...dragged(text(), frame, 5000, -5000) })).toMatchObject({ right: 1600, top: 0 });
    expect(dragged(text({ x: 27 }), frame, 370, 100, 6)).toEqual({ x: 50, y: 62.35, guides: { x: true, y: false } });
    // The left edge of 360 px is at 4 px then, and near enough goes to 0.
    expect(dragged(text(), frame, -616, 0, 6).x).toBe(11.25);
    expect(dragged(text(), frame, -616, 0).x).toBe(11.5);
  });

  test("that is higher than the frame can be moved from one end to the other", () => {
    const high = text({ height: 150 });
    expect(corners({ ...high, ...dragged(high, frame, 0, -5000) }).bottom).toBeCloseTo(900);
    expect(corners({ ...high, ...dragged(high, frame, 0, 5000) }).top).toBeCloseTo(0);
    expect(dragged(text({ width: 1600 / 9 }), frame, 50, 0).x).toBe(50);
  });

  test("gets letters of a whole size by a corner, and the opposite one stays", () => {
    const was = corners(text());
    for (const [right, down] of [[1, 1], [-1, 1], [1, -1], [-1, -1]] as const) {
      const part = resized(text(), frame, [right, down], 120 * right, 30 * down);
      expect(pixelsOf(part.text?.size ?? 0)).toBe(80);
      const now = corners({ ...text(), ...part, width: (40 * 80) / 60, height: (10 * 80) / 60 });
      expect(now[right > 0 ? "left" : "right"]).toBeCloseTo(was[right > 0 ? "left" : "right"], 0);
      expect(now[down > 0 ? "top" : "bottom"]).toBeCloseTo(was[down > 0 ? "top" : "bottom"], 0);
    }
    expect(pixelsOf(resized(text(), frame, [1, 1], -5000, -5000).text?.size ?? 0)).toBe(12);
    expect(pixelsOf(resized(text(), frame, [1, 1], 50000, 50000).text?.size ?? 0)).toBe(400);
  });

  test("keeps its lines by a corner if its width was set, and gets others by a side", () => {
    const fixed = text({ text: { ...LETTERING, width: 22.5 } });
    expect(resized(fixed, frame, [1, 1], 360, 90).text?.width).toBe(45);
    expect(resized(text(), frame, [1, 1], 360, 90).text?.width).toBe(null);

    for (const side of [1, -1] as const) {
      const wide = widened(text(), text().text, frame, side, 200 * side);
      expect(wide.text).toMatchObject({ width: 35, size: sizeOf(60) });
      const now = corners({ ...text(), ...wide, width: 560 / 9 });
      expect([now.left, now.right].map(Math.round)).toEqual(side > 0 ? [620, 1180] : [420, 980]);
    }
    // As far as the frame goes, and never so narrow that it couldn't be taken again.
    expect(widened(text(), text().text, frame, 1, 5000)).toMatchObject({ x: 69.38, text: { width: 61.25 } });
    expect(widened(text(), text().text, frame, -1, 5000).text?.width).toBe(5);
  });

  test("is put at a side with the same room around it as anything else", () => {
    const corner = corners({ ...text(), ...placedAt(text(), frame, 1, -1) });
    expect([frame.width - corner.right, corner.top].map(Math.round)).toEqual([36, 36]);
    const placed = { ...text(), ...placedAt(text(), frame, 0, 1) };
    expect([isPlacedAt(placed, frame, 0, 1), isPlacedAt(placed, frame, 0, 0), isPlacedAt(placed, frame, 1, 1)]).toEqual([true, false, false]);
  });
});
