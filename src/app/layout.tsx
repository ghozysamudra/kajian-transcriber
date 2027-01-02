import { useEffect, useReducer } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import type { Frame, Placed, PlacedLine, PlacedPiece, PlacedWord, Rect } from "../export/ass.ts";
import { type Cue, cueLines, type Shown } from "../pipeline/cues.ts";
import { isArabic, isReference } from "../pipeline/text.ts";
import type { Word } from "../pipeline/types.ts";
import { type Lettering, linesOf, styleOf } from "../scene/lettering.ts";
import { arabicFont, latinFont, nearestWeight, writtenIn } from "../style/fonts.ts";
import { leastGap, makeRoom, type Part, partsOf, placeOf, type SubtitleStyle } from "../style/style.ts";
import { Subtitle } from "./Subtitle.tsx";

const wordsIn = (el: Element) => el.querySelectorAll<HTMLElement>("[data-word]");

/** Narrows subtitles that wrap to their longest line, which CSS alone cannot do. */
export function tighten(subtitles: Iterable<HTMLElement>): void {
  const all = [...subtitles];
  if (all.length === 0) return;
  for (const subtitle of all) subtitle.style.width = "";
  // All subtitles in a render share the same style, padding and fontSize: read computed style once.
  const css = getComputedStyle(all[0]);
  const padding = Number.parseFloat(css.paddingLeft) + Number.parseFloat(css.paddingRight);
  const fontSize = Number.parseFloat(css.fontSize);
  const spacing = Number.parseFloat(css.letterSpacing) || 0;
  const widths = all.map((subtitle) => {
    let [left, right] = [Infinity, -Infinity];
    for (const line of subtitle.children) {
      // What is after its last letter isn't in the box, see index.css.
      const beyond = (line as HTMLElement).dir === "ltr" ? spacing : 0;
      for (const word of wordsIn(line)) {
        for (const rect of word.getClientRects()) {
          left = Math.min(left, rect.left);
          right = Math.max(right, rect.right - beyond);
        }
      }
    }
    const free = subtitle.clientWidth - padding - (right - left);
    return free > 1 ? `${(right - left + padding) / fontSize + 0.02}em` : "";
  });
  all.forEach((subtitle, i) => {
    subtitle.style.width = widths[i];
  });
}

const emIn = (style: SubtitleStyle, frame: Frame) => (style.size / 100) * Math.min(frame.width, frame.height);

/** Where an element is in another. */
function rectIn(host: DOMRect, el: Element): Rect {
  const { left, top, width, height } = el.getBoundingClientRect();
  return { x: left - host.left, y: top - host.top, width, height };
}

/** Puts the parts of a subtitle, each an element with `placeOf` in the frame, where a saved video has them. */
export function settle(parts: readonly HTMLElement[], style: SubtitleStyle): void {
  const frame = parts[0]?.offsetParent?.getBoundingClientRect();
  if (!frame) return;
  for (const part of parts) part.style.transform = "";
  tighten(parts.flatMap((part) => [...part.querySelectorAll<HTMLElement>(".subtitle")]));
  const shifts = makeRoom(parts.map((part) => rectIn(frame, part)), frame, leastGap(style) * emIn(style, frame));
  parts.forEach((part, i) => {
    // In the unit of the frame, which can become larger or smaller.
    if (shifts[i]) part.style.transform = `translateY(${(shifts[i] / frame.height) * 100}cqh)`;
  });
}

/** Changes whenever fonts have arrived: with them, text can wrap elsewhere. */
export function useFonts(): number {
  const [fonts, fontsChanged] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    document.fonts.addEventListener("loadingdone", fontsChanged);
    return () => document.fonts.removeEventListener("loadingdone", fontsChanged);
  }, []);
  return fonts;
}

/** Loads the parts of the style's fonts that these words need. */
async function loadFonts(words: { text: string; secondary?: boolean }[], style: SubtitleStyle): Promise<void> {
  const [latin, arabic] = [latinFont(style.font), arabicFont(style.arabicFont)];
  const letters = (wanted: boolean) => [...new Set(words.filter((w) => isArabic(w.text) === wanted).flatMap((w) => [...(wanted ? writtenIn(arabic, w.text) : w.text)]))].join("");
  const italicLetters = style.secondBelowItalic
    ? [...new Set(words.filter((w) => w.secondary && !isArabic(w.text)).flatMap((w) => [...w.text]))].join("")
    : "";
  await Promise.all([
    document.fonts.load(`${nearestWeight(latin, style.weight)} 20px "${latin.css}"`, `A0${letters(false)}`),
    ...(italicLetters ? [document.fonts.load(`italic ${nearestWeight(latin, style.weight)} 20px "${latin.css}"`, `A0${italicLetters}`)] : []),
    document.fonts.load(`${nearestWeight(arabic, style.weight)} 20px "${arabic.css}"`, `ب0${letters(true)}`),
  ]);
}

function around(rects: DOMRect[]): DOMRect {
  const [left, top] = [Math.min(...rects.map((r) => r.left)), Math.min(...rects.map((r) => r.top))];
  return new DOMRect(left, top, Math.max(...rects.map((r) => r.right)) - left, Math.max(...rects.map((r) => r.bottom)) - top);
}

const lower = (rect: Rect, by: number): Rect => ({ ...rect, y: rect.y + by });

export interface LayOutOptions {
  signal?: AbortSignal;
  onProgress?: (done: number) => void;
}

const BATCH = 120;
const PROBE_WORDS: Word[] = [
  { text: "Ag", start: 0, end: 0, lang: "id", conf: 0 },
  { text: "بج", start: 0, end: 0, lang: "ar", conf: 0 },
];
const yieldFrame = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

/** Where the preview puts every subtitle and its words, for a picture of this size: lays them all out, out of sight. */
export const layOut = (words: Word[], cues: Cue[], style: SubtitleStyle, frame: Frame, options?: LayOutOptions): Promise<Placed[]> =>
  layOutAll(cues.map((cue) => partsOf(cueLines(words, cue, style.referencePlace !== null), style)), style, frame, options);

/** Where the preview puts a text that was added to the picture, and its words. */
export async function layOutText(layer: { x: number; y: number; text: Lettering }, frame: Frame): Promise<Placed> {
  const style = styleOf(layer);
  const lines = linesOf(layer.text).map((line) => line.map(({ text }) => ({ text, index: -1 })));
  const [placed] = await layOutAll([[{ kind: "rest", lines, style }]], style, frame);
  return placed;
}

/** The letters of a text, each with the signs on it. */
const lettersOf = (text: string) => ("Segmenter" in Intl ? [...new Intl.Segmenter().segment(text)].map(({ segment }) => segment) : [...text]);

/** What has to be known of a word to lay it out. */
type Item = Pick<Shown, "text" | "index"> & Partial<Shown>;

async function layOutAll(shown: Part<Item>[][], style: SubtitleStyle, frame: Frame, options: LayOutOptions = {}): Promise<Placed[]> {
  if (shown.length === 0) return [];
  await loadFonts(shown.flat().flatMap(({ lines }) => lines.flat()), style);
  options.signal?.throwIfAborted();

  const host = document.createElement("div");
  host.className = "frame";
  host.ariaHidden = "true";
  Object.assign(host.style, {
    position: "fixed",
    inset: "0 auto auto 0",
    width: `${frame.width}px`,
    height: `${frame.height}px`,
    visibility: "hidden",
    contain: "strict",
  });
  document.body.append(host);
  const root = createRoot(host);
  try {
    const range = document.createRange();
    const rectsOf = (word: Element) => {
      range.selectNodeContents(word);
      const space = word.firstChild;
      if (space?.nodeValue === " ") range.setStartAfter(space);
      return [...range.getClientRects()].filter((r) => r.width > 0);
    };

    // Measure Latin & Arabic baseline ascents once on a tiny 2-word probe instead of mutating a 1000-cue DOM tree.
    const probe = { ...style, width: 100, isFixed: false };
    flushSync(() =>
      root.render(
        <div style={placeOf(probe)}>
          <Subtitle lines={[PROBE_WORDS]} style={probe} />
        </div>,
      ),
    );
    const ascents = [":not([lang])", "[lang]"].map((script) => {
      const word = host.querySelector(`.subtitle span${script} > [data-word]`);
      if (!word) return 0;
      const rect = rectsOf(word)[0];
      if (!rect) return 0;
      const mark = document.createElement("i");
      mark.style.display = "inline-block";
      word.append(mark);
      const ascent = mark.getBoundingClientRect().bottom - rect.top;
      mark.remove();
      return ascent;
    });
    const [latinAscent, arabicAscent] = ascents;
    const font = arabicFont(style.arabicFont);

    const em = emIn(style, frame);
    const origin = host.getBoundingClientRect();
    const placed: Placed[] = new Array(shown.length);

    /** A word that `Subtitle` keeps apart from what is around it. Of that, each character can be on either side of it. */
    const piecesIn = (word: Element): PlacedPiece[] => {
      const itself = word.lastElementChild as Element;
      const { left } = itself.getBoundingClientRect();
      const pieces = [{ text: itself.textContent ?? "", x: left - origin.left, rtl: false, isWord: true }];
      let isAfter = false;
      for (const node of word.childNodes) {
        if (node === itself) isAfter = true;
        if (!(node instanceof Text)) continue;
        let end = 0;
        for (const text of node.data) {
          range.setStart(node, end);
          range.setEnd(node, (end += text.length));
          const { left: at, width } = range.getBoundingClientRect();
          // Not the space before the word, nor the mark that only says how to read it.
          if (text.trim() && width > 0) pieces.push({ text, x: at - origin.left, rtl: isAfter ? at < left : at > left, isWord: false });
        }
      }
      return pieces;
    };

    /** A word letter by letter, in the lines that it's on: one that is longer than a line goes on in the next. */
    const brokenUp = (word: Element, step: number): { text: string; rects: DOMRect[]; letters: PlacedPiece[] }[] => {
      const lines: { text: string; rects: DOMRect[]; letters: PlacedPiece[] }[] = [];
      const node = word.lastElementChild?.firstChild;
      let end = 0;
      for (const text of node instanceof Text ? lettersOf(node.data) : []) {
        range.setStart(node as Text, end);
        range.setEnd(node as Text, (end += text.length));
        const rect = [...range.getClientRects()].findLast(({ width }) => width > 0);
        if (!rect) continue;
        let line = lines.at(-1);
        if (!line || Math.abs(line.rects[0].top - rect.top) > step) lines.push((line = { text: "", rects: [], letters: [] }));
        line.text += text;
        line.rects.push(rect);
        line.letters.push({ text, x: rect.left - origin.left, rtl: false, isWord: true });
      }
      return lines;
    };

    /** The lines of a subtitle that is on the page. */
    const measured = (subtitle: HTMLElement, inOrder: Item[], align: SubtitleStyle["align"]): PlacedLine[] => {
      const lines: PlacedLine[] = [];
      let next = 0;
      for (const part of subtitle.children) {
        for (const word of wordsIn(part)) {
          const arabic = word.parentElement?.lang === "ar";
          const rects = rectsOf(word);
          const at = next++;
          if (rects.length === 0) continue;
          const { index, text, numbered, below, secondary } = inOrder[at];
          const scale = secondary ? style.belowScale * style.secondBelowScale : below ? style.belowScale : 1;
          const step = (em * Math.min(1, scale)) / 2;
          // Punctuation can stand apart from its word where the direction of the text changes. The brackets around the
          // reference of a verse and around its number do so too, but are drawn together with the rest.
          const isOne = numbered || inOrder[at].reference || isReference(inOrder[at]);
          const main = isOne ? around(rects) : rects.reduce((a, r) => (r.width > a.width ? r : a));
          const rtl = (part as HTMLElement).dir === "rtl";
          const pieces = rtl && !arabic && !isOne ? piecesIn(word) : undefined;
          const put = (text: string, rect: DOMRect, all: readonly DOMRect[], pieces?: PlacedPiece[]) => {
            const baseline = rect.top - origin.top + (arabic ? arabicAscent : latinAscent) * scale;
            let line = lines.find(
              (l) => Math.abs(l.baseline - baseline) < step && l.words[0]?.below === below && l.words[0]?.secondary === secondary,
            );
            if (!line) lines.push((line = { left: Infinity, right: -Infinity, baseline, rtl, align, words: [] }));
            line.left = Math.min(line.left, ...all.map((r) => r.left - origin.left));
            line.right = Math.max(line.right, ...all.map((r) => r.right - origin.left));
            const placed: PlacedWord = { index, at, text, arabic, rect: { x: rect.left - origin.left, y: rect.top - origin.top, width: rect.width, height: rect.height } };
            line.words.push({ ...placed, ...(below && { below }), ...(secondary && { secondary }), ...(pieces && { pieces }) });
          };
          const isSpaced = !arabic && !isOne && Boolean(style.letterSpacing);
          const isBroken = !isOne && rects.some(({ top }) => Math.abs(top - main.top) > step);
          const broken = isSpaced || isBroken ? brokenUp(word, step) : [];
          if (broken.length === 0) put(arabic ? writtenIn(font, text) : text, main, rects, pieces);
          // What is around the word, if that has pieces, is where it starts.
          broken.forEach(({ text, rects, letters }, i) => {
            const own = isSpaced ? letters : [{ ...letters[0], text }];
            put(text, around(rects), rects, isSpaced || pieces ? [...own, ...(i === 0 ? (pieces?.slice(1) ?? []) : [])] : undefined);
          });
        }
      }
      for (const line of lines) line.words.sort((a, bWord) => a.rect.x - bWord.rect.x);
      return lines;
    };

    // Lay out cues in bounded batches so hour-long transcripts stay responsive and cancelable.
    for (let start = 0; start < shown.length; start += BATCH) {
      options.signal?.throwIfAborted();
      const end = Math.min(shown.length, start + BATCH);
      flushSync(() =>
        root.render(
          shown.slice(start, end).flatMap((parts, b) =>
            parts.map(({ kind, lines, style }) => (
              <div key={`${start + b} ${kind}`} style={placeOf(style)}>
                <Subtitle lines={lines} style={style} />
              </div>
            )),
          ),
        ),
      );
      const subtitles = [...host.querySelectorAll<HTMLElement>(".subtitle")];
      if (!style.isFixed) tighten(subtitles);

      let next = 0;
      for (let b = start; b < end; b++) {
        const parts = shown[b].map(({ lines, style }) => {
          const subtitle = subtitles[next++];
          return { box: rectIn(origin, subtitle), lines: measured(subtitle, lines.flat(), style.align) };
        });
        const shifts = makeRoom(parts.map(({ box }) => box), frame, leastGap(style) * em);
        const boxStays = shown[b].map(({ lines }) => lines.some((line) => line[0]?.below === true));
        placed[b] = {
          boxes: parts.map(({ box }, i) => lower(box, shifts[i])),
          ...(boxStays.some(Boolean) && { boxStays }),
          lines: parts.flatMap(({ lines }, i) =>
            lines.map((line) => ({ ...line, baseline: line.baseline + shifts[i], words: line.words.map((word) => ({ ...word, rect: lower(word.rect, shifts[i]) })) })),
          ),
        };
      }
      options.onProgress?.(end / shown.length);
      if (end < shown.length) await yieldFrame();
    }
    return placed;
  } finally {
    root.unmount();
    host.remove();
  }
}
