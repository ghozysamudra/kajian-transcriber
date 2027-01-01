import type { Lexicon } from "./lexicon.ts";
import { arabicOdds } from "./odds.ts";
import { consonants } from "./sound.ts";
import { isArabic, middle, plain, spokenEnd } from "./text.ts";
import { type Hypotheses, type HypWord, LANGS, type Lang, type Span, type Stretch } from "./types.ts";

// A short Arabic or English phrase inside an Indonesian sentence tends to vanish: each model hears a sentence that is
// mostly not in its language and keeps quiet about the odd part. What is left is a hole, or a few words that make no
// sense. Decoded on its own, the same stretch usually comes out right, so those stretches are played to every model
// again, cut exactly at the neighbouring words.

/** Seconds per value of the speech probabilities (512 samples at 16 kHz). */
export const SPEECH_STEP = 0.032;

const STEP = 0.02;
/** How bad words look, per second: for each unit of negative log-probability, for not being of the language, … */
const DOUBT: Record<Lang, number> = { id: 0.6, ar: 2, en: 0.6 };
const MAX_DOUBT = 1.5;
const FOREIGN = 0.8;
const NAME = 0.5;
/** An Arabic word with worse odds of being one than this looks bad too, by so much for each unit (natural log odds). */
const UNLIKELY = -1.5;
const UNLIKELIER = 0.5;
/** … and for not being there although somebody speaks. */
const MISSING = 1.4;
/** Words that look worse than this are worth checking. */
const DOUBTFUL = 0.75;
/** Speech without words shorter than this is no hole: words are longer than their timestamps say (s). */
const MIN_SPEECH = 0.6;
/** A silence this long separates two stretches (s). */
const SILENCE = 0.8;
const MAX_LENGTH = 24;
const PAD = 0.05;
/** What a second look must reach to count: mean log-probability, and how bad its words may look. */
const MIN_CONF = -1.05;
const MAX_COST = 1.1;
/** The same for a model that has words right before and after the stretch, and how near that is (s). */
const MIN_CONF_AGAIN = -0.4;
const NEAR = 0.9;
/** A word that is not of its model's language is still one that was said, and no guess, if the model was this sure of it. */
const CERTAIN = -0.1;

/** What the models make up when they are given noise or half a word: phrases from the videos they learned from. */
const MADE_UP = new RegExp(
  `^(${[
    "terima|kasih|terima kasih( (telah|sudah) menonton)?|selamat menikmati|sampai jumpa|ya",
    "thank you|thanks( for watching)?|yes|yeah|you|bye|oh|okay|come on|what|whats (that|this)|what (is (it|that|this)|happened|the hell|do you want( to do)?|are you doing)",
    "شكرا|شكرا لكم|نعم|اشتركوا في القناة|ترجمة نانسي قنقر",
  ].join("|")})$`,
);
/** The least pause before and after them (s). */
const ALONE = 0.5;
const madeUp = (words: HypWord[]) => MADE_UP.test(plain(words.map((w) => w.text).join(" ")));

/** Takes such phrases out of what a model wrote. They stand alone, and the model is only guessing how they begin. */
export function withoutMadeUp(words: HypWord[]): HypWord[] {
  const kept: HypWord[] = [];
  const pauseBefore = (i: number) => !words[i - 1] || !words[i] || words[i].start - words[i - 1].end > ALONE;
  for (let i = 0; i < words.length; ) {
    let length = words[i].conf < MIN_CONF && pauseBefore(i) ? 4 : 0;
    while (length > 0 && !(madeUp(words.slice(i, i + length)) && pauseBefore(i + length))) length--;
    if (length === 0) kept.push(words[i]);
    i += length || 1;
  }
  return kept;
}

/** How bad each word looks as a word of its language (0: certain, and in the word list). */
function badness(words: HypWord[], lang: Lang, lexicon: Lexicon): number[] {
  const origins = lang === "ar" ? null : lexicon.origins(words, lang);
  return words.map((w, i) => {
    const doubt = DOUBT[lang] * Math.min(-w.conf, MAX_DOUBT);
    if (!origins && isArabic(w.text)) return doubt + UNLIKELIER * Math.max(0, UNLIKELY - arabicOdds(w));
    if (!origins) return doubt + (/\p{L}/u.test(w.text) ? FOREIGN : 0);
    return doubt + (origins[i] === "foreign" ? FOREIGN : origins[i] === "name" ? NAME : 0);
  });
}

/** Stretches of [from, to) where somebody speaks and the transcript has nothing, or nothing it is sure of. */
export function doubtfulStretches(
  h: Hypotheses,
  spans: Span[],
  speech: Float32Array,
  lexicon: Lexicon,
  from: number,
  to: number,
): Stretch[] {
  const frames = Math.max(1, Math.round((to - from) / STEP));
  const frame = (t: number) => Math.min(frames, Math.max(0, Math.round((t - from) / STEP)));

  const sure = spans
    .flatMap(({ lang, start, end }) => {
      const words = h[lang] ?? [];
      const bad = badness(words, lang, lexicon);
      return words.filter((w, i) => middle(w) >= start && middle(w) < end && bad[i] <= DOUBTFUL);
    })
    .sort((a, b) => a.start - b.start);

  const open = new Uint8Array(frames).fill(1);
  sure.forEach((w, i) => open.fill(0, frame(w.start - 0.1), frame(spokenEnd(w, sure[i + 1]))));
  const speaking = (t: number) => speech[Math.floor((t * STEP) / SPEECH_STEP)] > 0.5;

  const found: Stretch[] = [];
  for (let a = 0; a < frames; a++) {
    if (!open[a]) continue;
    let b = a;
    while (b < frames && open[b]) b++;
    // [a, b) lies between two sure words: the parts of it where somebody speaks
    let [first, last, heard] = [-1, -1, 0];
    const close = () => {
      if (heard * STEP >= MIN_SPEECH) {
        const start = Math.max(a, first - Math.round(PAD / STEP));
        found.push({ start: from + start * STEP, end: from + Math.min(b, last + 1 + Math.round(PAD / STEP)) * STEP });
      }
      [first, last, heard] = [-1, -1, 0];
    };
    for (let t = a; t < b; t++) {
      if (!speaking(t)) continue;
      if (first >= 0 && ((t - last) * STEP > SILENCE || (t - first) * STEP > MAX_LENGTH)) close();
      if (first < 0) first = t;
      last = t;
      heard++;
    }
    close();
    a = b;
  }
  return found;
}

const inside = (w: HypWord, s: Stretch) => middle(w) >= s.start && middle(w) < s.end;

/** Puts what the models wrote on the second look into their hypotheses, wherever it beats the first. */
export function mergeSecondLook(
  h: Hypotheses,
  looks: { stretch: Stretch; words: Partial<Record<Lang, HypWord[]>> }[],
  lexicon: Lexicon,
): Hypotheses {
  const price = (words: HypWord[], lang: Lang, s: Stretch) => {
    const bad = badness(words, lang, lexicon);
    const lengths = words.map((w, i) => spokenEnd(w, words[i + 1]) - w.start);
    const written = lengths.reduce((a, b) => a + b, 0);
    const total = lengths.reduce((sum, d, i) => sum + bad[i] * d, 0);
    return { all: total + MISSING * Math.max(0, s.end - s.start - written), perSecond: total / Math.max(written, 0.01) };
  };
  const merged: Hypotheses = {};
  for (const lang of LANGS) {
    let words = h[lang];
    if (!words) continue;
    for (const { stretch, words: again } of looks) {
      const before = words.filter((w) => middle(w) < stretch.start).at(-1);
      const after = words.find((w) => middle(w) >= stretch.end);
      const near = (w?: HypWord) =>
        w !== undefined && Math.min(Math.abs(spokenEnd(w) - stretch.start), Math.abs(w.start - stretch.end)) < NEAR;
      // The cut may leave a neighbouring word in the stretch, or in held recitation the beginning or end of one: "فإن"
      // of فإنه.
      const piece = ({ text, start }: HypWord) =>
        [before, after].some((w) => {
          if (!w) return false;
          const [part, whole] = [plain(text), plain(w.text)];
          if (lang !== "ar" || part.length < 2 || !near(w)) return part === whole;
          return w === before ? whole.endsWith(part) : whole.startsWith(part) && start < w.start;
        });
      let second = again[lang] ?? [];
      if (madeUp(second)) continue;
      while (second.length > 0 && piece(second[0])) second = second.slice(1);
      while (second.length > 0 && piece(second[second.length - 1])) second = second.slice(0, -1);
      if (second.length === 0 || madeUp(second)) continue;
      // A model that was following the speech on both sides and still wrote nothing had its reasons.
      const kept = words.filter((w) => inside(w, stretch));
      const least = near(before) && near(after) && kept.length === 0 ? MIN_CONF_AGAIN : MIN_CONF;
      const conf = second.reduce((sum, w) => sum + w.conf, 0) / second.length;
      if (conf < least) continue;
      // The English model completes phrases it knows: a certain "see" after a doubtful "you" says nothing.
      if (lang === "en") second = second.map((w) => ({ ...w, conf: Math.min(w.conf, conf) }));
      // Heard within its sentence, a real word is mostly right, however doubtful: the second look may only add to it.
      const real = kept.filter((w) =>
        lang === "ar" ? isArabic(w.text) : w.conf > CERTAIN || lexicon.origin(w.text, lang, true) !== "foreign",
      );
      if (!real.every((w) => second.some((v) => consonants(v.text) === consonants(w.text)))) continue;
      const found = price(second, lang, stretch);
      if (found.perSecond > MAX_COST || found.all >= price(kept, lang, stretch).all) continue;
      words = [...words.filter((w) => !inside(w, stretch)), ...second].sort((a, b) => a.start - b.start);
    }
    merged[lang] = words;
  }
  return merged;
}
