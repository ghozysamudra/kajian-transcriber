import { type Cue, spokenIn } from "../pipeline/cues.ts";
import type { Stretch, Word } from "../pipeline/types.ts";
import { arabicFont, type Font, latinFont, nearestWeight, SPARE_FONT } from "../style/fonts.ts";
import { colorOf, fadesOf, type Place, readableOn, type SubtitleStyle } from "../style/style.ts";

// Advanced SubStation Alpha: the one common subtitle format that keeps fonts, colors and positions. Players show it as
// is, and ffmpeg or HandBrake can burn it into the video. Left alone, its renderers would wrap lines, order mixed
// scripts and draw boxes in ways of their own, so every line is put where the preview has it.

export interface Frame {
  width: number;
  height: number;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A piece of a word that has a place of its own. */
export interface PlacedPiece {
  text: string;
  x: number;
  /** It is turned around, as brackets are where a text reads from right to left. */
  rtl: boolean;
  /** It is the word itself, which is what gets marked. */
  isWord: boolean;
}

export interface PlacedWord {
  /** Its place in the transcript; −1: it is not in there. */
  index: number;
  /** Its place in the subtitle, in the order in which it is read. */
  at: number;
  text: string;
  arabic: boolean;
  /** It stands below a verse of the Qur'an, or below another language. */
  below?: boolean;
  /** It is the second translation below the main one, when both Indonesian and English are shown. */
  secondary?: boolean;
  rect: Rect;
  /** A Latin word and what is around it, in a line that reads from right to left: what ends a phrase is on the other side of it. */
  pieces?: PlacedPiece[];
}

export interface PlacedLine {
  left: number;
  right: number;
  baseline: number;
  rtl: boolean;
  /** Which of its sides is in line with the others that are in the same place. */
  align: Place["align"];
  /** From left to right. */
  words: PlacedWord[];
}

/** Where the preview draws a subtitle, in pixels of the frame. */
export interface Placed {
  /** Around the lines. There is one per part when a verse or its reference is apart from the rest. */
  boxes: Rect[];
  /** Which boxes hold lines that stay while a verse changes (contain a `below` line). */
  boxStays?: boolean[];
  lines: PlacedLine[];
}

type Script = "Latin" | "Arabic" | "Below" | "Below Arabic" | "Below Secondary";

const ALIGNMENTS = { left: 1, center: 2, right: 3 } as const;
const RIGHT_TO_LEFT = ["\u202B", "\u202C"] as const;
const TRAILING = /[^\p{L}\p{M}\p{N}]+$/u;
const AFTER_BRACKET = /[^\p{L}\p{M}\p{N})]+$/u;

/** 3723.456 → "1:02:03.46" */
function assTime(seconds: number): string {
  const cs = Math.max(0, Math.round(seconds * 100));
  const two = (n: number) => String(Math.floor(n)).padStart(2, "0");
  return `${Math.floor(cs / 360_000)}:${two((cs / 6000) % 60)}:${two((cs / 100) % 60)}.${two(cs % 100)}`;
}

/** "#rrggbb" and an opacity → "&HAABBGGRR" */
function assColor(hex: string, opacity = 1): string {
  const alpha = Math.round((1 - opacity) * 255)
    .toString(16)
    .padStart(2, "0");
  return `&H${alpha}${hex.slice(5, 7)}${hex.slice(3, 5)}${hex.slice(1, 3)}`.toUpperCase();
}
const fill = (hex: string) => `\\1c&H${assColor(hex).slice(4)}&`;

const num = (n: number) => String(Math.round(n * 10) / 10);
const clean = (text: string) => text.replace(/\\/g, "/").replace(/\{/g, "(").replace(/\}/g, ")");

/** A rectangle with round corners as a drawing, in eighths of a pixel. */
function drawing({ x, y, width, height }: Rect, radius: number, tags: string): string {
  const r = Math.min(radius, width / 2, height / 2);
  const k = r * 0.4477; // how far from the corner the handles of a quarter circle are
  const at = (...points: number[]) => points.map((p) => Math.round(p * 8)).join(" ");
  const [w, h] = [width, height];
  const path = [
    `m ${at(r, 0)} l ${at(w - r, 0)} b ${at(w - k, 0, w, k, w, r)}`,
    `l ${at(w, h - r)} b ${at(w, h - k, w - k, h, w - r, h)}`,
    `l ${at(r, h)} b ${at(k, h, 0, h - k, 0, h - r)}`,
    `l ${at(0, r)} b ${at(0, k, k, 0, r, 0)}`,
  ];
  return `{\\pos(${num(x)},${num(y)})${tags}\\p4}${path.join(" ")}{\\p0}`;
}

export function toAss(words: Word[], cues: Cue[], placed: Placed[], style: SubtitleStyle, frame: Frame, title: string): string {
  const px = (style.size / 100) * Math.min(frame.width, frame.height);
  const lookOf = (arabic: boolean, below: boolean, secondary = false) => {
    const scale = secondary ? style.belowScale * style.secondBelowScale : below ? style.belowScale : 1;
    return {
      font: arabic ? arabicFont(style.arabicFont) : latinFont(style.font),
      size: px * (arabic ? style.arabicScale : 1) * scale,
      color: colorOf(style, { arabic, below, secondary }),
      /** Of letters that are smaller, the outline is thinner. */
      edge: scale,
      italic: secondary && style.secondBelowItalic,
    };
  };
  const look: Record<Script, ReturnType<typeof lookOf>> = {
    Latin: lookOf(false, false),
    Arabic: lookOf(true, false),
    Below: lookOf(false, true),
    "Below Arabic": lookOf(true, true),
    "Below Secondary": lookOf(false, true, true),
  };
  const scriptOf = ({ arabic, below, secondary }: PlacedWord): Script =>
    secondary ? "Below Secondary" : below ? (arabic ? "Below Arabic" : "Below") : arabic ? "Arabic" : "Latin";
  const used = new Set(placed.flatMap(({ lines }) => lines.flatMap(({ words }) => words.map(scriptOf))));
  const outline = style.box ? 0 : (px * style.outline) / 200;
  const shadow = style.box ? 0 : style.shadow / 100;
  const soft = `\\xshad${num(px * 0.03)}\\yshad${num(px * 0.05)}\\blur${num(px * 0.053)}`;
  /** A style is either bold or not, whatever number it has there. Any other weight has to be said in the text. */
  const weigh = (font: Font): string => {
    const weight = nearestWeight(font, style.weight);
    return weight === 400 || weight === 700 ? "" : `\\b${weight}`;
  };

  const styles: string[] = [];
  const define = (name: string, font: Font, size: number, colors: [fill: string, outline: string, shadow: string], outline: number, alignment: number, italic = false) => {
    const bold = nearestWeight(font, style.weight) < 600 ? 0 : -1;
    const [main, edge, back] = colors;
    styles.push(`Style: ${name},${font.name},${num(size * (font.win[0] + font.win[1]))},${main},${main},${edge},${back},${bold},${italic ? -1 : 0},0,0,100,100,0,0,1,${num(outline)},0,${alignment},0,0,0,1`);
  };
  const alignment = ALIGNMENTS[style.align];
  const hidden = assColor("#000000", 0);
  for (const [name, { font, size, color, edge: share, italic }] of Object.entries(look)) {
    if (name.startsWith("Below") && !used.has(name as Script)) continue;
    const edge = outline * share;
    define(name, font, size, [assColor(color), assColor(style.outlineColor), hidden], edge, alignment, italic);
    // The shadow is a text of its own, as blurring it would otherwise blur the letters too.
    if (shadow > 0) define(`${name} shadow`, font, size, [hidden, hidden, assColor("#000000", shadow)], Math.max(0.1, edge), alignment, italic);
  }
  if (style.box) define("Box", look.Latin.font, px, [assColor(style.boxColor, style.boxOpacity), hidden, hidden], 0, 7);
  if (style.highlight === "box") define("Spoken", look.Latin.font, px, [assColor(style.highlightColor), hidden, hidden], 0, 7);

  const events: string[] = [];
  const event = (layer: number, start: number, end: number, name: string, text: string) =>
    events.push(`Dialogue: ${layer},${assTime(start)},${assTime(end)},${name},,0,0,0,,${text}`);

  const shown = ({ text, arabic }: PlacedWord) => clean(style.uppercase && !arabic ? text.toLocaleUpperCase() : text);
  const rightToLeft = (text: string) => `${RIGHT_TO_LEFT[0]}${text}${RIGHT_TO_LEFT[1]}`;
  /** Arabic after its tags. What is blank in its font is a piece of its own, in another font. */
  const { blank } = look.Arabic.font;
  const arabicText = (tags: string, text: string) =>
    (blank ? text.split(blank) : [text])
      .map((piece, i) => piece && `{${tags}${i % 2 ? `\\fn${SPARE_FONT.name}` : ""}}${rightToLeft(piece)}`)
      .reverse()
      .join("");

  /**
   * A line as ASS text. Renderers lay out the text between two tags on its own and put these pieces next to each other
   * from left to right, so that is the order they are given in.
   */
  const lineText = (line: PlacedLine, suffix: string, tags: string, tagsOf?: (word: PlacedWord) => string): string => {
    const runs: PlacedWord[][] = [];
    for (const word of line.words) {
      const last = runs.at(-1);
      if (last && last[0].arabic === word.arabic) last.push(word);
      else runs.push([word]);
    }
    // libass misjudges where a line starts if its leftmost letter is an Arabic one with dots: a tiny space goes first.
    const start = runs[0][0].arabic ? "{\\fs1}\\h" : "";
    const pieces = runs
      .map((run) => {
        const read = [...run].sort((a, b) => a.at - b.at);
        const texts = new Map(read.map((word) => [word, shown(word)]));
        if (line.rtl && !run[0].arabic) {
          // In a line that reads from right to left, what ends a Latin phrase stands on its left.
          const last = read[read.length - 1];
          // Brackets around all of it stay where they are, as in the reference after a verse.
          const enclosed = (texts.get(read[0]) as string).startsWith("(");
          const end = (enclosed ? AFTER_BRACKET : TRAILING).exec(texts.get(last) as string)?.[0] ?? "";
          texts.set(last, (texts.get(last) as string).slice(0, -end.length || undefined));
          texts.set(read[0], [...end].reverse().join("") + texts.get(read[0]));
        }
        const script = scriptOf(run[0]);
        const reset = `\\r${script}${suffix}${weigh(look[script].font)}${tags}`;
        if (tagsOf) {
          // libass puts neighbours that look the same in their own order again, which would turn Arabic words around that are
          // in the order of the picture already. So every other word has another shadow color, though nobody can see that.
          return run
            .map((word, i) => {
              const own = `${reset}${i % 2 ? "\\4c&H000001&" : ""}${tagsOf(word)}`;
              return word.arabic ? arabicText(own, texts.get(word) as string) : `{${own}}${texts.get(word)}`;
            })
            .join(" ");
        }
        const text = read.map((word) => texts.get(word)).join(" ");
        return run[0].arabic ? arabicText(reset, text) : `{${reset}}${text}`;
      })
      .join(" ");
    return start + pieces;
  };

  cues.forEach((cue, n) => {
    const { boxes, boxStays, lines } = placed[n];
    /** When each word is the one being spoken: more than once if a reciter goes back to it. */
    const spoken = new Map<number, Stretch[]>();
    spokenIn(words, cue).forEach(({ index, start }, i, all) => {
      const times = spoken.get(index) ?? [];
      const [last, end] = [times.at(-1), all[i + 1]?.start ?? cue.end];
      if (last?.end === start) last.end = end;
      else if (end > start) spoken.set(index, [...times, { start, end }]);
    });
    /** How a word looks while it is spoken, and otherwise. */
    const changing = ({ index }: PlacedWord, on: string, off: string): string =>
      (spoken.get(index) ?? [])
        .map((time) => {
          const [from, to] = [time.start, time.end].map((t) => Math.round((t - cue.start) * 1000));
          const start = from <= 0 ? on : `\\t(${from},${from + 1},${on})`;
          return to >= Math.round((cue.end - cue.start) * 1000) ? start : `${start}\\t(${to},${to + 1},${off})`;
        })
        .join("");
    const isBoxed = style.highlight === "box";
    const lit = (word: PlacedWord): string => {
      /** In its box, a word has no outline, */
      const edge = (width: number) => (isBoxed && outline > 0 ? `\\bord${num(width)}` : "");
      return changing(word, fill(isBoxed ? readableOn(style.highlightColor) : style.highlightColor) + edge(0), fill(look[scriptOf(word)].color) + edge(outline));
    };
    /** and no shadow, which would be seen through the box while that appears or goes. */
    const shaded = (word: PlacedWord): string => (isBoxed ? changing(word, "\\4a&HFF&", `\\4a${assColor("#000000", shadow).slice(0, 4)}&`) : "");

    /** Lets what is there from one time to another come and go with the subtitle, or with what stands below the verse in several. */
    const fade = (from: number, to: number, { start, end }: Stretch = cue): string => {
      const [appearing, going] = fadesOf({ start, end }, style);
      const at = [start, start + appearing, end - going, end].map((time) => Math.round((time - from) * 1000));
      return at[1] <= 0 && at[2] >= Math.round((to - from) * 1000) ? "" : `\\fade(255,0,255,${at.join()})`;
    };
    const [faded, fadedBelow] = [fade(cue.start, cue.end), fade(cue.start, cue.end, cue.stays)];

    const stays = (i: number) => (boxStays ? boxStays[i] : i === boxes.length - 1);
    if (style.box) boxes.forEach((box, i) => event(0, cue.start, cue.end, "Box", drawing(box, (px * style.boxRadius) / 100, stays(i) ? fadedBelow : faded)));
    for (const line of lines) {
      const x = { left: line.left, center: (line.left + line.right) / 2, right: line.right }[line.align];
      const below = Math.max(...line.words.map((w) => look[scriptOf(w)].size * look[scriptOf(w)].font.win[1]));
      const anchor = line.align === style.align ? "" : `\\an${ALIGNMENTS[line.align]}`;
      const place = `{${anchor}\\pos(${num(x)},${num(line.baseline + below)})${line.words[0].below ? fadedBelow : faded}}`;
      const first = scriptOf(line.words[0]);
      // Nobody says what stands below a verse.
      const isMarked = style.highlight !== "none" && !line.words[0].below;
      // In the same pieces as the text: where letters reach over a space, a line is shorter in one piece.
      if (shadow > 0) event(0, cue.start, cue.end, `${first} shadow`, place + lineText(line, " shadow", soft, isMarked ? shaded : undefined));
      event(2, cue.start, cue.end, first, place + lineText(line, "", "", isMarked ? lit : undefined));
      if (!isBoxed || !isMarked) continue;
      for (const word of line.words) {
        const em = look[scriptOf(word)].size;
        const [padX, padY] = [em * 0.14, em * 0.06];
        const { x, y, width, height } = word.rect;
        for (const { start, end } of spoken.get(word.index) ?? []) {
          event(1, start, end, "Spoken", drawing({ x: x - padX, y: y - padY, width: width + 2 * padX, height: height + 2 * padY }, em * 0.2, fade(start, end)));
        }
      }
    }
  });

  return [
    "[Script Info]",
    `Title: ${title.replace(/[\r\n]+/g, " ")}`,
    "ScriptType: v4.00+",
    `PlayResX: ${frame.width}`,
    `PlayResY: ${frame.height}`,
    "WrapStyle: 2",
    "ScaledBorderAndShadow: yes",
    "",
    "[V4+ Styles]",
    "Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding",
    ...styles,
    "",
    "[Events]",
    "Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text",
    ...events,
    "",
  ].join("\r\n");
}
