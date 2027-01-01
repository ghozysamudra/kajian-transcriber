import { describe, expect, test } from "vitest";
import { endNear, landingOf, type Row, shifted, targetAt } from "./rows.ts";
import type { Layer } from "./scene.ts";
import { type Target, type Timing, tracksOf, withLayer } from "./tracks.ts";

const layer = (id: string, more: Partial<Layer> = {}): Layer => ({ id, kind: "image", name: id, width: 400, height: 300, x: 50, y: 50, scale: 1, opacity: 1, radius: 0, ...more });
const recording = layer("recording", { kind: "recording" });
const whole: Timing = { length: 100 };
const find = (layers: readonly Layer[], id: string) => layers.find((layer) => layer.id === id) as Layer;

describe("where a layer goes that is dragged up or down", () => {
  const rows: Row[] = [
    { track: "text", top: 0, bottom: 20 },
    { track: "logo", top: 20, bottom: 40 },
    { track: "recording", isRecording: true, top: 40, bottom: 80 },
    { track: "back", top: 80, bottom: 100 },
  ];

  test("is the track it's on, or a new one between two", () => {
    expect(targetAt(rows, 10)).toEqual({ track: "text" });
    expect(targetAt(rows, 30)).toEqual({ track: "logo" });
    for (const y of [17, 23]) expect(targetAt(rows, y)).toEqual({ above: "logo" });
  });

  test("is at the front above all rows, and at the back below them", () => {
    for (const y of [-50, 2]) expect(targetAt(rows, y)).toEqual({ above: "text" });
    for (const y of [98, 500]) expect(targetAt(rows, y)).toEqual({ above: null });
    expect(targetAt([], 5)).toEqual({ above: null });
  });

  test("is in front of the recording or behind it, never on its track", () => {
    for (const y of [38, 41, 59]) expect(targetAt(rows, y)).toEqual({ above: "recording" });
    for (const y of [61, 79, 83]) expect(targetAt(rows, y)).toEqual({ above: "back" });
    expect(targetAt(rows.slice(0, 3), 79)).toEqual({ above: null });
  });

  test("is always in front of a recording that is only heard", () => {
    const heard: Row[] = [rows[0], { track: null, isRecording: true, top: 20, bottom: 60 }];
    for (const y of [17, 21, 55, 70]) expect(targetAt(heard, y)).toEqual({ above: null });
  });

  test("is what can be seen where the recording covers other rows", () => {
    const scrolled = rows.map((row) => (row.isRecording ? { ...row, top: 10, bottom: 50 } : row));
    expect(targetAt(scrolled, 15)).toEqual({ above: "recording" });
    expect(targetAt(scrolled, 45)).toEqual({ above: "back" });
  });
});

describe("what is shown of where it went", () => {
  const layers = [layer("back"), recording, layer("a", { start: 10, end: 20 }), layer("b", { track: "a", start: 30, end: 40 }), layer("c", { start: 15, end: 25 })];
  const land = (id: string, part: Partial<Layer>, target: Target) => landingOf(layers, withLayer(layers, { ...find(layers, id), ...part }, target, whole, "new"), id);

  test("is the track it's on", () => {
    expect(land("c", { start: 50, end: 60 }, { track: "c" })).toEqual({ track: "c" });
    expect(land("c", { start: 50, end: 60 }, { track: "a" })).toEqual({ track: "a" });
    expect(land("a", { start: 50, end: 60 }, { track: "a" })).toEqual({ track: "a" });
    // Right in front of what is behind it already, or behind what is in front of it.
    expect(land("c", {}, { above: "a" })).toEqual({ track: "c" });
  });

  test("is the track that the new one comes in front of", () => {
    // It's taken at that time.
    expect(land("c", {}, { track: "a" })).toEqual({ track: "c" });
    expect(land("back", {}, { track: "a" })).toEqual({ above: "a" });
    expect(land("a", { start: 32, end: 38 }, { track: "a" })).toEqual({ above: "a" });
    expect(land("b", {}, { above: "c" })).toEqual({ above: "c" });
    expect(land("b", {}, { above: "back" })).toEqual({ above: "back" });
    expect(land("c", {}, { above: null })).toEqual({ above: null });
  });
});

describe("moving a layer to another track with the keys", () => {
  const on = (layers: readonly Layer[] | null) => layers && tracksOf(layers).map(({ layers }) => layers.map(({ id }) => id).join(" "));
  const layers = [recording, layer("a", { start: 10, end: 20 }), layer("b", { start: 50, end: 60 })];

  test("goes through every place there is, and back", () => {
    let now: Layer[] = layers;
    const go = (direction: 1 | -1) => {
      const next = shifted(now, find(now, "a"), direction, whole, `new ${on(now)}`);
      if (next) now = next;
      return on(next);
    };
    expect(go(1)).toEqual(["recording", "a b"]);
    expect(go(1)).toEqual(["recording", "b", "a"]);
    expect(go(1)).toBeNull();
    expect(go(-1)).toEqual(["recording", "a b"]);
    expect(go(-1)).toEqual(["recording", "a", "b"]);
    expect(go(-1)).toEqual(["a", "recording", "b"]);
    expect(go(-1)).toBeNull();
  });

  test("passes tracks where something else is seen then", () => {
    const taken = [recording, layer("a", { start: 10, end: 20 }), layer("b", { start: 15, end: 60 })];
    expect(on(shifted(taken, taken[1], 1, whole, "new"))).toEqual(["recording", "b", "a"]);
    expect(on(shifted(taken, taken[2], -1, whole, "new"))).toEqual(["recording", "b", "a"]);
  });
});

describe("the ends of the parts of the recording", () => {
  const near = (time: number) => endNear([0, 30, 31], 100, time, 1);

  test("are taken from inside the part", () => {
    expect([0.5, 29.5, 31.5, 99.5].map(near)).toEqual([
      { part: 0, side: -1 },
      { part: 0, side: 1 },
      { part: 2, side: -1 },
      { part: 2, side: 1 },
    ]);
    for (const time of [2, 15, 28, 60, 102, -2]) expect(near(time)).toBeUndefined();
  });

  test("are taken from a little outside where nothing is beside them", () => {
    expect([near(-0.5), near(100.5)]).toEqual([{ part: 0, side: -1 }, { part: 2, side: 1 }]);
  });

  test("can't be told apart in a part that is too short", () => {
    for (const time of [30, 30.5, 30.9]) expect(near(time)).toBeUndefined();
  });
});
