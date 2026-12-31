import { describe, expect, test } from "vitest";
import type { Cue } from "../pipeline/cues.ts";
import { isArabic } from "../pipeline/text.ts";
import type { Word } from "../pipeline/types.ts";
import { STYLE_DEFAULTS } from "../style/style.ts";
import { type Placed, toAss } from "./ass.ts";
import { audioFrameTimes, containRect, cueBounds, outputDimensions, parseClock, spokenWordAt } from "./draw.ts";
import { toSrt, toText, toVtt } from "./plain.ts";

/** One word a second. */
const say = (text: string): Word[] =>
  text.split(" ").map((t, i) => ({ text: t, start: i, end: i + 0.8, lang: isArabic(t) ? "ar" : "id", conf: 0 }));
const whole = (words: Word[]): Cue[] => [{ from: 0, to: words.length, start: 0, end: words.length }];

/** One line, its words in the order given from left to right. */
const place = (words: Word[], order: number[], rtl: boolean): Placed[] => [
  {
    box: { x: 10, y: 20, width: 300, height: 40 },
    lines: [
      {
        left: 0,
        right: order.length * 50,
        baseline: 700,
        rtl,
        words: order.map((index, i) => ({ index, at: index, text: words[index].text, arabic: isArabic(words[index].text), rect: { x: i * 50, y: 660, width: 45, height: 50 } })),
      },
    ],
  },
];
const frame = { width: 1280, height: 720 };
/** The text of an event without its tags. */
const texts = (ass: string, style: RegExp) =>
  ass
    .split("\r\n")
    .filter((l) => l.startsWith("Dialogue") && style.test(l.split(",")[3]))
    .map((l) => l.split(",").slice(9).join(",").replace(/\{[^}]*\}/g, "").replace(/[\u202b\u202c]/g, ""));

describe("styled subtitles", () => {
  test("an Arabic phrase stays one piece, so that players join and order its letters themselves", () => {
    const words = say("baca قل هو الله");
    const ass = toAss(words, whole(words), place(words, [0, 3, 2, 1], false), STYLE_DEFAULTS, frame, "t");
    expect(texts(ass, /^Latin$/)).toEqual(["baca قل هو الله"]);
  });

  test("with the spoken word marked, Arabic words are given from left to right", () => {
    const words = say("baca قل هو الله");
    const ass = toAss(words, whole(words), place(words, [0, 3, 2, 1], false), { ...STYLE_DEFAULTS, highlight: "color" }, frame, "t");
    expect(texts(ass, /^Latin$/)).toEqual(["baca الله هو قل"]);
    expect(ass).toContain("\\t(1000,1001,\\1c&H3FD2FF&)\\t(2000,2001,\\1c&HFFFFFF&)}\u202bقل\u202c");
  });

  test("signs that the font of the Qur'an leaves blank are written in another font, and stay in their place", () => {
    const words = say("نعم، رحمكم الله؟");
    const ass = toAss(words, whole(words), place(words, [2, 1, 0], true), STYLE_DEFAULTS, frame, "t");
    // From left to right.
    expect(texts(ass, /^Arabic$/)).toEqual(["\\h؟ رحمكم الله،نعم"]);
    expect(ass).toContain("\\fnNoto Naskh Arabic}\u202b؟\u202c");
    expect(toAss(words, whole(words), place(words, [2, 1, 0], true), { ...STYLE_DEFAULTS, arabicFont: "Amiri" }, frame, "t")).not.toContain("\\fn");
  });

  test("a comma after a Latin phrase stands on its left in a line that reads from right to left", () => {
    const words = say("قال الشيخ ya ikhwan, اتقوا الله");
    const ass = toAss(words, whole(words), place(words, [5, 4, 2, 3, 1, 0], true), STYLE_DEFAULTS, frame, "t");
    expect(texts(ass, /^Arabic$/)).toEqual(["\\hاتقوا الله ,ya ikhwan قال الشيخ"]);
  });

  test("boxes are drawn where the preview has them", () => {
    const words = say("satu dua");
    const ass = toAss(words, whole(words), place(words, [0, 1], false), { ...STYLE_DEFAULTS, box: true, highlight: "box" }, frame, "t");
    expect(ass).toContain("Dialogue: 0,0:00:00.00,0:00:02.00,Box,,0,0,0,,{\\pos(10,20)\\p4}m ");
    expect(ass.match(/^Dialogue: 1,.*,Spoken,/gm)).toHaveLength(2);
    expect(ass).not.toContain("shadow,,");
  });

  test("text cannot turn into tags", () => {
    const words = say("{\\b1}tebal");
    expect(toAss(words, whole(words), place(words, [0], false), STYLE_DEFAULTS, frame, "t")).toContain("}(/b1)tebal");
  });
});

describe("plain files", () => {
  const words = say("Baca قل هو الله. Selesai").map((w, i) => ({ ...w, start: i + 3599, end: i + 3599.8 }));
  const cues: Cue[] = [
    { from: 0, to: 4, start: 3599, end: 3602.8 },
    { from: 4, to: 5, start: 3603, end: 3604 },
  ];
  test("SRT", () => {
    expect(toSrt(words, cues).replace(/\u200f/g, "")).toBe(
      "1\r\n00:59:59,000 --> 01:00:02,800\r\nBaca قل هو الله.\r\n\r\n2\r\n01:00:03,000 --> 01:00:04,000\r\nSelesai\r\n",
    );
  });
  test("WebVTT", () => {
    expect(toVtt(words, cues)).toMatch(/^WEBVTT\n\n00:59:59\.000 --> 01:00:02\.800\n/);
  });
  test("transcript with times", () => {
    expect(toText(words, { times: true })).toMatch(/^\[59:59\] Baca/);
  });
});

describe("video export helpers", () => {
  test("outputDimensions keeps even H.264 sizes and scales down cleanly", () => {
    expect(outputDimensions({ width: 1920, height: 1080 }, "16:9", "original")).toEqual({ width: 1920, height: 1080 });
    expect(outputDimensions({ width: 1920, height: 1080 }, "16:9", "720p")).toEqual({ width: 1280, height: 720 });
    expect(outputDimensions({ width: 1080, height: 1920 }, "9:16", "720p")).toEqual({ width: 720, height: 1280 });
    expect(outputDimensions({ width: 853, height: 481 }, "16:9", "original")).toEqual({ width: 854, height: 482 });
    expect(outputDimensions(undefined, "9:16", "1080p")).toEqual({ width: 1080, height: 1920 });
    expect(outputDimensions(undefined, "1:1", "720p")).toEqual({ width: 720, height: 720 });
  });

  test("parseClock reads mm:ss, h:mm:ss and seconds, rejecting invalid inputs", () => {
    expect(parseClock("0:00")).toBe(0);
    expect(parseClock("24:11")).toBe(1451);
    expect(parseClock("1:02:03")).toBe(3723);
    expect(parseClock("90")).toBe(90);
    expect(parseClock("1:65")).toBeNull();
    expect(parseClock("")).toBeNull();
    expect(parseClock("abc")).toBeNull();
  });

  test("audioFrameTimes covers every subtitle and word transition with bounded gaps", () => {
    const words = say("satu dua tiga");
    const cues: Cue[] = [{ from: 0, to: 3, start: 0.2, end: 2.8 }];
    const plain = audioFrameTimes(words, cues, "none", 0, 4, 0.5);
    expect(plain[0]).toBe(0);
    expect(plain).toContain(0.2);
    expect(plain).toContain(2.8);
    for (let i = 1; i < plain.length; i++) {
      expect(plain[i] - plain[i - 1]).toBeLessThanOrEqual(0.501);
      expect(plain[i] - plain[i - 1]).toBeGreaterThanOrEqual(1 / 60 - 1e-9);
    }
    const marked = audioFrameTimes(words, cues, "color", 0, 4, 0.5);
    expect(marked).toContain(1);
    expect(marked).toContain(2);
    expect(spokenWordAt(words, cues[0], 1.2, "color")).toBe(1);
    expect(spokenWordAt(words, cues[0], 1.2, "none")).toBe(-1);

    // Default maxStep=2 produces significantly fewer redundant heartbeat frames on steady stretches.
    const defaultSteps = audioFrameTimes(words, cues, "none", 0, 10);
    const fineSteps = audioFrameTimes(words, cues, "none", 0, 10, 0.5);
    expect(defaultSteps.length).toBeLessThan(fineSteps.length);
  });

  test("containRect preserves aspect ratio, snaps 1px rounding, and flags letterboxing accurately", () => {
    expect(containRect(1920, 1080, 1920, 1080)).toEqual({ x: 0, y: 0, width: 1920, height: 1080, letterboxed: false });
    expect(containRect(3840, 2160, 1280, 720)).toEqual({ x: 0, y: 0, width: 1280, height: 720, letterboxed: false });
    // Odd source dimensions rounded to even output snap cleanly without 1-px bars.
    expect(containRect(853, 481, 854, 482)).toEqual({ x: 0, y: 0, width: 854, height: 482, letterboxed: false });
    // 4:3 inside 16:9 gets centered pillarboxes.
    const pillar = containRect(1440, 1080, 1920, 1080);
    expect(pillar).toEqual({ x: 240, y: 0, width: 1440, height: 1080, letterboxed: true });
    // Ultrawide inside 16:9 gets centered letterboxes.
    const letter = containRect(2560, 1080, 1920, 1080);
    expect(letter).toEqual({ x: 0, y: 135, width: 1920, height: 810, letterboxed: true });
  });

  test("cueBounds encloses box, words, outline/shadow margins and stays clamped inside the frame", () => {
    const words = say("baca قل هو الله");
    const [p] = place(words, [0, 3, 2, 1], false);
    const b = cueBounds(p, { ...STYLE_DEFAULTS, outline: 12, shadow: 60 }, frame);
    expect(b.x).toBeGreaterThanOrEqual(0);
    expect(b.y).toBeGreaterThanOrEqual(0);
    expect(b.x + b.width).toBeLessThanOrEqual(frame.width);
    expect(b.y + b.height).toBeLessThanOrEqual(frame.height);
    // Covers both box and line words.
    expect(b.x).toBeLessThanOrEqual(p.box.x);
    expect(b.y).toBeLessThanOrEqual(p.box.y);
    expect(b.x + b.width).toBeGreaterThanOrEqual(p.lines[0].right);
    expect(b.y + b.height).toBeGreaterThanOrEqual(710);
  });
});
