import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import type { Frame, Placed, PlacedLine, PlacedPiece, Rect } from "../export/ass.ts";
import { type Cue, cueLines, type Shown } from "../pipeline/cues.ts";
import { isArabic, isReference } from "../pipeline/text.ts";
import type { Word } from "../pipeline/types.ts";
import { arabicFont, latinFont, nearestWeight, writtenIn } from "../style/fonts.ts";
import { leastGap, makeRoom, partsOf, placeOf, type SubtitleStyle } from "../style/style.ts";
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
  const widths = all.map((subtitle) => {
    let [left, right] = [Infinity, -Infinity];
    for (const word of wordsIn(subtitle)) {
      for (const rect of word.getClientRects()) {
        left = Math.min(left, rect.left);
        right = Math.max(right, rect.right);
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

/** Loads the parts of the style's fonts that these words need. */
async function loadFonts(words: Shown[], style: SubtitleStyle): Promise<void> {
  const [latin, arabic] = [latinFont(style.font), arabicFont(style.arabicFont)];
  const letters = (wanted: boolean) => [...new Set(words.filter((w) => isArabic(w.text) === wanted).flatMap((w) => [...w.text]))].join("");
  await Promise.all([
    document.fonts.load(`${nearestWeight(latin, style.weight)} 20px "${latin.css}"`, `A0${letters(false)}`),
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
export async function layOut(
  words: Word[],
  cues: Cue[],
  style: SubtitleStyle,
  frame: Frame,
  options: LayOutOptions = {},
): Promise<Placed[]> {
  if (cues.length === 0) return [];
  const shown = cues.map((cue) => partsOf(cueLines(words, cue), style));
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
    flushSync(() =>
      root.render(
        <div style={placeOf(style)}>
          <Subtitle lines={[PROBE_WORDS]} style={style} />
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
    const placed: Placed[] = new Array(cues.length);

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

    /** The lines of a subtitle that is on the page. */
    const measured = (subtitle: HTMLElement, inOrder: Shown[], align: SubtitleStyle["align"]): PlacedLine[] => {
      const lines: PlacedLine[] = [];
      let next = 0;
      for (const part of subtitle.children) {
        for (const word of wordsIn(part)) {
          const arabic = word.parentElement?.lang === "ar";
          const rects = rectsOf(word);
          const at = next++;
          if (rects.length === 0) continue;
          const { index, text, numbered, below } = inOrder[at];
          // Punctuation can stand apart from its word where the direction of the text changes. The brackets around the
          // reference of a verse and around its number do so too, but are drawn together with the rest.
          const isOne = numbered || isReference(inOrder[at]);
          const main = isOne ? around(rects) : rects.reduce((a, r) => (r.width > a.width ? r : a));
          const baseline = main.top - origin.top + (arabic ? arabicAscent : below ? latinAscent * style.belowScale : latinAscent);
          let line = lines.find((l) => Math.abs(l.baseline - baseline) < em / 2);
          const rtl = (part as HTMLElement).dir === "rtl";
          if (!line) lines.push((line = { left: Infinity, right: -Infinity, baseline, rtl, align, words: [] }));
          line.left = Math.min(line.left, ...rects.map((r) => r.left - origin.left));
          line.right = Math.max(line.right, ...rects.map((r) => r.right - origin.left));
          line.words.push({
            index,
            at,
            text: arabic ? writtenIn(font, text) : text,
            arabic,
            ...(below && { below }),
            rect: { x: main.left - origin.left, y: main.top - origin.top, width: main.width, height: main.height },
            ...(rtl && !arabic && !isOne && { pieces: piecesIn(word) }),
          });
        }
      }
      for (const line of lines) line.words.sort((a, bWord) => a.rect.x - bWord.rect.x);
      return lines;
    };

    // Lay out cues in bounded batches so hour-long transcripts stay responsive and cancelable.
    for (let start = 0; start < cues.length; start += BATCH) {
      options.signal?.throwIfAborted();
      const end = Math.min(cues.length, start + BATCH);
      const batch = cues.slice(start, end);
      flushSync(() =>
        root.render(
          batch.flatMap((cue, b) =>
            shown[start + b].map(({ isVerse, lines, style }) => (
              <div key={`${cue.from} ${isVerse}`} style={placeOf(style)}>
                <Subtitle lines={lines} style={style} />
              </div>
            )),
          ),
        ),
      );
      const subtitles = [...host.querySelectorAll<HTMLElement>(".subtitle")];
      tighten(subtitles);

      let next = 0;
      for (let b = start; b < end; b++) {
        const parts = shown[b].map(({ lines, style }) => {
          const subtitle = subtitles[next++];
          return { box: rectIn(origin, subtitle), lines: measured(subtitle, lines.flat(), style.align) };
        });
        const shifts = makeRoom(parts.map(({ box }) => box), frame, leastGap(style) * em);
        placed[b] = {
          boxes: parts.map(({ box }, i) => lower(box, shifts[i])),
          lines: parts.flatMap(({ lines }, i) =>
            lines.map((line) => ({ ...line, baseline: line.baseline + shifts[i], words: line.words.map((word) => ({ ...word, rect: lower(word.rect, shifts[i]) })) })),
          ),
        };
      }
      options.onProgress?.(end / cues.length);
      if (end < cues.length) await yieldFrame();
    }
    return placed;
  } finally {
    root.unmount();
    host.remove();
  }
}
