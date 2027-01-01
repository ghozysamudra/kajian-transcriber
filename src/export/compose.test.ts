import { describe, expect, test } from "vitest";
import { timesBetween } from "./compose.ts";
import { answerOf, levelsOf } from "../media/effect.ts";
import { addTo, MIX, piecesOfLayer, piecesOfParts, roomFor, toEars } from "./mix.ts";

describe("the pictures of a saved video with layers", () => {
  test("are drawn when something changes, as long as nothing moves", () => {
    expect(timesBetween(0, 10, [0, 2, 5, 10, 12], [], 25)).toEqual([2, 5]);
  });

  test("are as many as a video on it has, while it's seen", () => {
    expect(timesBetween(0, 4, [0.5, 1.05, 3], [{ start: 1, end: 1.2 }], 20)).toEqual([0.5, 1, 1.05, 1.1, 1.15000001, 3].map((time) => expect.closeTo(time, 5)));
    expect(timesBetween(0, 2, [], [{ start: 0, end: Infinity }], 30)).toHaveLength(59);
    // The recording shows a new picture after 1/30 s: none is needed in between.
    expect(timesBetween(1, 1 + 1 / 30, [], [{ start: 0, end: 9 }], 30)).toEqual([]);
  });

  test("are never so short that nobody sees them, and what has changed is seen all the same", () => {
    expect(timesBetween(0, 1, [0.004, 0.5, 0.51, 0.995], [], 25)).toEqual([expect.closeTo(1 / 60, 5), 0.51]);
    // A recording that moves shows it with its next picture, one with few pictures wouldn't do so for a while.
    for (const rate of [24, 25, 30, 60]) expect(timesBetween(2, 2 + 1 / rate, [2.004, 2 + 0.5 / rate], [], 25)).toEqual([]);
    expect(timesBetween(2, 2.1, [2.004, 2.05], [], 25)).toEqual([expect.closeTo(2 + 1 / 60, 5), 2.05]);
    expect(timesBetween(0, 1, [0.299], [{ start: 0.3, end: 0.35 }], 30)).toEqual([0.3, expect.closeTo(1 / 3, 5)]);
  });
});

describe("the sound of a saved video with layers", () => {
  test("has the parts of the recording one after the other", () => {
    expect(piecesOfParts([{ start: 2, end: 5 }, { start: 9, end: 10 }])).toEqual([{ at: 0, start: 2, end: 5 }, { at: 3, start: 9, end: 10 }]);
  });

  test("repeats that of a video only if it starts again", () => {
    const layer = { shown: { start: 3, end: 12 }, duration: 4 };
    expect(piecesOfLayer(layer, 0, 20)).toEqual([{ at: 3, start: 0, end: 4 }]);
    expect(piecesOfLayer({ ...layer, loop: true }, 0, 20)).toEqual([{ at: 3, start: 0, end: 4 }, { at: 7, start: 0, end: 4 }, { at: 11, start: 0, end: 1 }]);
  });

  test("starts in the middle of a video if that is where the saved part starts", () => {
    const layer = { shown: { start: 3, end: Infinity }, duration: 4, loop: true };
    expect(piecesOfLayer(layer, 5, 8)).toEqual([{ at: 0, start: 2, end: 4 }, { at: 2, start: 0, end: 1 }]);
    expect(piecesOfLayer(layer, 0, 3)).toEqual([]);
    expect(piecesOfLayer({ ...layer, duration: undefined }, 0, 9)).toEqual([]);
  });

  test("is for two ears, whatever it was recorded for", () => {
    const channel = (value: number) => new Float32Array([value, value]);
    expect(toEars([channel(0.5)]).map(([first]) => first)).toEqual([0.5, 0.5]);
    expect(toEars([channel(0.5), channel(0.25)]).map(([first]) => first)).toEqual([0.5, 0.25]);
    // Left, right, middle, low, behind left, behind right.
    const [left, right] = toEars([0.125, 0.25, 0.5, 1, 0.25, 0].map(channel)).map(([first]) => first);
    expect(left).toBeCloseTo(0.125 + (0.5 + 0.25) * Math.SQRT1_2);
    expect(right).toBeCloseTo(0.25 + 0.5 * Math.SQRT1_2);
  });

  test("is added where it belongs, also if it starts before or ends after a block", () => {
    const ear = (...values: number[]) => new Float32Array(values);
    const block = new Float32Array(6).fill(1);
    addTo(block, [ear(1, 2), ear(3, 4)], 2);
    addTo(block, [ear(5, 6), ear(7, 8)], -1);
    expect([...block]).toEqual([7, 9, 1, 1, 2, 4]);
  });

  test("has the answer of a room to what is said, beside what is on it besides that", () => {
    const effect = { kind: "studio", amount: 0.5 } as const;
    const size = 8192;
    const room = roomFor(effect);
    const clap = new Float32Array(2 * size);
    // Only the left one.
    clap[200] = 1;
    const blocks = [clap, new Float32Array(2 * size), new Float32Array(2 * size)].map((voice, i) => {
      const block = new Float32Array(2 * size).fill(0.25);
      room?.(voice, block, (10 - i) * size);
      return block;
    });
    const heard = blocks.flatMap((block) => [...block]);
    const { voice, answer } = levelsOf(effect);
    const ears = answerOf("studio", MIX.sampleRate);
    expect(heard[200]).toBeCloseTo(0.25 + voice, 5);
    for (const at of [100, 101, 2000, 2001, 9000, 9001, 20_000, 20_001]) expect(heard[200 + at]).toBeCloseTo(0.25 + (ears[at % 2][at >> 1] * answer) / 2, 6);
    expect(Math.max(...heard.slice(6000).map((v) => Math.abs(v - 0.25)))).toBeGreaterThan(1e-4);
  });

  test("ends with the video, without a click where a room still answers", () => {
    const size = 8192;
    const room = roomFor({ kind: "mosque", amount: 1 });
    const loud = Array.from({ length: 30 }, (_, i) => {
      const voice = new Float32Array(2 * size);
      if (i < 20) voice.forEach((_, k) => (voice[k] = Math.sin(0.05 * (i * size + (k >> 1))) / 4));
      const block = new Float32Array(2 * size);
      room?.(voice, block, (30 - i) * size);
      return Math.max(...block.slice(-200).map(Math.abs));
    });
    expect(loud[26]).toBeGreaterThan(0.01);
    expect(loud[29]).toBeLessThan(1e-4);
  });

  test("is as it was recorded without an effect", () => {
    expect(roomFor({ kind: "none", amount: 0.5 })).toBeNull();
  });
});
