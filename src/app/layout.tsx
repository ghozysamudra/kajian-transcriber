import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import type { Frame, Placed, PlacedLine } from "../export/ass.ts";
import { type Cue, cueWords } from "../pipeline/cues.ts";
import { isArabic } from "../pipeline/text.ts";
import type { Word } from "../pipeline/types.ts";
import { arabicFont, latinFont, nearestWeight } from "../style/fonts.ts";
import { placeOf, type SubtitleStyle } from "../style/style.ts";
import { Subtitle } from "./Subtitle.tsx";

const wordsIn = (el: Element) => el.querySelectorAll<HTMLElement>("[data-word]");

/** Narrows subtitles that wrap to their longest line, which CSS alone cannot do. */
export function tighten(subtitles: Iterable<HTMLElement>): void {
  const all = [...subtitles];
  for (const subtitle of all) subtitle.style.width = "";
  const widths = all.map((subtitle) => {
    let [left, right] = [Infinity, -Infinity];
    for (const word of wordsIn(subtitle)) {
      for (const rect of word.getClientRects()) {
        left = Math.min(left, rect.left);
        right = Math.max(right, rect.right);
      }
    }
    const css = getComputedStyle(subtitle);
    const padding = Number.parseFloat(css.paddingLeft) + Number.parseFloat(css.paddingRight);
    const free = subtitle.clientWidth - padding - (right - left);
    return free > 1 ? `${(right - left + padding) / Number.parseFloat(css.fontSize) + 0.02}em` : "";
  });
  all.forEach((subtitle, i) => {
    subtitle.style.width = widths[i];
  });
}

/** Loads the parts of the style's fonts that these words need. */
async function loadFonts(words: Word[], style: SubtitleStyle): Promise<void> {
  const [latin, arabic] = [latinFont(style.font), arabicFont(style.arabicFont)];
  const letters = (wanted: boolean) => [...new Set(words.filter((w) => isArabic(w.text) === wanted).flatMap((w) => [...w.text]))].join("");
  await Promise.all([
    document.fonts.load(`${nearestWeight(latin, style.weight)} 20px "${latin.css}"`, `A0${letters(false)}`),
    document.fonts.load(`${nearestWeight(arabic, style.weight)} 20px "${arabic.css}"`, `ب0${letters(true)}`),
  ]);
}

/** Where the preview puts every subtitle and its words, for a picture of this size: lays them all out, out of sight. */
export async function layOut(words: Word[], cues: Cue[], style: SubtitleStyle, frame: Frame): Promise<Placed[]> {
  await loadFonts(words, style);
  const host = document.createElement("div");
  host.className = "frame";
  host.ariaHidden = "true";
  Object.assign(host.style, { position: "fixed", inset: "0 auto auto 0", width: `${frame.width}px`, height: `${frame.height}px`, visibility: "hidden", contain: "strict" });
  document.body.append(host);
  const root = createRoot(host);
  try {
    flushSync(() =>
      root.render(
        cues.map((cue) => (
          <div key={cue.from} style={placeOf(style)}>
            <Subtitle lines={cueWords(words, cue)} style={style} />
          </div>
        )),
      ),
    );
    const subtitles = [...host.querySelectorAll<HTMLElement>(".subtitle")];
    tighten(subtitles);

    const range = document.createRange();
    const rectsOf = (word: Element) => {
      range.selectNodeContents(word.lastChild as Node);
      return [...range.getClientRects()].filter((r) => r.width > 0);
    };
    // Something without height stands on the baseline.
    const ascents = [":not([lang])", "[lang]"].map((script) => {
      const word = host.querySelector(`.subtitle span${script} > [data-word]`);
      if (!word) return 0;
      const mark = document.createElement("i");
      mark.style.display = "inline-block";
      const top = rectsOf(word)[0].top;
      word.append(mark);
      const ascent = mark.getBoundingClientRect().bottom - top;
      mark.remove();
      return ascent;
    });

    const em = (style.size / 100) * Math.min(frame.width, frame.height);
    const origin = host.getBoundingClientRect();
    return subtitles.map((subtitle, n) => {
      const lines: PlacedLine[] = [];
      let index = cues[n].from;
      for (const part of subtitle.children) {
        for (const word of wordsIn(part)) {
          const arabic = word.parentElement?.lang === "ar";
          const rects = rectsOf(word);
          // Punctuation can stand apart from its word where the direction of the text changes.
          const main = rects.reduce((a, b) => (b.width > a.width ? b : a), rects[0]);
          const at = index++;
          if (!main) continue;
          const baseline = main.top - origin.top + ascents[arabic ? 1 : 0];
          let line = lines.find((l) => Math.abs(l.baseline - baseline) < em / 2);
          if (!line) lines.push((line = { left: Infinity, right: -Infinity, baseline, rtl: (part as HTMLElement).dir === "rtl", words: [] }));
          line.left = Math.min(line.left, ...rects.map((r) => r.left - origin.left));
          line.right = Math.max(line.right, ...rects.map((r) => r.right - origin.left));
          line.words.push({ index: at, arabic, rect: { x: main.left - origin.left, y: main.top - origin.top, width: main.width, height: main.height } });
        }
      }
      for (const line of lines) line.words.sort((a, b) => a.rect.x - b.rect.x);
      const box = subtitle.getBoundingClientRect();
      return { box: { x: box.left - origin.left, y: box.top - origin.top, width: box.width, height: box.height }, lines };
    });
  } finally {
    root.unmount();
    host.remove();
  }
}
