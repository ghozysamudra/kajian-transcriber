import type { CSSProperties } from "react";
import { isReference, readsRightToLeft, scriptRuns } from "../pipeline/text.ts";
import { arabicFont, latinFont, nearestWeight } from "../style/fonts.ts";
import { readableOn, type SubtitleStyle } from "../style/style.ts";

interface Shown {
  text: string;
  quran?: string;
}

/** The lines of one subtitle in its style, without a position. Has to be inside a `.frame`, which it takes its size from. */
export function Subtitle({ lines, style, spoken }: { lines: Shown[][]; style: SubtitleStyle; spoken?: Shown }) {
  const latin = latinFont(style.font);
  const arabic = arabicFont(style.arabicFont);
  const css = {
    "--size": style.size,
    "--outline": style.outline > 0 && !style.box ? `${style.outline / 100}em` : undefined,
    "--outline-color": style.outlineColor,
    "--arabic-font": `"${arabic.css}", "${arabic.name}", serif`,
    "--arabic-scale": `${style.arabicScale}em`,
    "--arabic-weight": nearestWeight(arabic, style.weight),
    "--arabic-color": style.arabicColor ?? style.color,
    "--mark-color": style.highlight === "box" ? readableOn(style.highlightColor) : style.highlightColor,
    "--mark-box": style.highlightColor,
    color: style.color,
    fontFamily: `"${latin.css}", "${latin.name}", sans-serif`,
    fontWeight: nearestWeight(latin, style.weight),
    textAlign: style.align,
    textTransform: style.uppercase ? "uppercase" : undefined,
    textShadow: style.shadow > 0 && !style.box ? `0.03em 0.05em 0.09em rgb(0 0 0 / ${style.shadow / 100})` : undefined,
    ...(style.box && {
      background: `color-mix(in srgb, ${style.boxColor} ${style.boxOpacity * 100}%, transparent)`,
      borderRadius: `${style.boxRadius / 100}em`,
      padding: "0.32em 0.6em",
    }),
  } as CSSProperties;

  return (
    <span className="subtitle" style={css} data-highlight={spoken ? style.highlight : undefined}>
      {lines.map((line, l) => (
        <span key={l} dir={readsRightToLeft(line) ? "rtl" : "ltr"}>
          {scriptRuns(line).map((run, r) => {
            const words = run.words.map((w, i) => (
              <span key={i} data-word style={isReference(w) ? { whiteSpace: "nowrap" } : undefined}>
                {i > 0 && " "}
                {w === spoken && style.highlight !== "none" ? <mark>{w.text}</mark> : w.text}
              </span>
            ));
            return (
              <span key={r}>
                {r > 0 && " "}
                {run.arabic ? (
                  <span lang="ar" dir="rtl">
                    {words}
                  </span>
                ) : (
                  words
                )}
              </span>
            );
          })}
        </span>
      ))}
    </span>
  );
}
