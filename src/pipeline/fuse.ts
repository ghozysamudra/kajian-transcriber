import { canBeArabic, type Lexicon, type Origin } from "./lexicon.ts";
import { arabicOdds, certainty } from "./odds.ts";
import { ALIKE, consonants, type Echo, echoPairs } from "./sound.ts";
import { isArabic, plain, spokenEnd } from "./text.ts";
import { type Hypotheses, type HypWord, LANGS, type Lang, type Span } from "./types.ts";

// Three models hear the same audio, each in its own language only. This picks, moment by moment, which one to believe.
//
// Every word a model wrote is evidence for or against its language being spoken there. An everyday Indonesian word hardly
// ever comes out of Arabic speech, even if the model was not certain of it; recitation spelled in Latin letters ("man
// kharaja fi thalabil ilmin") hardly ever comes out of Indonesian speech, however sure the model is. The Arabic model
// turns anything into Arabic words, so those count by their odds of being real (odds.ts). The likeliest path through
// time, with a price on every change of language, is the language track; the transcript takes each stretch from its
// model (pick.ts).

/**
 * Evidence is in natural log units, for a whole word: how much likelier it makes its language than another one. The
 * values were tuned on 96 minutes of kajian by two speakers that were written down by hand, and on recordings that mix
 * the three languages or have Javanese in them.
 */
export interface FuseOptions {
  /** An everyday Indonesian word that the model is certain of, one that it isn't, and how fast the one turns into the other. */
  native: number;
  doubtful: number;
  fade: number;
  /** What each letter of it from the sixth to the tenth adds: long words don't come out of other speech by accident. */
  long: number;
  /** An English word that the model is certain of; others say less. */
  english: number;
  /** Religious words that Indonesian has borrowed from Arabic. */
  loan: number;
  /** Against Indonesian: a word of its model that is none. Nearly always that is Arabic, spelled by ear. */
  foreign: number;
  /** Against a language: a word of its model that may be a name, or that the model didn't catch. */
  name: number;
  /** The least and the most that one Arabic word says, whatever its odds. */
  arabicLeast: number;
  arabicMost: number;
  /**
   * For Arabic, every word that both models heard, but that is no Indonesian one; the log-probability from which on the
   * Arabic one counts as not sure at all; and how much of what speaks against that one still counts.
   */
  agree: number;
  agreeSure: number;
  agreeDoubt: number;
  /**
   * Against a model that wrote nothing while another one wrote something (per second), besides what that says: where the
   * other one made sense, and where it didn't.
   */
  missing: number;
  silent: number;
  /** Arabic words with worse odds than this are no better than nothing. */
  junk: number;
  /** Price of changing language, and how much of it is left in a pause. */
  change: number;
  pause: number;
  /** Added price of changing language in the middle of a word. */
  cut: number;
}

export const FUSE_DEFAULTS: FuseOptions = {
  native: 2.5,
  doubtful: 1.2,
  fade: 0.15,
  long: 0.2,
  english: 1.6,
  loan: 0.85,
  foreign: 3.5,
  name: 0.3,
  arabicLeast: -3.5,
  arabicMost: 1,
  agree: 1.6,
  agreeSure: 2,
  agreeDoubt: 0.5,
  missing: 3,
  silent: 0.3,
  junk: -3,
  change: 2.3,
  pause: 0.4,
  cut: 0.8,
};

const STEP = 0.04;
/** The models may time the same word this much differently: no change of language there cuts it (frames). */
const SLACK = 2;
/** Gaps inside a sentence that don't count as a model having missed something, and the longest inside a quote (s). */
const BREATH = 0.6;
const RECITING = 1.5;

/** Where words come from. Unknown ones are "foreign" only if they may be Arabic; the others say no more than a name. */
const origins = (words: HypWord[], lang: Exclude<Lang, "ar">, lexicon: Lexicon): Origin[] =>
  lexicon
    .origins(words, lang)
    .map((origin, i) => (origin === "foreign" && !(lang === "id" && canBeArabic(words[i].text)) ? "name" : origin));

function evidence(w: HypWord, lang: Lang, origin: Origin | null, o: FuseOptions): number {
  const { text, conf } = w;
  switch (origin) {
    case null:
      if (!isArabic(text)) return /\p{L}/u.test(text) ? -o.foreign : 0;
      return Math.max(o.arabicLeast, Math.min(o.arabicMost, arabicOdds(w)));
    case "native":
      // The English model keeps quiet about other languages, or makes up English sentences that it isn't certain of.
      if (lang === "en") return o.english * certainty(conf);
      return (
        o.doubtful +
        (o.native - o.doubtful) * Math.exp(Math.min(0, conf) / o.fade) +
        o.long * Math.min(5, Math.max(0, plain(text).length - 5))
      );
    case "foreign":
      return -o.foreign;
    case "name":
      return -o.name;
    case "neutral":
      return lang === "id" ? o.loan : 0;
  }
}

interface Track {
  /** What the words say, spread over the time that they take (per second). */
  evidence: Float32Array;
  /** The same as far as it speaks against models that wrote nothing: an Arabic word then counts by its odds alone. */
  alone: Float32Array;
  /** Whether the word there is no better than nothing. */
  junk: Uint8Array;
  /** Index of the word in each frame; -1: a short gap; -2: nothing written. */
  word: Int32Array;
  /** How long each word takes (s). */
  lengths: number[];
  /** Whether leaving the track in this frame cuts a word, and whether entering it does. */
  leave: Uint8Array;
  enter: Uint8Array;
}

function track(words: HypWord[], lang: Lang, lexicon: Lexicon, o: FuseOptions, from: number, frames: number): Track {
  const t: Track = {
    evidence: new Float32Array(frames),
    alone: new Float32Array(frames),
    junk: new Uint8Array(frames),
    word: new Int32Array(frames).fill(-2),
    lengths: [],
    leave: new Uint8Array(frames),
    enter: new Uint8Array(frames),
  };
  const frame = (time: number) => Math.min(frames, Math.max(0, Math.round((time - from) / STEP)));
  const sources = lang === "ar" ? null : origins(words, lang, lexicon);
  words.forEach((w, i) => {
    const next = words[i + 1];
    const end = spokenEnd(w, next);
    const a = frame(w.start);
    const b = Math.max(a + 1, frame(end));
    const length = (b - a) * STEP;
    t.lengths.push(length);
    const says = evidence(w, lang, sources && sources[i], o);
    const odds = lang === "ar" && isArabic(w.text) ? arabicOdds(w) : null;
    t.evidence.fill(says / length, a, b);
    t.alone.fill(Math.max(says, odds ?? says) / length, a, b);
    if (odds !== null && odds < o.junk) t.junk.fill(1, a, b);
    t.word.fill(i, a, b);
    const inside = a + 1 + SLACK;
    t.leave.fill(1, inside, Math.max(inside, frame(Math.min(w.end, end)) - SLACK));
    t.enter.fill(1, inside, Math.max(inside, b - SLACK));
    if (next && next.start - end <= BREATH) t.word.fill(-1, b, Math.max(b, frame(next.start)));
  });
  return t;
}

/**
 * Sounds that are no Indonesian words are a quote, written down in each script: "illa zilluhu", إلا ظله. How strongly
 * each word of the Indonesian model speaks for Arabic by that; null: not at all.
 */
function agreement(words: HypWord[], heard: Echo[], lexicon: Lexicon, o: FuseOptions): (number | null)[] {
  const origin = origins(words, "id", lexicon);
  const sure = heard.map(({ conf }) => Math.max(0, 1 + conf / o.agreeSure));
  const result: (number | null)[] = words.map(() => null);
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
    for (let i = from; foreign && i < to; i++) result[i] = origin[i] === "foreign" ? o.agree * sure[i] : 0;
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

  // cost[s][t], per second: what speaks against the language; and having written nothing where another model wrote
  // something, unless it wrote the same sounds a moment earlier or later. Even doubtful words are better than none, but
  // not those that are no better than nothing themselves.
  const cost = tracks.map((own, s) => {
    const c = new Float32Array(frames);
    for (let t = 0; t < frames; t++) {
      if (own.word[t] !== -2) {
        c[t] = -own.evidence[t];
        continue;
      }
      let [best, alone, silence] = [-Infinity, 0, true];
      tracks.forEach((other, r) => {
        const word = other.word[t];
        if (word < 0 || (langs[s] !== "en" && bothWrote(langs[r], word))) return;
        silence = false;
        if (other.junk[t]) return;
        best = Math.max(best, other.evidence[t]);
        alone = Math.max(alone, other.alone[t]);
      });
      if (silence) continue;
      c[t] = (alone > 0 ? o.missing : o.silent) + alone + (best > -Infinity ? Math.max(0, -best) : 0);
    }
    return c;
  });

  if (heard.id) {
    const agreed = agreement(h.id as HypWord[], heard.id, lexicon, o);
    for (let t = 0; t < frames; t++) {
      const word = tracks[id].word[t];
      const arabic = agreed[word] ?? null;
      if (arabic === null) continue;
      cost[ar][t] = Math.min(cost[ar][t], o.agreeDoubt * cost[ar][t]) - arabic / tracks[id].lengths[word];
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
