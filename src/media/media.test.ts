import { describe, expect, test } from "vitest";
import { blockEnd, hasSpeech } from "../asr/blocks.ts";
import { SPEECH_STEP } from "../pipeline/second-look.ts";
import { Recording } from "./read.ts";
import { Resampler } from "./resample.ts";

const tone = (rate: number, seconds: number, hz: number) =>
  Float32Array.from({ length: Math.round(rate * seconds) }, (_, i) => Math.sin((2 * Math.PI * hz * i) / rate));

function resample(input: Float32Array, rate: number, piece: number): Float32Array {
  const r = new Resampler(rate, 16_000);
  const out: number[] = [];
  for (let at = 0; at < input.length; at += piece) out.push(...r.push(input.slice(at, at + piece)));
  out.push(...r.finish());
  return Float32Array.from(out);
}
const loudness = (x: Float32Array) => Math.sqrt(x.reduce((sum, v) => sum + v * v, 0) / x.length);

describe("resampling to 16 kHz", () => {
  test.each([8000, 11_025, 16_000, 22_050, 32_000, 44_100, 48_000, 96_000])("a 1 kHz tone at %i Hz comes out the same", (rate) => {
    const out = resample(tone(rate, 0.5, 1000), rate, 1024);
    const expected = tone(16_000, 0.5, 1000);
    expect(Math.abs(out.length - expected.length)).toBeLessThanOrEqual(1);
    const inner = expected.subarray(200, 7800);
    expect(loudness(inner.map((v, i) => v - out[200 + i]))).toBeLessThan(0.002);
  });

  test("sound above 8 kHz is removed instead of folded back", () => {
    expect(loudness(resample(tone(48_000, 0.5, 11_000), 48_000, 1024).subarray(200, 7800))).toBeLessThan(0.001);
  });

  test("the size of the pieces makes no difference", () => {
    const input = tone(44_100, 0.3, 700);
    const [a, b] = [resample(input, 44_100, 1152), resample(input, 44_100, 7)];
    expect(a.length).toBe(b.length);
    expect(loudness(a.map((v, i) => v - b[i]))).toBeLessThan(1e-6);
  });
});

describe("blocks", () => {
  const speech = (seconds: number, pauses: [number, number][]) =>
    Float32Array.from({ length: Math.round(seconds / SPEECH_STEP) }, (_, i) => (pauses.some(([a, b]) => i * SPEECH_STEP >= a && i * SPEECH_STEP < b) ? 0.05 : 0.95));

  test("end in the longest pause", () => {
    const s = speech(100, [
      [50, 50.4],
      [61, 62],
      [70, 70.3],
    ]);
    const end = blockEnd(s, 0, s.length, false);
    expect((end ?? 0) * SPEECH_STEP).toBeCloseTo(61.5, 1);
  });

  test("wait for more of the recording, and take the rest at its end", () => {
    const s = speech(50, [[46, 47]]);
    expect(blockEnd(s, 0, s.length, false)).toBeNull();
    expect(blockEnd(s, 0, s.length, true)).toBe(s.length);
  });

  test("speech without any pause is cut all the same", () => {
    const s = speech(200, []);
    const end = (blockEnd(s, 0, s.length, true) ?? 0) * SPEECH_STEP;
    expect(end).toBeGreaterThan(44.9);
    expect(end).toBeLessThan(75.1);
  });

  test("silence is noticed", () => {
    const s = speech(10, [[0, 9.9]]);
    expect(hasSpeech(s, 0, s.length)).toBe(false);
    expect(hasSpeech(speech(10, []), 0, 300)).toBe(true);
  });

  test("custom block windows cut early for faster first-block streaming", () => {
    const s = speech(60, [
      [21, 22],
      [42, 43],
    ]);
    const end = blockEnd(s, 0, s.length, false, 18, 30);
    expect((end ?? 0) * SPEECH_STEP).toBeCloseTo(21.5, 1);
  });
});

test("a recording grows, can be cut, and becomes a WAV file", async () => {
  const r = new Recording(0);
  for (let i = 0; i < 5; i++) r.push(new Int16Array(16_000).fill(i));
  expect(r.seconds).toBe(5);
  expect([...new Set(r.slice(1, 3))]).toEqual([1, 2]);
  const wav = new DataView(await r.toWav().arrayBuffer());
  expect(wav.byteLength).toBe(44 + 5 * 32_000);
  expect(wav.getUint32(24, true)).toBe(16_000);
  expect(wav.getInt16(44 + 3 * 32_000, true)).toBe(3);
});
