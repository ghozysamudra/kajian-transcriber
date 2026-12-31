import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, test } from "vitest";
import manifest from "../models/manifest.json" with { type: "json" };
import { voiceUntil } from "../pipeline/recitation.ts";
import type { Word } from "../pipeline/types.ts";
import { readCorpus } from "../quran/corpus.ts";
import { align, type Said } from "./align.ts";
import { nextChunk, timedBy, untimed } from "./chunks.ts";
import { FRAMES, featuresOf } from "./features.ts";
import { readModel } from "./model.ts";

const { file, size, sha256 } = manifest.own.aligner;
const packed = readFileSync(new URL(`../../public/${file}`, import.meta.url));
const model = readModel(new Uint8Array(gunzipSync(packed)));
const corpus = readCorpus(readFileSync(new URL("../quran/quran-simple.txt", import.meta.url), "utf8"));

/** The most typical moment of a mixture. */
function typical(mixture: number): number[] {
  let best = model.starts[mixture];
  for (let i = best; i < model.starts[mixture + 1]; i++) if (model.peaks[i] > model.peaks[best]) best = i;
  return Array.from(model.means.subarray(best * model.size, (best + 1) * model.size));
}

/** What the model expects to hear when these sounds are made one after another, each part of them for so many moments. */
function sing(sounds: number[], moments = 4): number[] {
  return sounds.flatMap((sound, i) => {
    const [left, right] = [sounds[i - 1] ?? model.silence, sounds[i + 1] ?? model.silence];
    const parts = [...new Set(model.statesOf(sound).map(({ part }) => part))];
    return parts.flatMap((part) => {
      const moment = typical(model.mixtureOf(left, sound, right, part));
      return Array.from({ length: moments }, () => moment).flat();
    });
  });
}

const wayOf = (word: string) => (model.waysOf(word) as number[][])[0];
const anywhere = (text: string, to: number, about: number): Said => ({ ways: model.waysOf(text), from: 0, to, about });

describe("the model", () => {
  test("is the file that the app asks for", () => {
    expect(packed.length).toBe(size);
    expect(createHash("sha256").update(packed).digest("hex")).toBe(sha256);
  });

  test("knows how every word of the Qur'an is said", () => {
    const unknown = new Set(corpus.words.filter((word) => !model.waysOf(word)?.every((way) => way.length > 0)));
    // The basmala at the start of a surah is written like this in two of them.
    unknown.delete("بِّسْمِ");
    expect([...unknown]).toEqual([]);
  });
});

describe("features", () => {
  let seed = 1;
  const noise = () => (seed = (seed * 48_271) % 2_147_483_647) / 2_147_483_647 - 0.5;
  /** A second of a tone in noise. */
  const second = Int16Array.from({ length: 16_000 }, (_, i) => 4000 * Math.sin(i / 9) + 6000 * noise());

  test("are made a hundred times a second", () => {
    expect(FRAMES).toBe(100);
    expect(Math.abs(featuresOf(model, second).length / model.size - FRAMES)).toBeLessThanOrEqual(2);
  });

  test("don't depend on how loud the recording is", () => {
    const [loud, soft] = [featuresOf(model, second), featuresOf(model, second.map((v) => v / 4))];
    const apart = loud.reduce((most, v, i) => Math.max(most, Math.abs(v - soft[i])), 0);
    expect(apart).toBeLessThan(0.05);
  });
});

describe("aligning", () => {
  const words = ["قُلْ", "هُوَ", "اللَّهُ", "أَحَدٌ"];

  test("finds where each word starts", () => {
    const pause = Array.from({ length: 6 }, () => sing([model.silence], 1)).flat();
    const all: number[] = [...pause];
    const starts = words.map((word, i) => {
      const start = all.length / model.size / FRAMES;
      all.push(...sing(wayOf(word), 6));
      if (i === 1) all.push(...pause);
      return start;
    });
    all.push(...pause);
    const end = all.length / model.size / FRAMES;
    // They were recognized half a second late.
    const heard = align(model, Float32Array.from(all), words.map((word, i) => anywhere(word, end, starts[i] + 0.5)));
    expect(heard).not.toBeNull();
    heard?.forEach(({ start }, i) => expect(Math.abs(start - starts[i])).toBeLessThan(0.1));
    // The pause belongs to neither of the words beside it.
    expect((heard?.[2].start ?? 0) - (heard?.[1].end ?? 0)).toBeGreaterThan(0.2);
  });

  test("gives up when there is no room for the words", () => {
    expect(align(model, Float32Array.from(sing([model.silence])), words.map((word) => anywhere(word, 0.1, 0)))).toBeNull();
  });
});

describe("the words that are timed together", () => {
  const word = (text: string, start: number, quran?: string, more: Partial<Word> = {}): Word => ({ text, start, end: start + 0.5, lang: quran ? "ar" : "id", conf: 0, ...(quran && { quran }), ...more });
  const verse = (count: number, from: number, more?: Partial<Word>) => Array.from({ length: count }, (_, i) => word("قُلْ", from + i, "112:1", more));
  const reference = (start: number) => word("(QS Al-Ikhlas: 1)", start, "112:1", { lang: "id" });

  test("are those of verses only", () => {
    expect(nextChunk([word("Allah", 0), word("berfirman", 1)])).toBeNull();
    expect(nextChunk([word("Allah", 0), reference(1)])).toBeNull();
    const words = [word("berfirman", 0), ...verse(4, 1), reference(5.5), word("maka", 8)];
    const chunk = nextChunk(words);
    expect(chunk?.places).toEqual([1, 2, 3, 4]);
    expect(untimed(words)).toBe(4);
    // Between what is said before and after them.
    expect(chunk?.start).toBeGreaterThanOrEqual(0.5);
    expect(chunk?.end).toBeLessThanOrEqual(8);
  });

  test("aren't too many, and have some others beside them", () => {
    let words = verse(60, 1);
    const sizes: number[] = [];
    for (let chunk = nextChunk(words); chunk; chunk = nextChunk(words)) {
      sizes.push(chunk.wanted.size);
      expect(chunk.end - chunk.start).toBeLessThan(75);
      const { start } = chunk;
      const by = timedBy(words, chunk, chunk.said.map(({ about = 0 }) => ({ start: about - 0.3, end: about + 0.2 })), (w) => w.end);
      expect(start).toBeGreaterThanOrEqual(0);
      words = words.map((w) => by.get(w) ?? w);
    }
    expect(sizes.reduce((a, b) => a + b)).toBe(60);
    expect(Math.max(...sizes)).toBeLessThanOrEqual(24);
    expect(words.every((w, i) => w.timed && Math.abs(w.start - (0.7 + i)) < 0.001)).toBe(true);
  });

  test("keep their text, and take their references along", () => {
    const words = [...verse(2, 10), reference(11.5), word("maka", 13)];
    const chunk = nextChunk(words);
    if (!chunk) throw new Error("No chunk.");
    const by = timedBy(words, chunk, [{ start: 1, end: 1.5 }, { start: 1.6, end: 4.6 }], (w) => w.end);
    const [first, last, cited, next] = words.map((w) => by.get(w) ?? w);
    expect(first).toMatchObject({ text: "قُلْ", quran: "112:1", timed: true, start: chunk.start + 1 });
    expect(cited).toMatchObject({ text: "(QS Al-Ikhlas: 1)", start: last.end });
    expect(cited.end).toBeGreaterThanOrEqual(cited.start);
    expect(cited.end).toBeLessThanOrEqual(Math.max(next.start, last.end));
    expect(next).toBe(words[3]);
  });

  test("end with the voice, not with its echo, unless the next word follows at once", () => {
    const words = verse(3, 10);
    const chunk = nextChunk(words);
    if (!chunk) throw new Error("No chunk.");
    const heard = [{ start: 1, end: 2 }, { start: 2, end: 4 }, { start: 4, end: 7 }];
    const by = timedBy(words, chunk, heard, (w) => w.end - (w.start - chunk.start < 2 ? 0.1 : 1));
    const ends = words.map((w) => (by.get(w)?.end ?? 0) - chunk.start);
    [2, 3, 6].forEach((end, i) => expect(ends[i]).toBeCloseTo(end));
  });

  test("keep their times when they weren't found, and aren't looked for again", () => {
    const words = verse(2, 10);
    const chunk = nextChunk(words);
    if (!chunk) throw new Error("No chunk.");
    const by = timedBy(words, chunk, null, (w) => w.end);
    const after = words.map((w) => by.get(w) ?? w);
    expect(after.map(({ start, end, timed }) => [start, end, timed])).toEqual([
      [10, 10.5, false],
      [11, 11.5, false],
    ]);
    expect(nextChunk(after)).toBeNull();
  });
});

test("the voice falls silent before its echo does", () => {
  // A second of speech, and a second in which the echo fades.
  const peaks = Uint8Array.from({ length: 60 }, (_, i) => (i < 20 ? 200 : i < 40 ? 80 - 4 * (i - 20) : 0));
  const end = voiceUntil(peaks, { start: 0, end: 2 });
  expect(end).toBeGreaterThanOrEqual(1);
  expect(end).toBeLessThan(1.4);
  // It isn't known yet how loud the end is.
  expect(voiceUntil(peaks, { start: 2, end: 4 })).toBe(4);
});
