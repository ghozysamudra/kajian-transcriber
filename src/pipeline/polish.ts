import type { Lexicon } from "./lexicon.ts";
import { endsSentence, isArabic, plain, spokenEnd, withPunctuationOf } from "./text.ts";
import type { Word } from "./types.ts";

/** Words this close follow each other in one breath (s). */
const CLOSE = 0.7;

/** Words that both languages have, in Arabic script. */
const IN_ARABIC: Record<string, string> = {
  ...{ ya: "يا", ana: "أنا", antum: "أنتم", amin: "آمين", aamiin: "آمين", allah: "الله", allahu: "الله", muhammad: "محمد" },
  ...{ rasulullah: "رسول الله", subhanallah: "سبحان الله", alhamdulillah: "الحمد لله", insyaallah: "إن شاء الله" },
  ...{ masyaallah: "ما شاء الله", bismillah: "بسم الله", bismillahirrahmanirrahim: "بسم الله الرحمن الرحيم" },
};
/** Where a "ya" is held, as in recitation, the models put it this far apart (s). */
const HELD = 1.6;

/** Puts such a word into Arabic script where it stands alone in front of Arabic words, and not after Indonesian ones. */
function borrowedBack(picked: Word[]): Word[] {
  const words: Word[] = [];
  for (let i = 0; i < picked.length; i++) {
    const [last, w, next] = [words.at(-1), picked[i], picked[i + 1]];
    const alone = w.lang === "id" && next && isArabic(next.text) && (!last || isArabic(last.text));
    const arabic = alone && IN_ARABIC[plain(w.text)];
    if (!arabic) words.push(w);
    else if (plain(next.text) === arabic && next.start - w.start < HELD) {
      words.push({ ...next, start: w.start });
      i++;
    } else {
      const each = withPunctuationOf(arabic, w.text).split(" ");
      const length = (spokenEnd(w, next) - w.start) / each.length;
      each.forEach((text, n) => words.push({ ...w, text, lang: "ar", start: w.start + n * length, end: w.start + (n + 1) * length }));
    }
  }
  return words;
}

// Every model punctuates and capitalises as if it had heard whole sentences of its own. Where they take turns within
// one sentence, that leaves full stops and capitals in the middle of it.

/** Tidies the seams between the models in one block of the transcript, and gives words the length they were spoken. */
export function polish(picked: Word[], lexicon: Lexicon): Word[] {
  const words: Word[] = [];
  for (const w of borrowedBack(picked)) {
    const last = words.at(-1);
    if (last && plain(last.text) === plain(w.text) && w.start - last.start < 0.3) {
      if (w.conf > last.conf) words[words.length - 1] = { ...w, start: last.start };
      continue;
    }
    words.push({ ...w });
  }

  words.forEach((w, i) => {
    const last = words[i - 1];
    if (!last || w.start - last.start > CLOSE + 0.075 * last.text.length) return;
    if (/[^.]\.$/.test(last.text) && /^\p{Ll}/u.test(w.text)) last.text = last.text.slice(0, -1);
    if (last.lang === w.lang || endsSentence(last.text) || isArabic(last.text) || w.lang === "ar") return;
    const lower = w.text.toLowerCase();
    if (/^\p{Lu}\p{Ll}/u.test(w.text) && lexicon.origin(lower, w.lang, true) === "native") w.text = lower;
  });

  // The engine marks a recording that ends inside a sentence with dots; here it is only the end of a block.
  const end = words.at(-1);
  if (end) end.text = end.text.replace(/(\.{3}|…)$/, "") || end.text;

  return words.map((w, i) => {
    const next = words[i + 1]?.start ?? Infinity;
    return { ...w, end: Math.max(spokenEnd(w, words[i + 1]), Math.min(w.end, next)) };
  });
}

const SHORT = 25;
const LONG = 60;
const TOO_LONG = 140;

/** Marks where paragraphs start in `words`, which follow `before`. */
export function markParagraphs(before: Word[], words: Word[]): Word[] {
  let count = 0;
  for (let i = before.length - 1; i >= 0; i--) {
    count++;
    if (before[i].para) break;
  }
  let last = before.at(-1);
  return words.map((w) => {
    const pause = last ? w.start - last.end : 0;
    const ended = last ? endsSentence(last.text) : true;
    const para =
      !last ||
      (ended && (count >= LONG || (count >= SHORT && pause > 1.2) || pause > 4)) ||
      (count >= TOO_LONG && (pause > 0.4 || /[,،]$/.test(last.text)));
    count = para ? 1 : count + 1;
    last = w;
    return para ? { ...w, para: true } : w;
  });
}
