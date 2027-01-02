import { describe, expect, test } from "vitest";
import { SAMPLE_RATE } from "../engine/wasm.ts";
import { SPEECH_STEP } from "../pipeline/second-look.ts";
import type { HypWord } from "../pipeline/types.ts";
import {
  acousticVoice,
  BandMeter,
  blockActivity,
  conditionAudio,
  dropSeamDuplicate,
  findValley,
  planDecodeChunks,
  speechBandEnergy,
  stitchWords,
  unheardVoiceGaps,
} from "./audio.ts";
import { blockEnd } from "./blocks.ts";

/** Deterministic PRNG for noise tests. */
function makeRand(seed = 1) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return (state / 4294967296) * 2 - 1;
  };
}

/** Synthesizes syllable-modulated voice-band audio (~3 Hz syllable envelope over speech harmonics). */
function modulatedVoice(seconds: number, amplitude = 0.2): Float32Array {
  const n = Math.round(seconds * SAMPLE_RATE);
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    const env = 0.15 + 0.85 * Math.max(0, Math.sin(2 * Math.PI * 2.5 * t));
    const carrier =
      0.5 * Math.sin(2 * Math.PI * 320 * t) +
      0.35 * Math.sin(2 * Math.PI * 780 * t) +
      0.25 * Math.sin(2 * Math.PI * 1650 * t);
    out[i] = amplitude * env * carrier;
  }
  return out;
}

const toInt16 = (x: Float32Array) => Int16Array.from(x, (v) => Math.max(-1, Math.min(1, v)) * 32767);
const word = (text: string, start: number, end: number, conf = -0.1): HypWord => ({ text, start, end, conf });

describe("speech-band energy and acoustic voice activity", () => {
  test("streaming BandMeter matches one-shot speechBandEnergy regardless of chunking", () => {
    const audio = toInt16(modulatedVoice(6));
    const whole = speechBandEnergy(audio);
    const meter = new BandMeter();
    const parts: number[] = [];
    // Feed exact 8s-like multiples of 512 samples
    for (let at = 0; at < audio.length; at += 512 * 25) {
      parts.push(...meter.push(audio.subarray(at, Math.min(audio.length, at + 512 * 25))));
    }
    expect(parts.length).toBe(whole.length);
    for (let i = 0; i < whole.length; i++) expect(parts[i]).toBeCloseTo(whole[i], 5);
  });

  test("detects modulated voice even when very quiet (-45 dB) or buried in noise", () => {
    const rand = makeRand(42);
    const normal = modulatedVoice(12, 0.2);
    const quiet = modulatedVoice(12, 0.0015);
    const noisy = Float32Array.from(normal, (v) => v + rand() * 0.05);

    for (const signal of [normal, quiet, noisy]) {
      const voice = acousticVoice(speechBandEnergy(signal));
      const active = voice.reduce((sum, v) => sum + v, 0);
      expect(active / voice.length).toBeGreaterThan(0.35);
    }
  });

  test("rejects silence, steady hiss, loud white noise, low rumble, AC hum, constant tones, and splices", () => {
    const rand = makeRand(7);
    const n = 15 * SAMPLE_RATE;
    const silence = new Float32Array(n);
    const quietHiss = Float32Array.from({ length: n }, () => rand() * 0.0005);
    const loudWhite = Float32Array.from({ length: n }, () => rand() * 0.15);
    const rumble = new Float32Array(n);
    let lp = 0;
    for (let i = 0; i < n; i++) {
      lp = 0.98 * lp + 0.02 * rand();
      rumble[i] = lp * 1.5;
    }
    const hum = Float32Array.from({ length: n }, (_, i) => 0.1 * Math.sin((2 * Math.PI * 50 * i) / SAMPLE_RATE) + 0.05 * Math.sin((2 * Math.PI * 100 * i) / SAMPLE_RATE));
    const tone = Float32Array.from({ length: n }, (_, i) => 0.15 * Math.sin((2 * Math.PI * 440 * i) / SAMPLE_RATE));
    // Silence-to-hiss splice halfway through
    const splice = new Float32Array(n);
    for (let i = n >> 1; i < n; i++) splice[i] = rand() * 0.02;

    for (const signal of [silence, quietHiss, loudWhite, rumble, hum, tone, splice]) {
      const voice = acousticVoice(speechBandEnergy(signal));
      const activeSeconds = voice.reduce((sum, v) => sum + v, 0) * SPEECH_STEP;
      expect(activeSeconds).toBeLessThan(0.25);
    }
  });

  test("blockActivity distinguishes silence, healthy kajian, collapsed-VAD kajian, and murottal", () => {
    const voiceEnergy = speechBandEnergy(modulatedVoice(16, 0.2));
    const silentEnergy = new Float32Array(voiceEnergy.length);
    const healthyVad = new Float32Array(voiceEnergy.length).fill(0.85);
    const collapsedVad = new Float32Array(voiceEnergy.length).fill(0.05);

    expect(blockActivity(collapsedVad, silentEnergy, 0, silentEnergy.length, false)).toMatchObject({ skip: true, direct: false });
    expect(blockActivity(collapsedVad, silentEnergy, 0, silentEnergy.length, true)).toMatchObject({ skip: true, direct: false });
    expect(blockActivity(healthyVad, voiceEnergy, 0, voiceEnergy.length, false)).toMatchObject({ skip: false, direct: false });
    expect(blockActivity(collapsedVad, voiceEnergy, 0, voiceEnergy.length, false)).toMatchObject({ skip: false, direct: true });
    expect(blockActivity(healthyVad, voiceEnergy, 0, voiceEnergy.length, true)).toMatchObject({ skip: false, direct: true });
  });
});

describe("valley cutting, chunk planning, and seam stitching", () => {
  test("findValley and blockEnd cut at energy valleys when VAD collapses or in murottal", () => {
    const frames = Math.round(40 / SPEECH_STEP);
    const energy = new Float32Array(frames).fill(0.2);
    const valley = Math.round(18 / SPEECH_STEP);
    energy.fill(0.02, valley - 10, valley + 10);
    const flatVad = new Float32Array(frames).fill(0.05);

    expect(Math.abs(findValley(energy, flatVad, Math.round(12 / SPEECH_STEP), Math.round(25 / SPEECH_STEP)) - valley)).toBeLessThanOrEqual(1);
    const end = blockEnd(flatVad, 0, frames, false, 12, 25, { energy, preferValley: true, headroom: 1.2 });
    expect(end).not.toBeNull();
    expect(Math.abs((end as number) - valley)).toBeLessThanOrEqual(1);

    // Without enough headroom for overlap, blockEnd waits while streaming.
    expect(blockEnd(flatVad, 0, Math.round(25.5 / SPEECH_STEP), false, 12, 25, { energy, preferValley: true, headroom: 1.2 })).toBeNull();
  });

  test("planDecodeChunks balances the final split so no tiny sliver is left behind", () => {
    const total = Math.round(28 / SPEECH_STEP);
    const energy = new Float32Array(total).fill(0.15);
    const speech = new Float32Array(total).fill(0.05);
    const cuts = planDecodeChunks(energy, speech, 0, total, 12, 25);
    expect(cuts).toHaveLength(3);
    expect(cuts[1] * SPEECH_STEP).toBeGreaterThanOrEqual(11.9);
    expect((cuts[2] - cuts[1]) * SPEECH_STEP).toBeGreaterThanOrEqual(11.9);
  });

  test("stitchWords and dropSeamDuplicate keep boundary words once without chopping", () => {
    const chunk0 = [word("ربنا", 0.5, 1.0, -0.05), word("وعدتنا", 16.4, 17.1, -0.1), word("على", 17.5, 17.9, -0.1)];
    const chunk1 = [word("وعدتنا", 16.5, 17.2, -0.02), word("على", 17.5, 17.9, -0.05), word("رسلك", 18.2, 18.8, -0.05)];
    const merged = stitchWords([chunk0, chunk1], [0, 16.8, 30]);
    expect(merged.map((w) => w.text)).toEqual(["ربنا", "وعدتنا", "على", "رسلك"]);
    // Keeps the higher-confidence copy of the boundary word.
    expect(merged[1].conf).toBe(-0.02);

    // Single-chunk block with clipStart/clipEnd only keeps words inside its nominal span.
    const clipped = stitchWords([chunk0], [0, 16.8], { clipEnd: true });
    expect(clipped.map((w) => w.text)).toEqual(["ربنا", "وعدتنا"]);

    // Cross-block seam deduplication drops a duplicate leading word while preserving genuine repeats further apart.
    expect(dropSeamDuplicate([word("ربنا", 16.5, 17.0)], [word("ربنا", 16.7, 17.1), word("فاغفر", 17.8, 18.3)]).map((w) => w.text)).toEqual(["فاغفر"]);
    expect(dropSeamDuplicate([word("ربنا", 15.0, 15.5)], [word("ربنا", 18.0, 18.5)]).map((w) => w.text)).toEqual(["ربنا"]);
  });

  test("unheardVoiceGaps finds audible voice stretches missing from words", () => {
    const frames = Math.round(20 / SPEECH_STEP);
    const voice = new Uint8Array(frames).fill(1);
    const words = [word("satu", 0.5, 1.0), word("dua", 1.2, 1.7), word("tiga", 12.0, 12.5)];
    const gaps = unheardVoiceGaps(words, voice, 0, 20);
    expect(gaps.length).toBe(2);
    expect(gaps[0].start).toBeGreaterThan(1.5);
    expect(gaps[0].end).toBeLessThan(12.2);
    expect(gaps[1].start).toBeGreaterThan(12.5);
  });
});

describe("conditionAudio", () => {
  test("boosts very quiet modulated speech even with an isolated click, removes DC, and leaves normal audio or flat hiss alone", () => {
    // Very quiet speech (-45 dB) + a single loud 1ms click
    const quiet = toInt16(modulatedVoice(6, 0.002));
    const rawRms = Math.sqrt(quiet.reduce((s, v) => s + (v / 32768) ** 2, 0) / quiet.length);
    quiet[16_000] = 28_000;
    const boosted = conditionAudio(quiet);
    let sum2 = 0;
    for (let i = 0; i < boosted.length; i++) {
      expect(Math.abs(boosted[i])).toBeLessThanOrEqual(0.9801);
      sum2 += boosted[i] * boosted[i];
    }
    expect(Math.sqrt(sum2 / boosted.length) / rawRms).toBeGreaterThan(40);

    // Normal speech is untouched (aside from Int16->Float32 conversion)
    const normal = toInt16(modulatedVoice(4, 0.3));
    const normOut = conditionAudio(normal);
    for (let i = 0; i < 100; i++) expect(normOut[i]).toBeCloseTo(normal[i] / 32768, 4);

    // DC offset is removed
    const dc = Int16Array.from(normal, (v) => Math.max(-32768, Math.min(32767, v + 6000)));
    const dcOut = conditionAudio(dc);
    const mean = dcOut.reduce((a, b) => a + b, 0) / dcOut.length;
    expect(Math.abs(mean)).toBeLessThan(1e-3);

    // Quiet flat hiss is NOT boosted
    const rand = makeRand(99);
    const hiss = Int16Array.from({ length: 4 * SAMPLE_RATE }, () => Math.round(rand() * 30));
    const hissOut = conditionAudio(hiss);
    let maxHiss = 0;
    for (const v of hissOut) maxHiss = Math.max(maxHiss, Math.abs(v));
    expect(maxHiss).toBeLessThan(0.005);

    // Reuses caller scratch buffer when big enough
    const scratch = new Float32Array(normal.length + 100);
    const view = conditionAudio(normal, scratch);
    expect(view.buffer).toBe(scratch.buffer);
    expect(view.length).toBe(normal.length);
  });
});
