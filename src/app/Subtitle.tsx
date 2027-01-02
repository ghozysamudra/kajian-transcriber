import type { CSSProperties } from "react";
import { isArabic, isReference, readsRightToLeft, scriptRuns } from "../pipeline/text.ts";
import type { Lang } from "../pipeline/types.ts";
import { arabicFont, latinFont, nearestWeight, writtenIn } from "../style/fonts.ts";
import { colorOf, lineGap, readableOn, secondBelowGap, type SubtitleStyle, verseGap } from "../style/style.ts";

export interface Shown {
  text: string;
  lang?: Lang;
  quran?: string;
  /** Its place in the transcript. */
  index?: number;
  /** It stands below a verse, or below another language. */
  below?: boolean;
  /** It is the second translation below the main one, when both Indonesian and English are shown. */
  secondary?: boolean;
  /** It is the reference to a verse, shown in a place of its own when detached. */
  reference?: boolean;
}

/**
 * Words with a no-break space in them, such as a reference, are not torn apart by the end of a line. Neither are words of
 * a translation such as "izin-Nya", unless they are so long that they may not fit.
 */
const isWhole = (w: Shown) => w.text.includes("\u00A0") || (w.below && w.text.length <= 16);

/**
 * Goes before a Latin word in a line that reads from right to left. Without it, Firefox and Safari count the box of the
 * first word of a phrase among the Arabic before it, and "5 waktu" would be "waktu 5".
 */
const LEFT_TO_RIGHT = "\u200E";

/** What is around a word, and the word. */
const AROUND = /^([^\p{L}\p{N}]*)(.*?)([^\p{L}\p{M}\p{N}]*)$/su;

/**
 * A word in three pieces, the middle one being what is marked. That is all of it, except in a line that reads from right
 * to left: there, what ends a Latin phrase stands on the other side of it, and the box would go around all of the phrase.
 */
const piecesOf = (text: string, isApart: boolean) => (isApart && AROUND.exec(text)?.slice(1)) || ["", text, ""];

/**
 * In a text that was added, whatever has vowel signs is taken for a verse: nobody said what it is, and the signs need the
 * same room. So they do in what stands below something else.
 */
const isVerse = ({ text, quran, below }: Shown, isAdded: boolean) => isArabic(text) && (isAdded || below ? /\p{M}/u.test(text) : Boolean(quran));

const kindOf = (line: Shown[], isAdded: boolean) =>
  [line[0]?.below && "below", line[0]?.secondary && "secondary", line.some((w) => isVerse(w, isAdded)) && "verse"].filter(Boolean).join(" ") || undefined;

/** What a verse means is one text: a sign in it such as "ﷺ" is as large as its letters. */
const runsOf = (line: Shown[]) => (line[0]?.below && line.every((w) => w.lang !== "ar") ? [{ arabic: false, words: line }] : scriptRuns(line));

/** The lines of one subtitle in its style, without a position. Has to be inside a `.frame`, which it takes its size from. */
export function Subtitle({ lines, style, spoken }: { lines: Shown[][]; style: SubtitleStyle; /** The place of the word being spoken. */ spoken?: number }) {
  const latin = latinFont(style.font);
  const arabic = arabicFont(style.arabicFont);
  const [outlined, shaded] = [style.outline > 0 && !style.box, style.shadow > 0 && !style.box];
  const isAdded = style.lineHeight !== undefined;
  const css = {
    "--size": style.size,
    "--outline": outlined ? `${style.outline / 100}em` : undefined,
    "--outline-color": style.outlineColor,
    "--arabic-font": `"${arabic.css}", "${arabic.name}", serif`,
    "--arabic-scale": `${style.arabicScale}em`,
    "--arabic-weight": nearestWeight(arabic, style.weight),
    "--arabic-color": colorOf(style, { arabic: true }),
    "--verse-line": arabic.verseLine,
    "--below-scale": `${style.belowScale}em`,
    "--below-color": colorOf(style, { arabic: false, below: true }),
    "--below-arabic-color": colorOf(style, { arabic: true, below: true }),
    "--second-below-scale": `${style.belowScale * style.secondBelowScale}em`,
    "--second-below-color": colorOf(style, { arabic: false, below: true, secondary: true }),
    "--second-below-style": style.secondBelowItalic ? "italic" : "normal",
    "--second-below-gap": `calc(var(--size) * ${secondBelowGap(style)} * 1cqmin)`,
    "--line-gap": `${lineGap(style)}em`,
    "--verse-gap": `${verseGap(style)}em`,
    "--mark-color": style.highlight === "box" ? readableOn(style.highlightColor) : style.highlightColor,
    "--mark-box": style.highlightColor,
    "--shadow-color": shaded ? `rgb(0 0 0 / ${style.shadow / 100})` : undefined,
    "--line-height": style.lineHeight,
    "--letter-spacing": style.letterSpacing ? `${style.letterSpacing / 100}em` : undefined,
    color: style.color,
    fontFamily: `"${latin.css}", "${latin.name}", sans-serif`,
    fontWeight: nearestWeight(latin, style.weight),
    textAlign: style.align,
    textTransform: style.uppercase ? "uppercase" : undefined,
    // On many screens letters are as wide as whole pixels. Then a text would end its lines elsewhere in a saved video, which is larger.
    textRendering: isAdded ? "geometricPrecision" : undefined,
    ...(style.box && {
      background: `color-mix(in srgb, ${style.boxColor} ${style.boxOpacity * 100}%, transparent)`,
      borderRadius: `${style.boxRadius / 100}em`,
      padding: `${style.boxPadY / 100}em ${style.boxPadX / 100}em`,
    }),
    // Lines as even as possible are for a width that follows from them.
    ...(style.isFixed && { width: "auto", textWrap: "wrap" }),
  } as CSSProperties;

  return (
    <span className="subtitle" style={css} data-highlight={style.highlight} data-shadow={shaded ? (outlined ? "outline" : "letters") : undefined}>
      {lines.map((line, l) => (
        <span key={l} dir={readsRightToLeft(line) ? "rtl" : "ltr"} className={kindOf(line, isAdded)}>
          {runsOf(line).map((run, r) => {
            const words = run.words.map((w, i) => {
              const isApart = !run.arabic && readsRightToLeft(line) && !isReference(w);
              const [before, text, after] = piecesOf(run.arabic ? writtenIn(arabic, w.text) : w.text, isApart);
              return (
                <span key={i} data-word>
                  {i > 0 && " "}
                  {before}
                  {isApart && LEFT_TO_RIGHT}
                  {/* The space before it is not part of this, or the line could not end there. Nobody says what stands below a verse. */}
                  <span className={isWhole(w) ? "whitespace-nowrap" : undefined} data-said={w.below ? undefined : spoken !== undefined && w.index === spoken}>
                    {text}
                  </span>
                  {after}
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
