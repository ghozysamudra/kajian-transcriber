import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import type { Frame, Placed, PlacedLine } from "../export/ass.ts";
import { type Cue, cueLines, type Shown } from "../pipeline/cues.ts";
import { isArabic, isReference } from "../pipeline/text.ts";
import type { Word } from "../pipeline/types.ts";
import { arabicFont, latinFont, nearestWeight, writtenIn } from "../style/fonts.ts";
import { placeOf, type SubtitleStyle } from "../style/style.ts";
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
  const shown = cues.map((cue) => cueLines(words, cue));
  await loadFonts(shown.flat(2), style);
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
      range.selectNodeContents(word.lastChild as Node);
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

    const em = (style.size / 100) * Math.min(frame.width, frame.height);
    const origin = host.getBoundingClientRect();
    const placed: Placed[] = new Array(cues.length);

    // Lay out cues in bounded batches so hour-long transcripts stay responsive and cancelable.
    for (let start = 0; start < cues.length; start += BATCH) {
      options.signal?.throwIfAborted();
      const end = Math.min(cues.length, start + BATCH);
      const batch = cues.slice(start, end);
      flushSync(() =>
        root.render(
          batch.map((cue, b) => (
            <div key={cue.from} style={placeOf(style)}>
              <Subtitle lines={shown[start + b]} style={style} />
            </div>
          )),
        ),
      );
      const subtitles = [...host.querySelectorAll<HTMLElement>(".subtitle")];
      tighten(subtitles);

      for (let b = 0; b < subtitles.length; b++) {
        const subtitle = subtitles[b];
        const inOrder = shown[start + b].flat();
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
            const main = numbered || isReference(inOrder[at]) ? around(rects) : rects.reduce((a, r) => (r.width > a.width ? r : a));
            const baseline = main.top - origin.top + (arabic ? arabicAscent : below ? latinAscent * style.belowScale : latinAscent);
            let line = lines.find((l) => Math.abs(l.baseline - baseline) < em / 2);
            if (!line) lines.push((line = { left: Infinity, right: -Infinity, baseline, rtl: (part as HTMLElement).dir === "rtl", words: [] }));
            line.left = Math.min(line.left, ...rects.map((r) => r.left - origin.left));
            line.right = Math.max(line.right, ...rects.map((r) => r.right - origin.left));
            line.words.push({ index, at, text: arabic ? writtenIn(font, text) : text, arabic, ...(below && { below }), rect: { x: main.left - origin.left, y: main.top - origin.top, width: main.width, height: main.height } });
          }
        }
        for (const line of lines) line.words.sort((a, bWord) => a.rect.x - bWord.rect.x);
        const box = subtitle.getBoundingClientRect();
        placed[start + b] = {
          box: { x: box.left - origin.left, y: box.top - origin.top, width: box.width, height: box.height },
          lines,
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
