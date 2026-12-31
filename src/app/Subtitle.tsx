import type { CSSProperties } from "react";
import { isArabic, readsRightToLeft, scriptRuns } from "../pipeline/text.ts";
import { arabicFont, latinFont, nearestWeight, writtenIn } from "../style/fonts.ts";
import { readableOn, type SubtitleStyle } from "../style/style.ts";

interface Shown {
  text: string;
  quran?: string;
  /** Its place in the transcript. */
  index?: number;
  /** It stands below a verse. */
  below?: boolean;
}

/**
 * Words with a no-break space in them, such as a reference, are not torn apart by the end of a line. Neither are words of
 * a translation such as "izin-Nya", unless they are so long that they may not fit.
 */
const isWhole = (w: Shown) => w.text.includes("\u00A0") || (w.below && w.text.length <= 16);

const kindOf = (line: Shown[]) => (line[0]?.below ? "below" : line.some((w) => w.quran && isArabic(w.text)) ? "verse" : undefined);

/** The lines of one subtitle in its style, without a position. Has to be inside a `.frame`, which it takes its size from. */
export function Subtitle({ lines, style, spoken }: { lines: Shown[][]; style: SubtitleStyle; /** The place of the word being spoken. */ spoken?: number }) {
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
    "--verse-line": arabic.verseLine,
    "--below-scale": `${style.belowScale}em`,
    "--below-color": style.belowColor ?? style.color,
    "--verse-gap": style.highlight === "box" ? 0.3 : 0.12,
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
    <span className="subtitle" style={css} data-highlight={spoken === undefined ? undefined : style.highlight}>
      {lines.map((line, l) => (
        <span key={l} dir={readsRightToLeft(line) ? "rtl" : "ltr"} className={kindOf(line)}>
          {(line[0]?.below ? [{ arabic: false, words: line }] : scriptRuns(line)).map((run, r) => {
            const words = run.words.map((w, i) => {
              const text = run.arabic ? writtenIn(arabic, w.text) : w.text;
              const Mark = spoken !== undefined && w.index === spoken && style.highlight !== "none" ? "mark" : isWhole(w) ? "span" : undefined;
              return (
                <span key={i} data-word>
                  {i > 0 && " "}
                  {/* The space before it is not part of this, or the line could not end there. */}
                  {Mark ? <Mark className={isWhole(w) ? "whitespace-nowrap" : undefined}>{text}</Mark> : text}
                </span>
              );
            });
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
