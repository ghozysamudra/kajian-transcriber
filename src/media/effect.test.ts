import { describe, expect, test } from "vitest";
import { Convolver } from "./convolve.ts";
import { answerOf, EFFECT_KINDS, levelsOf } from "./effect.ts";

const ROOMS = EFFECT_KINDS.filter((kind) => kind !== "none");
const RATE = 16_000;
const BLOCK = 2048;

const loudness = (sound: ArrayLike<number>, from = 0, to = sound.length) => Math.sqrt(Array.from(sound).slice(from, to).reduce((sum, v) => sum + v * v, 0) / (to - from));
const decibels = (a: number, b: number) => 20 * Math.log10(a / b);
/** The same numbers every time, between -1 and 1. */
const numbers = (length: number, seed = 7) => Float32Array.from({ length }, (_, i) => Math.sin(seed * (i + 1) ** 2));

/** What both ears hear of a sound, block by block. */
function heard(answer: ReturnType<typeof answerOf>, sound: Float32Array, block: number): [number[], number[]] {
  const convolver = new Convolver(answer, block);
  const ears: [number[], number[]] = [[], []];
  for (let at = 0; at < sound.length; at += block) {
    const piece = sound.subarray(at, at + block);
    for (const [i, ear] of convolver.next(piece).entries()) ears[i].push(...ear.subarray(0, piece.length));
  }
  return ears;
}

describe("the answer of a room to all that is said", () => {
  test("is every sound's own answer, one on top of the other", () => {
    const [left, right, sound] = [numbers(45, 2), numbers(45, 3), numbers(83, 5)];
    const byHand = (answer: Float32Array) => Array.from(sound, (_, i) => answer.reduce((sum, v, k) => sum + v * (sound[i - k] ?? 0), 0));
    // Blocks that are shorter than the answer, and the last one is shorter than the others.
    for (const block of [8, 32, 128]) {
      const ears = heard([left, right], sound, block);
      for (const [i, answer] of [left, right].entries()) expect(ears[i]).toEqual(byHand(answer).map((v) => expect.closeTo(v, 5)));
    }
  });

  test.each(ROOMS)("%s: is as loud as the voice", (kind) => {
    // Someone who recites: a tone that goes up and down and trembles, as an “a”, with pauses.
    let turn = 0;
    const voice = Float32Array.from({ length: 6 * RATE }, (_, i) => {
      const time = i / RATE;
      turn += (2 * Math.PI * (180 + 50 * Math.sin(2.5 * time) + 6 * Math.sin(35 * time))) / RATE;
      return [0.5, 1, 1, 0.8, 0.5, 0.3, 0.3, 0.2].reduce((sum, loud, k) => sum + loud * Math.sin((k + 1) * turn), 0) * Math.max(0, Math.sin(9 * time)) * 0.2;
    });
    for (const ear of heard(answerOf(kind, RATE), voice, BLOCK)) expect(Math.abs(decibels(loudness(ear, 3 * RATE), loudness(voice, 3 * RATE)))).toBeLessThan(3);
  });
});

describe("the answer of a room to a clap", () => {
  test.each(ROOMS)("%s: comes after the start of a word, and is over at its end", (kind) => {
    for (const ear of answerOf(kind, RATE)) {
      expect(loudness(ear, 0, 0.05 * RATE)).toBe(0);
      expect(decibels(loudness(ear, ear.length - 0.1 * RATE), loudness(ear, 0.05 * RATE, 0.35 * RATE))).toBeLessThan(-45);
      expect(ear.length / RATE).toBeLessThan(6);
    }
  });

  test.each(ROOMS)("%s: is the same in the preview and in a saved video, and not the same for both ears", (kind) => {
    const [left, right] = answerOf(kind, RATE);
    expect(answerOf(kind, RATE)).toEqual([left, right]);
    const alike = left.reduce((sum, v, i) => sum + v * right[i], 0) / left.length / loudness(left) / loudness(right);
    expect(Math.abs(alike)).toBeLessThan(kind === "echo" ? 0.95 : 0.1);
  });

  test("echo: the voice comes back again and again, softer every time", () => {
    const [ear] = answerOf("echo", RATE);
    const loud = [1, 2, 3, 4].map((n) => Math.max(...ear.subarray((0.42 * n - 0.002) * RATE, (0.42 * n + 0.004) * RATE)));
    for (let i = 1; i < loud.length; i++) expect(loud[i]).toBeLessThan(loud[i - 1] * 0.6);
    expect(loud[0]).toBeGreaterThan(5 * loudness(ear, 0.5 * RATE, 0.8 * RATE));
  });
});

test("a voice and its answer are about as loud together as the voice was", () => {
  for (const amount of [0.05, 0.3, 1]) {
    const { voice, answer } = levelsOf({ kind: "studio", amount });
    expect(Math.hypot(voice, answer)).toBeCloseTo(1, 10);
    expect(answer / voice).toBeCloseTo(amount, 10);
  }
  expect(levelsOf({ kind: "none", amount: 0.5 })).toEqual({ voice: 1, answer: 0 });
});
