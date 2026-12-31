import type { Lexicon, Origin } from "./lexicon.ts";
import { ALIKE, consonants, type Echo, echoPairs } from "./sound.ts";
import { isArabic, plain, spokenEnd } from "./text.ts";
import { type Hypotheses, type HypWord, LANGS, type Lang, type Span } from "./types.ts";

// Three models hear the same audio, each in its own language only. This picks, moment by moment, which one to believe.
//
// Every word a model wrote is evidence for or against its language being spoken there. A real Indonesian word, written
// with certainty, hardly ever comes out of Arabic speech; recitation spelled in Latin letters ("man kharaja fi thalabil
// ilmin") hardly ever comes out of Indonesian speech, however sure the model is. The Arabic model turns anything into
// Arabic words, but is only certain of them when it hears Arabic. The likeliest path through time, with a price on
// every change of language, is the language track; the transcript takes each stretch from its model (pick.ts).

/**
 * Evidence is in natural log units per second of speech. The values were tuned on half an hour of kajian by two speakers
 * and of mixed recordings, and hold up when any of them is changed by a third.
 */
export interface FuseOptions {
  /** A real word of the language written with full certainty, and the log-probability at which it says nothing. */
  native: number;
  sure: number;
  /** The least that a real word says that is too long to come out by accident. */
  long: number;
  /** Religious words that Indonesian has borrowed from Arabic. */
  loan: number;
  /** Words that are not of the model's language, and capitalised unknown ones, which are usually names. */
  foreign: number;
  name: number;
  /** The same as `native` and `sure` for Arabic, and how strongly doubtful words speak against it. */
  arabic: number;
  arabicSure: number;
  arabicDoubt: number;
  /**
   * For Arabic, where both models heard the same sounds, but wrote no Indonesian words; and the log-probability from
   * which on the Arabic ones count as not sure at all.
   */
  agree: number;
  agreeSure: number;
  /**
   * Against Arabic, where real Indonesian words sound like Arabic ones that are not sure; and the log-probability from
   * which on the Indonesian ones are too unsure themselves to say so.
   */
  respelled: number;
  respelledSure: number;
  /** Against a model that wrote nothing while another one understood speech, or at least wrote something. */
  missing: number;
  silent: number;
  /** Price of changing language, and how much of it is left in a pause. */
  change: number;
  pause: number;
  /** Added price of changing language in the middle of a word. */
  cut: number;
}

export const FUSE_DEFAULTS: FuseOptions = {
  native: 5.5,
  sure: 0.036,
  long: 1,
  loan: 0.3,
  foreign: 1.4,
  name: 0.7,
  arabic: 0.75,
  arabicSure: 0.036,
  arabicDoubt: 0.5,
  agree: 2,
  agreeSure: 0.6,
  respelled: 2,
  respelledSure: 0.2,
  missing: 4.8,
  silent: 0.5,
  change: 0.6,
  pause: 0.4,
  cut: 0.8,
};

const STEP = 0.04;
/** The models may time the same word this much differently: no change of language there cuts it (frames). */
const SLACK = 2;
/** Gaps inside a sentence that don't count as a model having missed something, and the longest inside a quote (s). */
const BREATH = 0.6;
const RECITING = 1.5;

function evidence({ text, conf }: HypWord, lang: Lang, origin: Origin | null, o: FuseOptions): number {
  switch (origin) {
    case null:
      if (!isArabic(text)) return /\p{L}/u.test(text) ? -o.foreign : 0;
      return Math.max(-o.arabicDoubt, o.arabic * (1 + conf / o.arabicSure));
    case "native":
      return Math.max(plain(text).length > 5 && conf > -0.5 ? o.long : 0, o.native * (1 + conf / o.sure));
    case "foreign":
      return -o.foreign;
    case "name":
      return -o.name;
    case "neutral":
      return lang === "id" ? o.loan : 0;
  }
}

interface Track {
  evidence: Float32Array;
  /** Index of the word in each frame; -1: a short gap; -2: nothing written. */
  word: Int32Array;
  /** Whether leaving the track in this frame cuts a word, and whether entering it does. */
  leave: Uint8Array;
  enter: Uint8Array;
}

function track(words: HypWord[], lang: Lang, lexicon: Lexicon, o: FuseOptions, from: number, frames: number): Track {
  const t: Track = {
    evidence: new Float32Array(frames),
    word: new Int32Array(frames).fill(-2),
    leave: new Uint8Array(frames),
    enter: new Uint8Array(frames),
  };
  const frame = (time: number) => Math.min(frames, Math.max(0, Math.round((time - from) / STEP)));
  const origins = lang === "ar" ? null : lexicon.origins(words, lang);
  words.forEach((w, i) => {
    const next = words[i + 1];
    const end = spokenEnd(w, next);
    const a = frame(w.start);
    const b = Math.max(a + 1, frame(end));
    t.evidence.fill(evidence(w, lang, origins && origins[i], o), a, b);
    t.word.fill(i, a, b);
    const inside = a + 1 + SLACK;
    t.leave.fill(1, inside, Math.max(inside, frame(Math.min(w.end, end)) - SLACK));
    t.enter.fill(1, inside, Math.max(inside, b - SLACK));
    if (next && next.start - end <= BREATH) t.word.fill(-1, b, Math.max(b, frame(next.start)));
  });
  return t;
}

/** What it means for a word of the Indonesian model that the Arabic one heard the same sounds. */
interface Agreement {
  /** How strongly that speaks for Arabic (positive) or against it (negative); null: not at all. */
  arabic: number | null;
  /** The word is as good in Arabic, so it is no proof of Indonesian: "hakim", الحكيم. */
  shared: boolean;
}

/**
 * Sounds that are no Indonesian words are a quote, written down in each script: "illa zilluhu", إلا ظله. Real Indonesian
 * words that the Arabic model isn't sure of are Indonesian in Arabic letters: "definisi", دفني سي.
 */
function agreement(words: HypWord[], heard: Echo[], lexicon: Lexicon, o: FuseOptions): Agreement[] {
  const origin = lexicon.origins(words, "id");
  const sure = heard.map(({ conf }) => Math.max(0, 1 + conf / o.agreeSure));
  const result: Agreement[] = words.map((_, i) =>
    origin[i] === "native" && heard[i].same >= ALIKE
      ? { arabic: -o.respelled * (1 - sure[i]) * Math.max(0, 1 + words[i].conf / o.respelledSure), shared: heard[i].conf > -o.arabicSure }
      : { arabic: null, shared: false },
  );
  // A quote goes on through words that Indonesian has borrowed, and through ones without a consonant ("wa").
  const quoted = (i: number) =>
    heard[i].same >= (origin[i] === "foreign" ? ALIKE : 0.8) || /^[aeiouwy']+$/.test(plain(words[i].text));
  for (let from = 0; from < words.length; ) {
    let to = from;
    let foreign = false;
    while (to < words.length && origin[to] !== "native" && quoted(to)) {
      if (to > from && words[to].start - words[to - 1].end > RECITING) break;
      if (origin[to] === "foreign" && consonants(words[to].text)) foreign = true;
      to++;
    }
    for (let i = from; foreign && i < to; i++) result[i].arabic = origin[i] === "foreign" ? o.agree * sure[i] : 0;
    from = Math.max(to, from + 1);
  }
  return result;
}

/** Which language is spoken when: consecutive spans that together cover [from, to). */
export function languageTrack(
  h: Hypotheses,
  lexicon: Lexicon,
  from: number,
  to: number,
  options: Partial<FuseOptions> = {},
  precomputedEchoes?: [Echo[], Echo[]],
): Span[] {
  const o = { ...FUSE_DEFAULTS, ...options };
  const langs = LANGS.filter((l) => h[l]);
  if (langs.length === 0) return [];
  const frames = Math.max(1, Math.ceil((to - from) / STEP));
  const tracks = langs.map((l) => track(h[l] as HypWord[], l, lexicon, o, from, frames));
  const [id, ar] = [langs.indexOf("id"), langs.indexOf("ar")];
  const pair = h.id && h.ar ? (precomputedEchoes ?? echoPairs(h.id, h.ar)) : undefined;
  const heard: Partial<Record<Lang, Echo[]>> = pair ? { id: pair[0], ar: pair[1] } : {};
  const same = (echo?: Echo) => echo !== undefined && echo.same >= ALIKE;
  /** Whether the Indonesian and the Arabic model both wrote this word of one of them. */
  const bothWrote = (lang: Lang, word: number) =>
    same(heard[lang]?.[word]) && same(heard[lang === "id" ? "ar" : "id"]?.[heard[lang]?.[word].as ?? -1]);

  // cost[s][t], per second: what speaks against the language; and having written nothing, as far as another model
  // understood the speech there, unless it wrote the same sounds a moment earlier or later. Even doubtful words are
  // better than none.
  const cost = tracks.map((own, s) => {
    const c = new Float32Array(frames);
    for (let t = 0; t < frames; t++) {
      if (own.word[t] !== -2) {
        c[t] = -own.evidence[t];
        continue;
      }
      let best = -Infinity;
      tracks.forEach((other, r) => {
        const word = other.word[t];
        if (word < 0 || (langs[s] !== "en" && bothWrote(langs[r], word))) return;
        best = Math.max(best, other.evidence[t]);
      });
      if (best > -Infinity) c[t] = Math.max(o.missing * Math.min(1, (best + 1) / 2), o.silent - best);
    }
    return c;
  });

  if (heard.id) {
    const agreed = agreement(h.id as HypWord[], heard.id, lexicon, o);
    for (let t = 0; t < frames; t++) {
      const { arabic = null, shared = false } = agreed[tracks[id].word[t]] ?? {};
      if (arabic !== null) cost[ar][t] = (arabic < 0 ? cost[ar][t] : Math.min(0, cost[ar][t])) - arabic;
      if (shared) cost[id][t] = Math.max(cost[id][t], -o.loan);
    }
  }

  const n = langs.length;
  const back = new Uint8Array(frames * n);
  let best = cost.map((c) => c[0] * STEP);
  for (let t = 1; t < frames; t++) {
    const next: number[] = [];
    for (let s = 0; s < n; s++) {
      let [value, prev] = [best[s], s];
      for (let r = 0; r < n; r++) {
        if (r === s) continue;
        const quiet = tracks[r].word[t] < 0 && tracks[s].word[t] < 0;
        const price = o.change * (quiet ? o.pause : 1) + o.cut * (tracks[r].leave[t] + tracks[s].enter[t]);
        if (best[r] + price < value) [value, prev] = [best[r] + price, r];
      }
      next.push(value + cost[s][t] * STEP);
      back[t * n + s] = prev;
    }
    best = next;
  }

  const spans: Span[] = [];
  let s = best.indexOf(Math.min(...best));
  let end = frames;
  for (let t = frames - 1; t >= 0; t--) {
    const prev = t > 0 ? back[t * n + s] : -1;
    if (prev === s) continue;
    spans.unshift({ lang: langs[s], start: from + t * STEP, end: end === frames ? to : from + end * STEP });
    end = t;
    s = prev;
  }
  return spans;
}
