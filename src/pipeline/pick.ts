import type { Lexicon } from "./lexicon.ts";
import { arabicOdds, isLikelyArabic } from "./odds.ts";
import { ALIKE, consonants, type Echo, echoPairs, soundsLikeEndOf } from "./sound.ts";
import { endsClause, endsSentence, isArabic, middle, spokenEnd, usualLength, withPunctuationOf } from "./text.ts";
import { type Hypotheses, type HypWord, LANGS, type Lang, type Span, type Word } from "./types.ts";

/** How far apart two models may put the same moment (s). */
const APART = 0.1;
/** How sure a word must be to count although another language was chosen there; and next to one that was picked. */
const CERTAIN = -0.1;
const LIKELY: Record<Lang, number> = { id: -0.5, ar: -0.1, en: -0.5 };
/** The odds of an Arabic word that is next to a picked one, where no other model wrote anything (natural log odds). */
const POSSIBLE = -1.5;
/** How doubtful the last word of an Arabic phrase may be, and how far from the one before (s). */
const DOUBTFUL = -0.4;
const BREATH = 0.6;

/** A word of the transcript, and which one of its model it is. */
interface Pick {
  word: Word;
  at: number;
}

/** The transcript: the words of each span from the model of its language. */
export function pickWords(h: Hypotheses, spans: Span[], lexicon: Lexicon, precomputedEchoes?: [Echo[], Echo[]]): Word[] {
  const { id = [], ar = [] } = h;
  const pick = (lang: Lang, at: number, w: HypWord): Pick => ({
    word: { text: w.text, start: w.start, end: w.end, conf: w.conf, lang },
    at,
  });
  const picked = spans.flatMap(({ lang, start, end }) =>
    (h[lang] ?? []).flatMap((w, at) => (middle(w) >= start && middle(w) < end ? [pick(lang, at, w)] : [])),
  );
  const [inArabic, inIndonesian] = precomputedEchoes ?? echoPairs(id, ar);

  // Changes of language are only roughly timed, and models keep quiet about words that they take for another language:
  // "Amin" before يا رب العالمين. So words that fit between the picked ones, and are not there in the other script, are
  // kept: any certain Indonesian one, and likely ones next to a word that was picked from the same model.
  const taken = new Set(picked.map((p) => p.word.lang + p.at));
  const written: typeof spokenEnd = (w) => Math.min(w.end, w.start + usualLength(w.text)) - APART;
  for (const lang of LANGS) {
    h[lang]?.forEach((w, at, words) => {
      if (taken.has(lang + at) || w.conf < LIKELY[lang] || !consonants(w.text)) return;
      if (lang === "ar" ? !isLikelyArabic(w) : lexicon.origin(w.text, lang, true) === "foreign") return;
      const echo = lang === "id" ? inArabic[at] : lang === "ar" ? inIndonesian[at] : null;
      if (echo && echo.same >= ALIKE && taken.has((lang === "id" ? "ar" : "id") + echo.as)) return;
      const next = picked.findIndex((p) => p.word.start > w.start);
      const i = next < 0 ? picked.length : next;
      const [before, after] = [picked[i - 1], picked[i]];
      const beside = [before, after].some((p) => p?.word.lang === lang && Math.abs(p.at - at) === 1);
      if (!beside && (lang !== "id" || w.conf < CERTAIN)) return;
      const end = beside ? written : spokenEnd;
      if ((before && end(before.word, after?.word) > w.start) || (after && end(w, words[at + 1]) > after.word.start)) return;
      picked.splice(i, 0, pick(lang, at, w));
      taken.add(lang + at);
    });
  }

  // A quote often begins a word or two before the change of language, and the Indonesian model keeps quiet about it:
  // "beliau mengatakan" إذا صح الحديث. Where only the Arabic model wrote anything, even a doubtful word is better than
  // none, as long as it does not start a new clause after a finished one.
  const only = (w: HypWord) => ![id, h.en ?? []].some((words) => words.some((o) => o.start < w.end && written(o) > w.start));
  for (const step of [-1, 1]) {
    for (let i = step > 0 ? 0 : picked.length - 1; i >= 0 && i < picked.length; i += step) {
      const { word, at } = picked[i];
      const w = ar[at + step];
      if (word.lang !== "ar" || !w || taken.has("ar" + (at + step)) || !isArabic(w.text) || arabicOdds(w) < POSSIBLE || !only(w)) continue;
      const beyond = picked[i + step]?.word;
      const [first, second] = step > 0 ? [word, w] : [w, word];
      if ((step > 0 && endsClause(word.text)) || second.start - spokenEnd(first, second) > BREATH) continue;
      if (beyond && (step > 0 ? written(w) > beyond.start : written(beyond) > w.start)) continue;
      picked.splice(step > 0 ? i + 1 : i, 0, pick("ar", at + step, w));
      taken.add("ar" + (at + step));
      if (step < 0) i++;
    }
  }

  // A sentence of one word that both wrote, right after an Arabic phrase, is the last word of that: "العزيز hakim."
  picked.slice(1).forEach(({ at, word }, i) => {
    const before = picked[i];
    if (word.lang !== "id" || !endsSentence(word.text) || before.word.lang !== "ar") return;
    const [last, same] = [ar[before.at + 1], inArabic[at]];
    if (same.as !== before.at + 1 || same.part < ALIKE || last.conf < DOUBTFUL || !isLikelyArabic(last)) return;
    if (last.start - spokenEnd(before.word) >= BREATH) return;
    const text = endsClause(last.text) ? last.text : withPunctuationOf(last.text, word.text);
    picked[i + 1] = pick("ar", same.as, { ...last, text });
    taken.add("ar" + same.as);
  });

  // A formula goes on in the script it began in, although the models time its words a little differently: not صلى الله
  // "alaihi wasallam", and not عليه وسلم "alaihi wasallam" either.
  for (let i = 1; i < picked.length; i++) {
    const [{ word: before, at: last }, { word, at }] = [picked[i - 1], picked[i]];
    if (before.lang === word.lang || before.lang === "en" || word.lang === "en") continue;
    const { as, same } = (word.lang === "id" ? inArabic : inIndonesian)[at];
    const place = (word.lang === "id" ? id[at] : id[as])?.formula;
    if (same < ALIKE || place === undefined || (place === 0 && as !== last)) continue;
    if (as > last && !taken.has(before.lang + as)) {
      picked[i] = pick(before.lang, as, (before.lang === "id" ? id : ar)[as]);
      taken.add(before.lang + as);
    } else picked.splice(i--, 1);
  }

  // Where the models take turns, both may have written the same word ("الحكيم hakim"), or one of them the end of the
  // other's ("sekadar دار"). The more complete one stays; if both are, the one in Latin letters if it is a surer one.
  const twice = new Set<Word>();
  picked.slice(1).forEach((b, i) => {
    const pair = [picked[i], b];
    const [x, y] = [pair.find((p) => p.word.lang !== "ar"), pair.find((p) => p.word.lang === "ar")];
    if (!x || !y) return;
    const [latin, arabic] = [x.word, y.word];
    let [latinToo, arabicToo] = [false, false];
    if (latin.lang === "id") {
      const [inY, inX] = [inArabic[x.at], inIndonesian[y.at]];
      latinToo = inY.as === y.at && inY.part >= ALIKE;
      arabicToo = inX.as === x.at && inX.part >= ALIKE;
    } else if (lexicon.origin(latin.text, "en") === "neutral") {
      // Of the English words, only borrowed ones can be the same: "Allah".
      latinToo = arabicToo = echoPairs([latin], [arabic]).every(([echo]) => echo.part >= ALIKE);
    }
    if (latinToo && arabicToo) {
      // A single consonant is easily alike by chance, so such words must also be spoken at the same time.
      const end = (w: Word) => (consonants(w.text).length > 1 ? spokenEnd(w) : w.end);
      if (latin.start > end(arabic) + APART || arabic.start > end(latin) + APART) return;
      const surer = latin.conf > arabic.conf + 0.01 && lexicon.origin(latin.text, latin.lang as "id" | "en") === "native";
      twice.add(surer ? arabic : latin);
    } else if (latinToo && soundsLikeEndOf(latin.text, arabic.text) && middle(latin) > arabic.start && middle(latin) < spokenEnd(arabic)) twice.add(latin);
    else if (arabicToo && soundsLikeEndOf(arabic.text, latin.text) && middle(arabic) > latin.start && middle(arabic) < spokenEnd(latin)) twice.add(arabic);
  });
  return picked.map((p) => p.word).filter((w) => !twice.has(w));
}
