import { type Ayah, ayahsIn, limitOf, NO_COMMENTARY, withAyahs } from "./ayahs.ts";
import { LONGEST, NO_RECITATION, type Recitation } from "./recitation.ts";
import { endsClause, endsSentence, isReference, lengthOf, plain, scriptRuns, tokensOf } from "./text.ts";
import type { Word } from "./types.ts";

export interface CueOptions {
  /** What limits a subtitle, and by how much. */
  limit: "words" | "characters";
  maxWords: number;
  maxCharacters: number;
  /** Longer subtitles are split over this many lines. */
  lines: 1 | 2;
  /** Never put the end of a sentence and the start of the next in one subtitle. */
  sentences: boolean;
  /** Arabic phrases of some length get a subtitle of their own. */
  arabic: boolean;
  /** A silence this long always starts a new subtitle, but not within a verse of the Qur'an (s). */
  pause: number;
  /** Every subtitle stays at least this long, if the next one lets it (s). */
  minDuration: number;
  /** Every verse of the Qur'an is one subtitle, whatever the limits say. The options below are for these. */
  ayahs: boolean;
  /** They end with the number of the verse. */
  numbers: boolean;
  /** The language of the translation below them; "auto": that of the talk. */
  meaning: "auto" | "none" | "id" | "en";
  /** They say which surah and verse it is. */
  references: boolean;
}

export const CUE_DEFAULTS: CueOptions = {
  limit: "words",
  maxWords: 7,
  maxCharacters: 42,
  lines: 1,
  sentences: true,
  arabic: true,
  pause: 0.8,
  minDuration: 1,
  ayahs: true,
  numbers: true,
  meaning: "auto",
  references: true,
};

/** One subtitle: words[from..to), the second line starting at `line2` if there is one. */
export interface Cue {
  from: number;
  to: number;
  line2?: number;
  start: number;
  end: number;
  /** In a subtitle of verses: their numbers, each after the word where the verse ends, and what stands below them. */
  verse?: { numbers: { word: number; text: string }[]; below: string; lang: "id" | "en" };
}

/** Not counting the notes that a reciter holds; verses take as long as they take (s). */
const MAX_DURATION = 7;
/** Arabic phrases of fewer words stay within the sentence around them. */
const PHRASE = 3;
/** A subtitle lingers this long after its last word, and never touches the next one (s). */
const LINGER = 0.3;
const GAP = 0.04;

/** Words that belong to the one after them; a line that ends with one reads badly. */
const LEANS_ON_NEXT = new Set(
  `di ke dari yang dan dengan untuk pada oleh atau bahwa para si sang tidak tak akan sudah telah sedang adalah ialah sebuah seorang setiap semua
   lebih paling sangat dalam antara sebagai karena jika kalau maka agar supaya bagi tentang kepada daripada tanpa hingga sampai serta juga bukan belum
   the a an of to in on at for and or but with from by is are was were be that this these those my your his her its our their as if not no
   في من على إلى عن أن إن لا ما و ثم أو لم لن قد كل بين هذا هذه ذلك يا الذي التي`
    .split(/\s+/)
    .filter(Boolean),
);

/** When the words are said. */
interface Timing {
  /** When the voice sets in for each word. */
  from: Float64Array;
  /** When each word is over, with the note that is held at its end. */
  until: Float64Array;
  /** The verse of the Qur'an that is recited at each word, or -1. */
  verse: Int32Array;
}

/** Puts the recitation that was heard in the recording next to the words, which may also be a translation of it. */
function timingOf(words: Word[], { early, held, verses }: Recitation): Timing {
  const [from, until] = [new Float64Array(words.length), new Float64Array(words.length)];
  const verse = new Int32Array(words.length).fill(-1);
  let [e, h, v] = [0, 0, 0];
  words.forEach((w, i) => {
    while (e < early.length && early[e].end < w.start - 0.01) e++;
    from[i] = early[e]?.end <= w.start + 0.01 ? early[e].start : w.start;
    while (h < held.length && held[h].end <= w.end) h++;
    until[i] = held[h]?.start <= w.end + 0.01 ? held[h].end : w.end;
    const middle = (w.start + w.end) / 2;
    while (v < verses.length && verses[v].end < middle) v++;
    if (verses[v]?.start <= middle) verse[i] = v;
  });
  return { from, until, verse };
}

/** Whether words[i] goes on with the verse of the word before it, however long the reciter took to get there. */
const goesOn = ({ from, until, verse }: Timing, i: number) => verse[i] >= 0 && verse[i] === verse[i - 1] && from[i] - until[i - 1] < LONGEST;

/** Whether there is a pause before words[i] that starts a new subtitle. A note held between two Arabic words is none. */
function pauseBefore(words: Word[], { from, until }: Timing, i: number, pause: number): boolean {
  const [last, w] = [words[i - 1], words[i]];
  return (last.lang === "ar" && w.lang === "ar" ? from[i] - until[i - 1] : w.start - last.end) >= pause;
}

/** How good a place it is to break after words[i], from about −1 (a natural pause) to 0.5 (right after "in the"). */
function breakCost(words: Word[], timing: Timing, i: number): number {
  const [w, next] = [words[i], words[i + 1]];
  if (!next) return 0;
  // Within a verse, a breath is a better place than a long vowel; in speech, a drawn-out word is as good as a pause.
  const silence = goesOn(timing, i + 1) ? timing.from[i + 1] - timing.until[i] : next.start - w.end;
  let cost = -Math.min(0.5, Math.max(0, silence) * 0.9);
  if (endsSentence(w.text)) cost -= 0.8;
  else if (endsClause(w.text)) cost -= 0.5;
  else if (LEANS_ON_NEXT.has(plain(w.text).replace(/\p{M}/gu, ""))) cost += 0.4;
  if (w.lang !== next.lang) cost -= 0.35;
  if (startsVerse(w, next)) cost -= 0.8;
  return cost;
}

/** Whether a verse of the Qur'an ends with `last` and another one starts with `w`. They have no full stops. */
const startsVerse = (last: Word, w: Word) => last.quran !== undefined && w.quran !== undefined && last.quran !== w.quran;

const letters = (words: Word[], from: number, to: number) => {
  let n = Math.max(0, to - from - 1);
  for (let i = from; i < to; i++) n += lengthOf(words[i].text);
  return n;
};

/** Cuts a transcript into subtitles. */
export function buildCues(words: Word[], options: CueOptions, recitation = NO_RECITATION, commentary = NO_COMMENTARY): Cue[] {
  const cues: Cue[] = [];
  const timing = timingOf(words, recitation);
  const phrases = options.arabic ? phraseEdges(words) : new Set<number>();
  const ayahs = options.ayahs ? ayahsIn(words) : [];
  const places = ayahPlaces(words, ayahs);
  for (let from = 0; from < words.length; ) {
    let to = from + 1;
    while (to < words.length && !mustBreak(words, timing, to, phrases, places, options)) to++;
    const ayah = ayahs[places[from] - 1];
    cues.push(...divide(words, timing, from, to, ayah && limitOf(words, ayah, commentary), options));
    from = to;
  }
  const timed = time(timing, cues, words.length, options);
  return ayahs.length ? withAyahs(words, timed, ayahs, options, commentary) : timed;
}

/** For each word, which verse it belongs to, counted from 1; or 0. */
function ayahPlaces(words: Word[], ayahs: Ayah[]): Int32Array {
  const places = new Int32Array(words.length);
  ayahs.forEach(({ from, to }, i) => places.fill(i + 1, from, to));
  // A reference belongs to the verse before it.
  words.forEach((w, i) => {
    if (i > 0 && !places[i] && isReference(w)) places[i] = places[i - 1];
  });
  return places;
}

/** Where Arabic phrases start and where the text goes on after them. */
function phraseEdges(words: Word[]): Set<number> {
  const edges = new Set<number>();
  let at = 0;
  for (const run of scriptRuns(words)) {
    const end = at + run.words.length;
    if (run.arabic && run.words.length >= PHRASE) edges.add(at).add(end);
    at = end;
  }
  // A verse is a phrase of its own, together with its reference.
  words.forEach((w, i) => {
    if (i > 0 && (w.quran === undefined) !== (words[i - 1].quran === undefined)) edges.add(i);
  });
  return edges;
}

/** Whether words[i] starts a new subtitle whatever the limits say. */
function mustBreak(words: Word[], timing: Timing, i: number, phrases: Set<number>, places: Int32Array, o: CueOptions): boolean {
  const [last, w] = [words[i - 1], words[i]];
  if (w.cue) return w.cue === "new";
  if (isReference(w)) return false;
  if (places[i] !== places[i - 1]) return true;
  if (places[i]) return timing.from[i] - timing.until[i - 1] >= LONGEST;
  if (phrases.has(i) || (o.sentences && (endsSentence(last.text) || startsVerse(last, w)))) return true;
  return !goesOn(timing, i) && (w.para === true || pauseBefore(words, timing, i, o.pause));
}

/** Divides words[from..to) into subtitles within the limits, at the best places overall. An ayah has a limit of its own. */
function divide(words: Word[], timing: Timing, from: number, to: number, /** How many letters, for a verse. */ ayah: number | undefined, o: CueOptions): Cue[] {
  const n = to - from;
  const { until, verse } = timing;
  const byWords = o.limit === "words" && !ayah;
  const limit = ayah ?? (byWords ? o.maxWords : o.maxCharacters);
  const best = new Float64Array(n + 1).fill(Infinity);
  const start = new Int32Array(n + 1);
  best[0] = 0;
  for (let j = 1; j <= n; j++) {
    let characters = -1;
    let held = false;
    /** Seconds of notes that are held before the last word. */
    let notes = 0;
    for (let i = j - 1; i >= 0; i--) {
      // The reference in the transcript is not shown with an ayah, which has one of its own.
      if (!ayah || !isReference(words[from + i])) characters += lengthOf(words[from + i].text) + 1;
      const size = byWords ? j - i : characters;
      if (i < j - 1) notes += until[from + i] - words[from + i].end;
      const duration = words[from + j - 1].end - words[from + i].start - notes;
      const tooLong = !ayah && duration > MAX_DURATION && !(verse[from + i] >= 0 && verse[from + j - 1] >= 0);
      // Words kept together by hand may go over the limits, and so may a verse with its reference.
      if (j - i > 1 && !held && (size > limit || tooLong)) break;
      held = words[from + i].cue === "same" || isReference(words[from + i]);
      if (held && i > 0) continue;
      let cost = 1 + 0.7 * (1 - Math.min(1, size / limit)) ** 2;
      if (duration < Math.min(0.6, o.minDuration)) cost += 0.3;
      if (j < n) cost += breakCost(words, timing, from + j - 1);
      if (best[i] + cost < best[j]) {
        best[j] = best[i] + cost;
        start[j] = i;
      }
    }
  }
  const cues: Cue[] = [];
  for (let j = n; j > 0; j = start[j]) {
    const [a, b] = [from + start[j], from + j];
    // An ayah takes as many lines as it needs.
    const line2 = o.lines === 2 && !ayah ? secondLine(words, timing, a, b) : undefined;
    cues.unshift({ from: a, to: b, line2, start: timing.from[a], end: until[b - 1] });
  }
  return cues;
}

/** Where the second line of a long subtitle starts: near the middle, at a good place. */
function secondLine(words: Word[], timing: Timing, from: number, to: number): number | undefined {
  const total = letters(words, from, to);
  if (total <= 24 || to - from < 3) return undefined;
  let [at, least] = [from + 1, Infinity];
  for (let i = from + 1; i < to; i++) {
    const [first, second] = [letters(words, from, i), letters(words, i, to)];
    // A slightly longer second line looks better than a longer first one.
    const cost = Math.abs(first - second) / total + (first > second ? 0.05 : 0) + 0.3 * breakCost(words, timing, i - 1);
    if (cost < least) [at, least] = [i, cost];
  }
  return at;
}

/** Lets subtitles stay on screen a little longer than their words where there is room, and until the next within a verse. */
function time(timing: Timing, cues: Cue[], count: number, o: CueOptions): Cue[] {
  return cues.map((cue, i) => {
    const latest = i + 1 < cues.length ? Math.max(cue.start + GAP, cues[i + 1].start - GAP) : Infinity;
    const wanted = Math.max(cue.end + LINGER, cue.start + o.minDuration);
    // Without this, short pauses would make the subtitles flicker.
    const end = latest - wanted < LINGER || (cue.to < count && goesOn(timing, cue.to)) ? latest : wanted;
    return { ...cue, end: Math.min(end, latest) };
  });
}

/** A word as a subtitle shows it. */
export interface Shown extends Word {
  /** Its place in the transcript; −1: it is not in there. */
  index: number;
  /** The number of the verse follows it. */
  numbered?: boolean;
  /** It stands below a verse. */
  below?: boolean;
}

/** What a subtitle shows, line by line. */
export function cueLines(words: Word[], { from, to, line2, start, end, verse }: Cue): Shown[][] {
  const line = (a: number, b: number) =>
    words.slice(a, b).flatMap((w, k): Shown[] => {
      if (verse && isReference(w)) return [];
      const number = verse?.numbers.find(({ word }) => word === a + k);
      // They are held together: a line never starts with the number.
      return [{ ...w, index: a + k, ...(number && { text: `${w.text}\u00A0${number.text}`, numbered: true }) }];
    });
  const lines = line2 === undefined ? [line(from, to)] : [line(from, line2), line(line2, to)];
  if (verse?.below) lines.push(tokensOf(verse.below).map((text) => ({ text, start, end, lang: verse.lang, conf: 0, index: -1, below: true })));
  return lines.filter((shown) => shown.length > 0);
}

/** Index of the subtitle at `time`, or -1; and with `nearest`, of the last one before it. */
export function cueAt(cues: Pick<Cue, "start" | "end">[], time: number, nearest = false): number {
  let [low, high] = [0, cues.length - 1];
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (cues[mid].start <= time) low = mid + 1;
    else high = mid - 1;
  }
  return high >= 0 && (nearest || time < cues[high].end) ? high : -1;
}

export interface CueStats {
  count: number;
  words: number;
  /** Characters per second, on average, and how many subtitles are too fast to read. */
  speed: number;
  fast: number;
}

/** More than this many characters per second are hard to follow. */
export const FAST = 21;

/** How many characters there are to read. Below a verse, that is either the verse or what it means. */
const charactersOf = (words: Word[], { from, to, verse }: Cue) => Math.max(letters(words, from, to), verse?.below.length ?? 0);
/** How many characters a second somebody has to read. */
export const readingSpeed = (words: Word[], cue: Cue) => charactersOf(words, cue) / (cue.end - cue.start);

export function cueStats(words: Word[], cues: Cue[]): CueStats {
  let [characters, seconds, fast] = [0, 0, 0];
  for (const c of cues) {
    characters += charactersOf(words, c);
    seconds += c.end - c.start;
    if (readingSpeed(words, c) > FAST) fast++;
  }
  return {
    count: cues.length,
    words: cues.length ? words.length / cues.length : 0,
    speed: seconds ? characters / seconds : 0,
    fast,
  };
}
