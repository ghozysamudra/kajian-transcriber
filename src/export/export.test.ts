import { describe, expect, test } from "vitest";
import type { Cue } from "../pipeline/cues.ts";
import { isArabic } from "../pipeline/text.ts";
import type { Word } from "../pipeline/types.ts";
import { presenceAt, STYLE_DEFAULTS } from "../style/style.ts";
import { type Placed, toAss } from "./ass.ts";
import { audioFrameTimes, type Canvas2D, containRect, cueBounds, drawSubtitle, outputDimensions, parseClock, resolutionsFor, spokenWordAt, SubtitlePainter, usualResolution } from "./draw.ts";
import { toSrt, toText, toVtt } from "./plain.ts";

/** One word a second. */
const say = (text: string): Word[] =>
  text.split(" ").map((t, i) => ({ text: t, start: i, end: i + 0.8, lang: isArabic(t) ? "ar" : "id", conf: 0 }));
const whole = (words: Word[]): Cue[] => [{ from: 0, to: words.length, start: 0, end: words.length }];

/** One line, its words in the order given from left to right. */
const place = (words: Word[], order: number[], rtl: boolean): Placed[] => [
  {
    boxes: [{ x: 10, y: 20, width: 300, height: 40 }],
    lines: [
      {
        left: 0,
        right: order.length * 50,
        baseline: 700,
        rtl,
        align: "center",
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

  test("signs that a font leaves blank are written in another font, and stay in their place", () => {
    const words = say("نعم، رحمكم الله؟");
    const ass = toAss(words, whole(words), place(words, [2, 1, 0], true), { ...STYLE_DEFAULTS, arabicFont: "LPMQ Isep Misbah" }, frame, "t");
    // From left to right.
    expect(texts(ass, /^Arabic$/)).toEqual(["\\h؟ رحمكم الله،نعم"]);
    expect(ass).toContain("\\fnNoto Naskh Arabic}\u202b؟\u202c");
    expect(toAss(words, whole(words), place(words, [2, 1, 0], true), STYLE_DEFAULTS, frame, "t")).not.toContain("\\fn");
    // Punctuation and ۗ missing in DigitalKhatt IndoPak fall back to Noto Naskh Arabic while keeping its family name in styles.
    const dkWords = say("قَبْلِكَ\u00A0ۗ وَبِالْاٰخِرَةِ؟");
    const dk = toAss(dkWords, whole(dkWords), place(dkWords, [1, 0], true), { ...STYLE_DEFAULTS, arabicFont: "DigitalKhatt IndoPak" }, frame, "t");
    expect(dk).toContain("Style: Arabic,DigitalKhatt IndoPak,");
    expect(dk).toContain("\\fnNoto Naskh Arabic}\u202b؟\u202c");
    expect(dk).toContain("\\fnNoto Naskh Arabic}\u202bۗ\u202c");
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

  test("the spoken word has no outline while it's in its box", () => {
    const words = say("satu dua");
    const marked = (style: Partial<typeof STYLE_DEFAULTS>) => toAss(words, whole(words), place(words, [0, 1], false), { ...STYLE_DEFAULTS, ...style }, frame, "t").match(/^Dialogue: .*,Latin,,.*$/m)?.[0];
    const [first, second] = [...(marked({ highlight: "box" })?.matchAll(/\{([^}]*)\}(?=satu|dua)/g) ?? [])].map(([, tags]) => tags);
    const outline = /^Style: Latin,(?:[^,]*,){15}([\d.]+),/m.exec(toAss(words, whole(words), place(words, [0, 1], false), STYLE_DEFAULTS, frame, "t"))?.[1];
    expect(Number(outline)).toBeGreaterThan(0);
    expect(first).toMatch(new RegExp(`\\\\1c&H[0-9A-F]+&\\\\bord0\\\\t\\(1000,1001,\\\\1c&HFFFFFF&\\\\bord${outline}\\)$`));
    expect(second).toMatch(/\\t\(1000,1001,\\1c&H[0-9A-F]+&\\bord0\)$/);
    // Without an outline there is none to come back, and a word in another color keeps its own.
    expect(marked({ highlight: "box", outline: 0 })).not.toContain("\\bord");
    expect(marked({ highlight: "color" })).not.toContain("\\bord");
  });

  test("a weight between regular and bold is said in the text, as renderers only take these two from a style", () => {
    const words = say("satu قل dua");
    const weights = (weight: number) => {
      const ass = toAss(words, whole(words), place(words, [0, 1, 2], false), { ...STYLE_DEFAULTS, weight, shadow: 0 }, frame, "t");
      return [/^Style: Latin,(?:[^,]*,){6}(-?\d+),/m.exec(ass)?.[1], ass.match(/\{[^}]*\}/g)?.map((tags) => /\\b(\d+)/.exec(tags)?.[1])];
    };
    // The place, then a piece in each script. The Arabic font has one weight only.
    expect(weights(400)).toEqual(["0", [undefined, undefined, undefined, undefined]]);
    expect(weights(500)).toEqual(["0", [undefined, "500", undefined, "500"]]);
    expect(weights(700)).toEqual(["-1", [undefined, undefined, undefined, undefined]]);
    expect(weights(800)).toEqual(["-1", [undefined, "800", undefined, "800"]]);
  });

  test("a shadow is in the same pieces as its text, and a word in its box has none", () => {
    const words = say("قل هو الله");
    const events = (style: Partial<typeof STYLE_DEFAULTS>) => {
      const ass = toAss(words, whole(words), place(words, [2, 1, 0], true), { ...STYLE_DEFAULTS, shadow: 70, ...style }, frame, "t");
      return ["Arabic", "Arabic shadow"].map((name) => new RegExp(`^Dialogue: .*,${name},,.*$`, "m").exec(ass)?.[0] ?? "");
    };
    const pieces = (style: Partial<typeof STYLE_DEFAULTS>) => events(style).map((event) => event.match(/\u202b[^\u202c]*/g)?.map((piece) => piece.slice(1)));
    expect(pieces({})).toEqual([["قل هو الله"], ["قل هو الله"]]);
    expect(pieces({ highlight: "color" })).toEqual([["الله", "هو", "قل"], ["الله", "هو", "قل"]]);
    expect(pieces({ highlight: "box" })).toEqual([["الله", "هو", "قل"], ["الله", "هو", "قل"]]);

    const [, shadow] = events({ highlight: "box" });
    expect(shadow).toContain("\\4a&HFF&\\t(1000,1001,\\4a&H4D&)}\u202bقل");
    expect(shadow).toContain("\\t(1000,1001,\\4a&HFF&)\\t(2000,2001,\\4a&H4D&)}\u202bهو");
    expect(shadow).toContain("\\t(2000,2001,\\4a&HFF&)}\u202bالله");
    expect(events({ highlight: "color" })[1]).not.toContain("\\4a");
  });

  test("a verse apart from its translation has a box of its own, and its own side", () => {
    const words = say("قل هو satu dua");
    const [verse] = place(words, [1, 0], true);
    const [below] = place(words, [2, 3], false);
    const placed = [{ boxes: [verse.boxes[0], { ...below.boxes[0], y: 600 }], lines: [{ ...verse.lines[0], align: "right" as const }, below.lines[0]] }];
    const ass = toAss(words, whole(words), placed, { ...STYLE_DEFAULTS, box: true }, frame, "t");
    expect(ass.match(/,Box,,0,0,0,,\{\\pos\([\d.,]+\)/g)?.map((l) => l.slice(l.indexOf("(")))).toEqual(["(10,20)", "(10,600)"]);
    // Only what isn't on the side that the style has says so.
    expect(ass.match(/^Style: Arabic,.*/m)?.[0].split(",")[18]).toBe("2");
    const sideOf = (name: string) => new RegExp(`,${name},,0,0,0,,\\{(\\\\an\\d)?\\\\pos`).exec(ass)?.[1];
    expect([sideOf("Arabic"), sideOf("Latin")]).toEqual(["\\an3", undefined]);
  });

  test("another language below has its own size and color, also if it is Arabic", () => {
    const words = say("carilah ilmu");
    const [above] = place(words, [0, 1], false);
    const [second] = place(say("اطلبوا العلم"), [1, 0], true);
    const below = { ...second.lines[0], words: second.lines[0].words.map((word) => ({ ...word, index: -1, at: 2 + word.at, below: true })) };
    const style = { ...STYLE_DEFAULTS, belowColor: "#ffd23f", arabicColor: "#00ff00" };
    const ass = toAss(words, whole(words), [{ ...above, lines: [above.lines[0], below] }], style, frame, "t");
    const look = (name: string) => ass.match(new RegExp(`^Style: ${name},(.*)`, "m"))?.[1].split(",");
    expect(Number(look("Below Arabic")?.[1]) / Number(look("Arabic")?.[1])).toBeCloseTo(style.belowScale, 2);
    expect([look("Arabic")?.[2], look("Below Arabic")?.[2]]).toEqual(["&H0000FF00", "&H003FD2FF"]);
    expect(texts(ass, /^Below Arabic$/)).toEqual(["\\hاطلبوا العلم"]);
    // What nothing is written in isn't listed.
    expect(look("Below")).toBeUndefined();
    expect(look("Below Secondary")).toBeUndefined();
  });

  test("a secondary Quran translation gets its own smaller italic colored ASS style", () => {
    const words = say("وَخَلَقْنَاكُمْ أَزْوَاجًا");
    const [top] = place(words, [1, 0], true);
    const rect = { x: 0, y: 720, width: 90, height: 30 };
    const main = { left: 0, right: 200, baseline: 720, rtl: false, align: "center" as const, words: [{ index: -1, at: 2, text: "Dan", arabic: false, below: true, rect }] };
    const secondary = { left: 0, right: 160, baseline: 750, rtl: false, align: "center" as const, words: [{ index: -1, at: 3, text: "And", arabic: false, below: true, secondary: true, rect }] };
    const placed: Placed[] = [{ ...top, lines: [top.lines[0], main, secondary] }];
    const style = { ...STYLE_DEFAULTS, belowScale: 0.8, secondBelowScale: 0.75, secondBelowColor: "#f0c84b", secondBelowItalic: true };
    const ass = toAss(words, whole(words), placed, style, frame, "t");
    const fields = (name: string) => ass.match(new RegExp(`^Style: ${name},(.*)`, "m"))?.[1].split(",");
    const [belowFields, secFields] = [fields("Below"), fields("Below Secondary")];
    expect(Number(secFields?.[1]) / Number(belowFields?.[1])).toBeCloseTo(0.75, 2);
    expect(secFields?.[2]).toBe("&H004BC8F0");
    // Column 7 after name is Italic (-1 = true, 0 = false).
    expect([belowFields?.[7], secFields?.[7]]).toEqual(["0", "-1"]);
    expect(texts(ass, /^Below Secondary$/)).toEqual(["And"]);

    const upright = toAss(words, whole(words), placed, { ...style, secondBelowItalic: false }, frame, "t");
    expect(upright.match(/^Style: Below Secondary,(.*)/m)?.[1].split(",")[7]).toBe("0");
  });

  test("all of a subtitle comes and goes together, also the box of a word that is said later", () => {
    const words = say("satu dua tiga");
    const fading = { ...STYLE_DEFAULTS, box: true, highlight: "box" as const, fadeIn: 1.5, fadeOut: 0.5 };
    const ass = toAss(words, whole(words), place(words, [0, 1, 2], false), fading, frame, "t");
    const fades = (name: string) => ass.match(new RegExp(`^Dialogue: .*,${name},,.*`, "gm"))?.map((l) => /\\fade\(([^)]*)\)/.exec(l)?.[1].slice("255,0,255,".length));
    // Together they would take longer than half of its 3 s.
    expect(fades("Box")).toEqual(["0,1125,2625,3000"]);
    expect(fades("Latin")).toEqual(["0,1125,2625,3000"]);
    // In the time of each box, which is there for a second.
    expect(fades("Spoken")).toEqual(["0,1125,2625,3000", "-1000,125,1625,2000", "-2000,-875,625,1000"]);
    const quick = toAss(words, whole(words), place(words, [0, 1, 2], false), { ...fading, fadeIn: 0.2, fadeOut: 0.2 }, frame, "t");
    expect(quick.match(/^Dialogue: 1,.*,Spoken,.*/gm)?.map((l) => l.includes("\\fade"))).toEqual([true, false, true]);
    expect(toAss(words, whole(words), place(words, [0, 1, 2], false), { ...fading, fadeIn: 0, fadeOut: 0 }, frame, "t")).not.toContain("\\fade");
  });

  /** The second and third word are said again before the last one. */
  const back = (): Word[] => say("قل هو الله احد").map((w, i) => (i === 3 ? { ...w, start: 5, end: 5.8 } : i > 0 ? { ...w, repeats: [{ start: i + 2, end: i + 2.8 }] } : w));
  const long: Cue[] = [{ from: 0, to: 4, start: 0, end: 6 }];

  test("a word that a reciter goes back to is marked again", () => {
    const words = back();
    const placed = place(words, [3, 2, 1, 0], true);
    const colored = toAss(words, long, placed, { ...STYLE_DEFAULTS, highlight: "color" }, frame, "t");
    const [on, off] = ["\\1c&H3FD2FF&", "\\1c&HFFFFFF&"];
    expect(colored).toContain(`\\t(1000,1001,${on})\\t(2000,2001,${off})\\t(3000,3001,${on})\\t(4000,4001,${off})}\u202bهو\u202c`);
    expect(colored).toContain(`\\t(2000,2001,${on})\\t(3000,3001,${off})\\t(4000,4001,${on})\\t(5000,5001,${off})}\u202bالله\u202c`);
    const boxed = toAss(words, long, placed, { ...STYLE_DEFAULTS, highlight: "box" }, frame, "t");
    const boxes = [...boxed.matchAll(/^Dialogue: 1,([\d:.]+),([\d:.]+),Spoken,.*?\\pos\(([\d.-]+)/gm)].map(([, start, end, x]) => [Number(start.slice(-5)), Number(end.slice(-5)), Number(x)]);
    // One after the other, and the same two places twice.
    expect(boxes.map(([start, end]) => [start, end]).sort(([a], [b]) => a - b)).toEqual([[0, 1], [1, 2], [2, 3], [3, 4], [4, 5], [5, 6]]);
    const at = new Map(boxes.map(([start, , x]) => [start, x]));
    expect([at.get(3), at.get(4)]).toEqual([at.get(1), at.get(2)]);
    expect(new Set(at.values()).size).toBe(4);
  });

  test("what stands below several subtitles comes with the first, and goes with the last of them", () => {
    const words = say("قل هو الله احد");
    const stays = { start: 0, end: 4 };
    const verse = { numbers: [], below: "Katakanlah", lang: "id" as const };
    const cues: Cue[] = [{ from: 0, to: 2, start: 0, end: 2, verse, stays }, { from: 2, to: 4, start: 2, end: 4, verse, stays }];
    const placed = cues.map(({ from }): Placed => {
      const [own] = place(words, [from + 1, from], true);
      const word = { index: -1, at: 2, text: "Katakanlah", arabic: false, below: true, rect: { x: 0, y: 720, width: 90, height: 30 } };
      return { ...own, lines: [...own.lines, { left: 0, right: 90, baseline: 740, rtl: false, align: "center", words: [word] }] };
    });
    const ass = toAss(words, cues, placed, { ...STYLE_DEFAULTS, fadeIn: 0.5, fadeOut: 0.5, box: true }, frame, "t");
    const fades = (name: string) => ass.match(new RegExp(`^Dialogue: .*,${name},,.*`, "gm"))?.map((l) => /\\fade\(255,0,255,([^)]*)\)/.exec(l)?.[1]);
    expect(fades("Arabic")).toEqual(["0,500,1500,2000", "0,500,1500,2000"]);
    // In the time of each event.
    expect(fades("Below")).toEqual(["0,500,3500,4000", "-2000,-1500,1500,2000"]);
    // The box is around both.
    expect(fades("Box")).toEqual(fades("Below"));

    // With three detached boxes (reference, verse, translation), both reference and translation boxes stay while the verse fades.
    const three = placed.map((p): Placed => ({
      boxes: [{ x: 10, y: 10, width: 200, height: 30 }, p.boxes[0], { x: 10, y: 700, width: 200, height: 40 }],
      boxStays: [true, false, true],
      lines: p.lines,
    }));
    const assThree = toAss(words, cues, three, { ...STYLE_DEFAULTS, fadeIn: 0.5, fadeOut: 0.5, box: true }, frame, "t");
    const boxFades = assThree.match(/^Dialogue: .*,Box,,.*/gm)?.map((l) => /\\fade\(255,0,255,([^)]*)\)/.exec(l)?.[1]);
    expect(boxFades).toEqual(["0,500,3500,4000", "0,500,1500,2000", "0,500,3500,4000", "-2000,-1500,1500,2000", "0,500,1500,2000", "-2000,-1500,1500,2000"]);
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
  test("transcript in two languages, a paragraph of each in turn", () => {
    const talk = say("Ilmu itu cahaya. Carilah ilmu.").map((w, i) => ({ ...w, ...((i === 0 || i === 3) && { para: true }) }));
    const second = say("Knowledge is light. Seek knowledge.").map((w) => ({ ...w, lang: "en" as const }));
    expect(toText(talk, { second }).trim()).toBe("Ilmu itu cahaya.\nKnowledge is light.\n\nCarilah ilmu.\nSeek knowledge.");
    expect(toText(talk, { second, times: true }).trim()).toBe("[0:00] Ilmu itu cahaya.\nKnowledge is light.\n\n[0:03] Carilah ilmu.\nSeek knowledge.");
  });
  test("subtitles in two languages have a line of each", () => {
    const talk = say("Ilmu itu cahaya.");
    const both = [{ ...whole(talk)[0], second: { from: 0, words: say("العلم نور.") } }];
    expect(toSrt(talk, both).replace(/\u200f/g, "")).toContain("\r\nIlmu itu cahaya.\r\nالعلم نور.\r\n");
    expect(toVtt(talk, both).replace(/\u200f/g, "")).toContain("\nIlmu itu cahaya.\nالعلم نور.\n");
  });
});

describe("video export helpers", () => {
  test("outputDimensions keeps even H.264 sizes and scales cleanly", () => {
    expect(outputDimensions({ width: 1920, height: 1080 }, "16:9", "original")).toEqual({ width: 1920, height: 1080 });
    expect(outputDimensions({ width: 1920, height: 1080 }, "16:9", "720p")).toEqual({ width: 1280, height: 720 });
    expect(outputDimensions({ width: 1080, height: 1920 }, "9:16", "720p")).toEqual({ width: 720, height: 1280 });
    expect(outputDimensions({ width: 853, height: 481 }, "16:9", "original")).toEqual({ width: 854, height: 482 });
    expect(outputDimensions(undefined, "9:16", "1080p")).toEqual({ width: 1080, height: 1920 });
    expect(outputDimensions(undefined, "1:1", "720p")).toEqual({ width: 720, height: 720 });
    expect(outputDimensions({ width: 640, height: 360 }, "16:9", "1080p")).toEqual({ width: 1920, height: 1080 });
    expect(outputDimensions({ width: 3840, height: 1608 }, "16:9", "1080p")).toEqual({ width: 1920, height: 804 });
  });

  test("4K is as large as fits in 3840 × 2160, whatever shape a picture has", () => {
    const large = (width: number, height: number) => Object.values(outputDimensions({ width, height }, "16:9", "2160p"));
    expect(large(1920, 1080)).toEqual([3840, 2160]);
    expect(large(1280, 720)).toEqual([3840, 2160]);
    expect(large(1080, 1920)).toEqual([2160, 3840]);
    expect(large(1440, 1080)).toEqual([2880, 2160]);
    expect(large(1920, 804)).toEqual([3840, 1608]);
    expect(large(853, 481)).toEqual([3830, 2160]);
    expect(large(5120, 2880)).toEqual([3840, 2160]);
    expect(outputDimensions(undefined, "16:9", "2160p")).toEqual({ width: 3840, height: 2160 });
    expect(outputDimensions(undefined, "9:16", "2160p")).toEqual({ width: 2160, height: 3840 });
    expect(outputDimensions(undefined, "1:1", "2160p")).toEqual({ width: 2160, height: 2160 });
  });

  test("only sizes that aren't about the picture's own can be chosen", () => {
    const sizes = (width: number, height: number) => resolutionsFor({ width, height }, "16:9").slice(1);
    expect(sizes(1920, 1080)).toEqual(["2160p", "720p"]);
    expect(sizes(1920, 1088)).toEqual(["2160p", "720p"]);
    expect(sizes(720, 1280)).toEqual(["2160p", "1080p"]);
    expect(sizes(640, 360)).toEqual(["2160p", "1080p", "720p"]);
    expect(sizes(3840, 2160)).toEqual(["1080p", "720p"]);
    expect(sizes(4096, 2160)).toEqual(["1080p", "720p"]);
    expect(sizes(3840, 1600)).toEqual(["1080p", "720p"]);
    expect(sizes(5120, 2160)).toEqual(["2160p", "1080p", "720p"]);
    expect(resolutionsFor(undefined, "9:16")).toEqual(["2160p", "1080p", "720p"]);
  });

  test("a recording with less than 1080p is enlarged at first, so that its letters are sharp", () => {
    const usual = (width: number, height: number) => usualResolution({ width, height }, "16:9");
    expect([usual(640, 360), usual(1280, 720), usual(720, 1280), usual(480, 854), usual(640, 480)]).toEqual(Array(5).fill("1080p"));
    expect([usual(1920, 1080), usual(1920, 1088), usual(1080, 1920), usual(1440, 1080), usual(1920, 804), usual(3840, 2160)]).toEqual(Array(6).fill("original"));
    // Too close to it to be another choice.
    expect(usual(1856, 1044)).toBe("original");
    expect(usualResolution(undefined, "9:16")).toBe("1080p");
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
    const plain = audioFrameTimes(words, cues, STYLE_DEFAULTS, 0, 4, 0.5);
    expect(plain[0]).toBe(0);
    expect(plain).toContain(0.2);
    expect(plain).toContain(2.8);
    for (let i = 1; i < plain.length; i++) {
      expect(plain[i] - plain[i - 1]).toBeLessThanOrEqual(0.501);
      expect(plain[i] - plain[i - 1]).toBeGreaterThanOrEqual(1 / 60 - 1e-9);
    }
    const marked = audioFrameTimes(words, cues, { ...STYLE_DEFAULTS, highlight: "color" }, 0, 4, 0.5);
    expect(marked).toContain(1);
    expect(marked).toContain(2);
    expect(spokenWordAt(words, cues[0], 1.2, "color")).toBe(1);
    expect(spokenWordAt(words, cues[0], 1.2, "none")).toBe(-1);

    // Default maxStep=2 produces significantly fewer redundant heartbeat frames on steady stretches.
    const defaultSteps = audioFrameTimes(words, cues, STYLE_DEFAULTS, 0, 10);
    const fineSteps = audioFrameTimes(words, cues, STYLE_DEFAULTS, 0, 10, 0.5);
    expect(defaultSteps.length).toBeLessThan(fineSteps.length);
  });

  test("a fade has pictures in between, and ends with all of the subtitle", () => {
    const words = say("satu dua tiga");
    const cues: Cue[] = [{ from: 0, to: 3, start: 1, end: 5 }];
    const style = { ...STYLE_DEFAULTS, fadeIn: 0.35, fadeOut: 0.4 };
    const times = audioFrameTimes(words, cues, style, 0, 8);
    const between = (from: number, to: number) => times.filter((t) => t > from + 1e-9 && t < to - 1e-9).length;
    expect(between(1, 1.35)).toBeGreaterThanOrEqual(9);
    expect(between(4.6, 5)).toBeGreaterThanOrEqual(11);
    expect(between(1.35, 4.6)).toBeLessThanOrEqual(2);
    // What is shown from one picture to the next is what the last one has.
    const seen = (time: number) => presenceAt(cues[0], times.findLast((t) => t <= time + 1e-9) as number, style);
    expect([1, 1.36, 3, 4.6, 5].map(seen)).toEqual([0, 1, 1, 1, 0]);
    expect(seen(1.175)).toBeCloseTo(0.5, 0);
  });

  test("there is a picture wherever the spoken word changes, also back to one before, and for what stays", () => {
    const words = say("قل هو الله احد").map((w, i): Word => (i === 3 ? { ...w, start: 5.25, end: 5.8 } : i > 0 ? { ...w, repeats: [{ start: i + 2.25, end: i + 2.8 }] } : w));
    const cue: Cue = { from: 0, to: 4, start: 0, end: 6 };
    const times = audioFrameTimes(words, [cue], { ...STYLE_DEFAULTS, highlight: "color" }, 0, 7);
    for (const time of [1, 2, 3.25, 4.25, 5.25]) expect(times).toContain(time);
    expect([0.5, 1.5, 2.5, 3.5, 4.5, 5.5].map((time) => spokenWordAt(words, cue, time, "color"))).toEqual([0, 1, 2, 1, 2, 3]);

    const stays = { start: 1, end: 7 };
    const cues: Cue[] = [{ from: 0, to: 2, start: 1, end: 4, stays }, { from: 2, to: 4, start: 4, end: 7, stays }];
    const faded = audioFrameTimes(words, cues, { ...STYLE_DEFAULTS, fadeIn: 1, fadeOut: 1 }, 0, 8);
    const between = (from: number, to: number) => faded.filter((t) => t > from && t < to).length;
    // Each comes within 0.75 s, a quarter of its time. What is below them takes the whole second.
    expect(between(1.76, 2)).toBeGreaterThan(5);
    expect(between(6, 6.24)).toBeGreaterThan(5);
    expect(between(2.01, 3.24)).toBeLessThan(2);
  });

  test("what stands below a verse is still there while the verse changes", () => {
    const shown: { alpha: number; texts: string[] }[] = [];
    let drawn: string[] = [];
    const nothing = () => {};
    const overlay = { save: nothing, restore: nothing, beginPath: nothing, roundRect: nothing, fill: nothing, strokeText: nothing, fillText: (text: string) => drawn.push(text), clearRect: () => (drawn = []) };
    const target = {
      globalAlpha: 1,
      drawImage(this: { globalAlpha: number }) {
        shown.push({ alpha: +this.globalAlpha.toFixed(2), texts: drawn });
      },
    };
    const words = say("قل هو الله احد");
    const stays = { start: 0, end: 4 };
    const cues: Cue[] = [{ from: 0, to: 2, start: 0, end: 2, stays }, { from: 2, to: 4, start: 2, end: 4, stays }];
    const below = { left: 0, right: 90, baseline: 740, rtl: false, align: "center" as const, words: [{ index: -1, at: 2, text: "arti", arabic: false, below: true, rect: { x: 0, y: 720, width: 90, height: 30 } }] };
    const placed = cues.map(({ from }): Placed => {
      const [own] = place(words, [from + 1, from], true);
      return { ...own, lines: [...own.lines, below] };
    });
    const canvas = { getContext: () => overlay } as unknown as OffscreenCanvas;
    const painter = new SubtitlePainter(words, cues, placed, { ...STYLE_DEFAULTS, fadeIn: 0.4, fadeOut: 0.4 }, frame, { overlay: canvas });
    const at = (time: number) => {
      shown.length = 0;
      painter.paint(target as unknown as Canvas2D, time);
      return shown.map(({ alpha, texts }) => `${alpha} ${texts.join(" ")}`);
    };
    // They come together, are there together, and then only the verse goes and comes.
    expect(at(0.1)).toEqual(["0.25 هو قل arti"]);
    expect(at(1)).toEqual(["1 هو قل arti"]);
    expect(at(1.9)).toEqual(["1 arti", "0.25 هو قل"]);
    expect(at(2.1)).toEqual(["1 arti", "0.25 احد الله"]);
    expect(at(3)).toEqual(["1 احد الله arti"]);
    expect(at(3.9)).toEqual(["0.25 احد الله arti"]);
    expect(target.globalAlpha).toBe(1);
  });

  test("of two moments next to each other, the later one counts", () => {
    const words = say("satu dua tiga empat");
    const cues: Cue[] = [{ from: 0, to: 2, start: 0.005, end: 3 }, { from: 2, to: 4, start: 3.01, end: 6 }];
    const times = audioFrameTimes(words, cues, STYLE_DEFAULTS, 0, 8);
    expect(times[0]).toBe(0);
    expect(times).toContain(0.005);
    expect(times).toContain(3.01);
    expect(times).not.toContain(3);
  });

  test("words are written from the left edge of their place, and what is around a Latin one where that is", () => {
    const written: { text: string; x: number; align: string; direction: string; color: string }[] = [];
    const outlines: number[] = [];
    const nothing = () => {};
    const paper = {
      save: nothing,
      restore: nothing,
      beginPath: nothing,
      roundRect: nothing,
      fill: nothing,
      strokeText(this: Canvas2D) {
        outlines.push(this.lineWidth);
      },
      fillText(this: Canvas2D, text: string, x: number) {
        written.push({ text, x, align: this.textAlign, direction: this.direction, color: String(this.fillStyle) });
      },
    } as unknown as Canvas2D;
    const words = say("قال (ya ikhwan)");
    const [line] = place(words, [1, 2, 0], true);
    // "(ya ikhwan)" in a line that reads from right to left: its brackets are at the ends of the phrase.
    line.lines[0].words[0].pieces = [
      { text: "ya", x: 3, rtl: false, isWord: true },
      { text: "(", x: 95, rtl: true, isWord: false },
    ];
    drawSubtitle(paper, line, { ...STYLE_DEFAULTS, size: 10, arabicScale: 2, outline: 10, highlight: "color", highlightColor: "#ff0000", uppercase: true }, frame, 1);
    expect(written.map(({ text, x, direction, color }) => [text, x, direction, color])).toEqual([
      ["YA", 3, "ltr", "#ff0000"],
      ["(\u200F", 95, "rtl", "#ffffff"],
      ["IKHWAN)", 50, "rtl", "#ffffff"],
      ["قال", 100, "rtl", "#ffffff"],
    ]);
    expect(new Set(written.map(({ align }) => align))).toEqual(new Set(["left"]));
    // As in the preview, larger Arabic letters have no thicker outline.
    expect(outlines).toEqual([7.2, 7.2, 7.2, 7.2]);
    // The word that is said has none in its box. The bracket next to it isn't in there.
    outlines.length = 0;
    drawSubtitle(paper, line, { ...STYLE_DEFAULTS, size: 10, outline: 10, highlight: "box" }, frame, 1);
    expect(outlines).toEqual([7.2, 7.2, 7.2]);
  });

  test("drawSubtitle renders a secondary translation in italic with its own color, size, and thinner outline", () => {
    const drawn: { text: string; font: string; color: string }[] = [];
    const outlines: number[] = [];
    const nothing = () => {};
    const paper = {
      save: nothing,
      restore: nothing,
      beginPath: nothing,
      roundRect: nothing,
      fill: nothing,
      strokeText(this: Canvas2D) {
        outlines.push(this.lineWidth);
      },
      fillText(this: Canvas2D, text: string) {
        drawn.push({ text, font: this.font, color: String(this.fillStyle) });
      },
    } as unknown as Canvas2D;
    const rect = { x: 10, y: 700, width: 60, height: 30 };
    const placed: Placed = {
      boxes: [{ x: 0, y: 650, width: 300, height: 100 }],
      lines: [
        { left: 10, right: 200, baseline: 690, rtl: false, align: "center", words: [{ index: -1, at: 0, text: "Dan", arabic: false, below: true, rect }] },
        { left: 10, right: 160, baseline: 730, rtl: false, align: "center", words: [{ index: -1, at: 1, text: "And", arabic: false, below: true, secondary: true, rect }] },
      ],
    };
    drawSubtitle(paper, placed, { ...STYLE_DEFAULTS, size: 10, belowScale: 0.8, secondBelowScale: 0.75, secondBelowColor: "#f0c84b", secondBelowItalic: true, outline: 10 }, frame, -1);
    expect(drawn).toHaveLength(2);
    expect(drawn[0].font).not.toMatch(/^italic /);
    expect(drawn[0].color).toBe("#ffffff");
    expect(drawn[1].font).toMatch(/^italic 700 43\.2px /);
    expect(drawn[1].color).toBe("#f0c84b");
    expect(outlines[0]).toBeCloseTo(72 * 0.8 * 0.1);
    expect(outlines[1]).toBeCloseTo(72 * 0.8 * 0.75 * 0.1);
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
    expect(b.x).toBeLessThanOrEqual(p.boxes[0].x);
    expect(b.y).toBeLessThanOrEqual(p.boxes[0].y);
    expect(b.x + b.width).toBeGreaterThanOrEqual(p.lines[0].right);
    expect(b.y + b.height).toBeGreaterThanOrEqual(710);
    // And every box there is.
    const two = cueBounds({ ...p, boxes: [...p.boxes, { x: 900, y: 30, width: 200, height: 50 }] }, STYLE_DEFAULTS, frame);
    expect(two.x + two.width).toBeGreaterThanOrEqual(1100);
  });
});
