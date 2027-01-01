import { describe, expect, test } from "vitest";
import { type Clip, secondsOf } from "../pipeline/clips.ts";
import { type Layer, positionIn, shownOf } from "./scene.ts";
import { slid, splitLayer, type Target, type Timing, trackOf, tracksOf, withLayer, withTrackAt } from "./tracks.ts";

const layer = (id: string, more: Partial<Layer> = {}): Layer => ({ id, kind: "image", name: id, width: 400, height: 300, x: 50, y: 50, scale: 1, opacity: 1, radius: 0, ...more });
const recording = layer("recording", { kind: "recording" });
const whole: Timing = { length: 100 };

/** The tracks from the back to the front, each with what is on it. */
const on = (layers: readonly Layer[]) => tracksOf(layers).map(({ layers }) => layers.map(({ id }) => id).join(" "));
const find = (layers: readonly Layer[], id: string) => layers.find((layer) => layer.id === id) as Layer;
const shown = (layer: Layer, { clips, length }: Timing = whole) => shownOf(layer, clips, length);
const put = (layers: readonly Layer[], id: string, part: Partial<Layer>, target: Target, timing = whole) => withLayer(layers, { ...find(layers, id), ...part }, target, timing, "new");

describe("tracks of the timeline", () => {
  const layers = [recording, layer("a", { start: 10, end: 20 }), layer("b", { track: "a", start: 30, end: 40 }), layer("c"), layer("d", { start: 0, end: 5 })];

  test("have one layer each, until others are put on them", () => {
    expect(tracksOf([recording, layer("c"), layer("d")]).map(({ id }) => id)).toEqual(["recording", "c", "d"]);
    expect(on(layers)).toEqual(["recording", "a b", "c", "d"]);
  });

  test("keep their layers in the order in which they are seen", () => {
    expect(on(put(layers, "d", {}, { track: "a" }))).toEqual(["recording", "d a b", "c"]);
    expect(on(put(layers, "d", { start: 20, end: 30 }, { track: "a" }))).toEqual(["recording", "a d b", "c"]);
    expect(on(put(layers, "a", { start: 50, end: 60 }, { track: "a" }))).toEqual(["recording", "b a", "c", "d"]);
    // Nothing else is different then.
    expect(put(layers, "a", {}, { track: "a" })).toEqual(layers);
    expect(put(layers, "c", {}, { track: "c" })).toEqual(layers);
  });

  test("have room for one at a time: another gets a new one right in front", () => {
    const moved = put(layers, "d", { start: 15, end: 25 }, { track: "a" });
    expect(on(moved)).toEqual(["recording", "a b", "d", "c"]);
    // It was alone on its own, which goes with it.
    expect(trackOf(find(moved, "d"))).toBe("d");
    const longer = put(layers, "b", { start: 15 }, { track: "a" });
    expect(on(longer)).toEqual(["recording", "a", "b", "c", "d"]);
    expect(trackOf(find(longer, "b"))).toBe("new");
    // The one whose name the track has can leave it too.
    const left = put(layers, "a", {}, { above: "c" });
    expect(on(left)).toEqual(["recording", "b", "c", "a", "d"]);
    expect(new Set(tracksOf(left).map(({ id }) => id)).size).toBe(5);
  });

  test("can be new ones behind all, or in front of any", () => {
    expect(on(put(layers, "d", {}, { above: null }))).toEqual(["d", "recording", "a b", "c"]);
    expect(on(put(layers, "d", {}, { above: "recording" }))).toEqual(["recording", "d", "a b", "c"]);
    // Nothing is on that of the recording besides itself.
    expect(on(put(layers, "d", {}, { track: "recording" }))).toEqual(["recording", "d", "a b", "c"]);
    // Next to itself, it stays.
    expect(put(layers, "c", {}, { above: "c" })).toEqual(layers);
    expect(put(layers, "c", {}, { above: "a" })).toEqual(layers);
  });

  test("move with all that is on them", () => {
    expect(on(withTrackAt(layers, "a", 3))).toEqual(["recording", "c", "d", "a b"]);
    expect(on(withTrackAt(layers, "a", 0))).toEqual(["a b", "recording", "c", "d"]);
    expect(withTrackAt(layers, "a", 1)).toEqual(layers);
  });

  test("have room after a video that is over by itself, which then never lasts longer than until the next", () => {
    const video = layer("v", { kind: "video", start: 10, duration: 8 });
    const layers = [video, layer("b", { start: 50, end: 60 })];
    const moved = put(layers, "b", { start: 18, end: 28 }, { track: "v" });
    expect(on(moved)).toEqual(["v b"]);
    expect(find(moved, "v")).toEqual({ ...video, end: 18 });
    expect(on(put(layers, "b", { start: 17, end: 27 }, { track: "v" }))).toEqual(["v", "b"]);
    // An image has no end of its own.
    expect(on(put([layer("i", { start: 10 }), layers[1]], "b", {}, { track: "i" }))).toEqual(["i", "b"]);
  });

  test("have room where something was cut away, which gets a track of its own", () => {
    // 20 to 40 of the file is cut away, and "b" with it.
    const cut: Timing = { clips: [{ start: 0, end: 20 }, { start: 40, end: 100 }], length: 80 };
    const layers = [layer("a", { start: 10, end: 15 }), layer("b", { track: "a", start: 25, end: 35 }), layer("c", { start: 50, end: 60 })];
    const next = put(layers, "c", { start: 15, end: 20 }, { track: "a" }, cut);
    expect(on(next)).toEqual(["a c b"]);
    const over = put(layers, "c", { start: 18, end: 50 }, { track: "a" }, cut);
    expect(on(over)).toEqual(["a c", "b"]);
    // Something that is seen all the time covers also that.
    expect(on(put([layers[1], layers[2]], "c", { start: undefined, end: undefined }, { track: "a" }, { clips: [{ start: 40, end: 100 }], length: 60 }))).toEqual(["c", "b"]);
  });
});

describe("a layer on the timeline", () => {
  const near = [layer("a", { start: 10, end: 20 }), layer("b", { track: "a", start: 30, end: 40 }), layer("c", { track: "a", start: 55, end: 60 })];
  const video = (more: Partial<Layer> = {}) => layer("v", { kind: "video", start: 20, duration: 10, ...more });
  const slide = (layer: Layer, side: -1 | 0 | 1, by: number, timing = whole) => slid([layer], layer, side, by, timing);

  test("is stretched up to its neighbors, and moved as far as the recording goes", () => {
    const [, b] = near;
    expect(slid(near, b, -1, -15, whole)).toEqual({ ...b, start: 20 });
    expect(slid(near, b, 1, 25, whole)).toEqual({ ...b, end: 55 });
    expect(slid(near, b, 0, -15, whole)).toEqual({ ...b, start: 15, end: 25 });
    expect(slid(near, b, 0, 90, whole)).toEqual({ ...b, start: 90, end: 100 });
    expect(slid(near, b, 0, 3.96, whole, [34], 0.1)).toEqual({ ...b, start: 34, end: 44 });
    expect(slid(near, b, 0, 0.05, whole, [30], 0.1)).toBe(b);
  });

  test("that is seen all the time stays so until it's stretched", () => {
    const always = layer("a");
    expect(slide(always, 0, 5)).toBe(always);
    expect(slide(always, -1, 5)).toEqual({ ...always, start: 5 });
    expect(slide(always, 1, -5)).toEqual({ ...always, end: 95 });
  });

  test("shows the same of its video at the same time when it's stretched", () => {
    expect(slide(video(), -1, 4)).toEqual({ ...video(), start: 24, from: 4 });
    expect(slide(video({ start: 24, from: 4 }), -1, -9)).toEqual({ ...video(), start: 20, from: undefined });
    expect(shown(slide(video({ from: 3, end: 22 }), 1, 90))).toEqual({ start: 20, end: 27 });
    expect(slide(video({ from: 3 }), 0, 5)).toEqual(video({ from: 3, start: 25 }));
    // One that starts again has no end, and no beginning either.
    const again = video({ loop: true, end: 50 });
    expect(slide(again, -1, 13)).toEqual({ ...again, start: 33, from: 3 });
    expect(slide(again, -1, -4)).toEqual({ ...again, start: 16, from: 6 });
    expect(slide(again, -1, -10)).toEqual({ ...again, start: 10, from: undefined });
    expect(slide(again, 1, 30)).toEqual({ ...again, end: 80 });
  });

  test("with a video can go on past the end of the recording, as what it's over by isn't seen", () => {
    expect(slide(video(), 0, 75)).toEqual(video({ start: 95 }));
    expect(slide(video(), 0, 200)).toEqual(video({ start: 99.9 }));
    expect(shown(slide(video({ start: 95 }), 0, -5))).toEqual({ start: 90, end: 100 });
  });

  test("is moved in times of what comes out, and kept in those of the file", () => {
    const cut: Timing = { clips: [{ start: 0, end: 20 }, { start: 40, end: 100 }], length: 80 };
    expect(slide(layer("a", { start: 5, end: 15 }), 0, 20, cut)).toMatchObject({ start: 45, end: 55 });
    // Over the cut, a video goes on for as long as is heard there.
    expect(slide(video({ start: 15 }), -1, 8, cut)).toMatchObject({ start: 43, from: 8 });
  });

  test("is split in two, which show the same as before", () => {
    const layers = [recording, video({ from: 2 }), layer("c")];
    const split = splitLayer(layers, layers[1], 23.5, whole, "w") as Layer[];
    expect(on(split)).toEqual(["recording", "v w", "c"]);
    expect(split[1]).toEqual(video({ from: 2, end: 23.5 }));
    expect(split[2]).toEqual(video({ id: "w", track: "v", from: 5.5, start: 23.5 }));
    expect(split.slice(1, 3).map((one) => shown(one))).toEqual([{ start: 20, end: 23.5 }, { start: 23.5, end: 28 }]);

    const again = video({ loop: true, start: undefined });
    const [, rest] = splitLayer([again], again, 34, whole, "w") as Layer[];
    expect([rest.from, positionIn(rest, 7), shown(rest).end]).toEqual([4, 1, Infinity]);

    const always = layer("a");
    expect(splitLayer([always], always, 40, whole, "b")).toEqual([layer("a", { end: 40 }), layer("a", { id: "b", track: "a", start: 40 })]);
  });

  test("isn't split where there would be nothing to see on one side", () => {
    for (const time of [5, 20, 20.05, 29.95, 30, 50]) expect(splitLayer([video()], video(), time, whole, "w")).toBeNull();
    expect(splitLayer([layer("a")], layer("a"), 99.95, whole, "b")).toBeNull();
  });
});

describe("whatever is done on the timeline", () => {
  /** The same numbers every time. */
  function numbers(seed: number) {
    let state = seed;
    return () => {
      state = (state * 1664525 + 1013904223) % 4294967296;
      return state / 4294967296;
    };
  }
  const DURATION = 120;
  const cutting = (clips: Clip[]): Timing => ({ clips, length: secondsOf(clips) });
  const CUTS: Timing[] = [
    { length: DURATION },
    cutting([{ start: 0, end: 30 }, { start: 50, end: 90 }]),
    cutting([{ start: 12.345, end: 47.001 }, { start: 47.001, end: 60 }, { start: 77.7, end: 120 }]),
    cutting([{ start: 80, end: 81.5 }]),
  ];

  /** Says what is wrong; nothing: on each track, one layer is seen at a time, and all tracks have names of their own. */
  function problemIn(layers: readonly Layer[], count: number): string | undefined {
    if (new Set(layers.map(({ id }) => id)).size !== count || layers.length !== count) return "a layer is lost, or there twice";
    const inverted = layers.find(({ start = 0, end = Infinity }) => end <= start);
    if (inverted) return `${inverted.id} ends at ${inverted.end}, before it starts at ${inverted.start}`;
    const tracks = tracksOf(layers);
    if (new Set(tracks.map(({ id }) => id)).size !== tracks.length) return "two tracks have the same name";
    for (const [at, timing] of CUTS.entries()) {
      for (const { id, layers } of tracks) {
        const seen = layers.map((layer) => ({ ...shown(layer, timing), id: layer.id }));
        for (const [i, { end }] of seen.entries()) {
          const next = seen.slice(i + 1).find((one) => one.end > one.start);
          if (next && next.start < end - 2e-3 && seen[i].start < end) return `on ${id}, ${seen[i].id} ends at ${end}, and ${next.id} starts at ${next.start}, with cut ${at}`;
        }
      }
    }
  }

  test.each([1, 2, 3, 4, 5, 6])("nothing is lost, and no two layers of a track are seen at once (%i)", (seed) => {
    const next = numbers(seed);
    const pick = <T>(list: readonly T[]) => list[Math.floor(next() * list.length)];
    let layers: Layer[] = [
      recording,
      layer("a"),
      layer("b", { start: 10, end: 25 }),
      layer("c", { kind: "video", duration: 14, start: 5 }),
      layer("d", { kind: "video", duration: 6, loop: true, start: 40, end: 70 }),
      layer("e", { kind: "text", start: 90, end: 118 }),
    ];
    for (let step = 0; step < 400; step++) {
      const timing = pick(CUTS);
      const one = pick(layers.filter(({ kind }) => kind !== "recording"));
      const [what, fresh] = [next(), `new ${step}`];
      const own: Target = { track: trackOf(one) };
      const by = (next() - 0.5) * 60;
      const edges = layers.flatMap((other) => Object.values(shown(other, timing))).filter(Number.isFinite);
      const before = layers;
      if (what < 0.15) {
        layers = layers.length < 30 ? (splitLayer(layers, one, next() * timing.length, timing, fresh) ?? layers) : layers;
      } else if (what < 0.45) {
        const target: Target = next() < 0.7 ? { track: pick(tracksOf(layers)).id } : { above: pick([null, ...tracksOf(layers).map(({ id }) => id)]) };
        layers = withLayer(layers, slid(layers, one, 0, by, timing, edges, 1), target, timing, fresh);
      } else if (what < 0.85) {
        const side = pick([-1, 1] as const);
        const stretched = slid(layers, one, side, by, timing, edges, 1);
        layers = withLayer(layers, stretched, own, timing, fresh);
        // There is always room for that.
        expect(trackOf(layers.find(({ id }) => id === one.id) as Layer)).toBe(trackOf(one));
      } else if (what < 0.92) {
        layers = withLayer(layers, { ...one, start: undefined, end: undefined }, own, timing, fresh);
      } else {
        layers = withTrackAt(layers, pick(tracksOf(layers)).id, Math.floor(next() * 6));
      }
      expect(problemIn(layers, before.length + (layers.length > before.length ? 1 : 0)), `step ${step}`).toBeUndefined();
    }
  });
});
