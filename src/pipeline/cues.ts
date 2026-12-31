import { LONGEST, NO_RECITATION, type Recitation } from "./recitation.ts";
import { endsClause, endsSentence, isReference, lengthOf, plain, scriptRuns } from "./text.ts";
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
};

/** One subtitle: words[from..to), the second line starting at `line2` if there is one. */
export interface Cue {
  from: number;
  to: number;
  line2?: number;
  start: number;
  end: number;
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
  /** When each word is over, with the note that is held at its end. */
  until: Float64Array;
  /** The verse of the Qur'an that is recited at each word, or -1. */
  verse: Int32Array;
}

/** Puts the recitation that was heard in the recording next to the words, which may also be a translation of it. */
function timingOf(words: Word[], { held, verses }: Recitation): Timing {
  const until = new Float64Array(words.length);
  const verse = new Int32Array(words.length).fill(-1);
  let [h, v] = [0, 0];
  words.forEach((w, i) => {
    while (h < held.length && held[h].end <= w.end) h++;
    until[i] = held[h]?.start <= w.end + 0.01 ? held[h].end : w.end;
    const middle = (w.start + w.end) / 2;
    while (v < verses.length && verses[v].end < middle) v++;
    if (verses[v]?.start <= middle) verse[i] = v;
  });
  return { until, verse };
}

/** Whether words[i] goes on with the verse of the word before it, however long the reciter took to get there. */
const goesOn = (words: Word[], { until, verse }: Timing, i: number) =>
  verse[i] >= 0 && verse[i] === verse[i - 1] && words[i].start - until[i - 1] < LONGEST;

/** Whether there is a pause before words[i] that starts a new subtitle. A note held between two Arabic words is none. */
function pauseBefore(words: Word[], { until }: Timing, i: number, pause: number): boolean {
  const [last, w] = [words[i - 1], words[i]];
  return w.start - (last.lang === "ar" && w.lang === "ar" ? until[i - 1] : last.end) >= pause;
}

/** How good a place it is to break after words[i], from about −1 (a natural pause) to 0.5 (right after "in the"). */
function breakCost(words: Word[], timing: Timing, i: number): number {
  const [w, next] = [words[i], words[i + 1]];
  if (!next) return 0;
  // Within a verse, a breath is a better place than a long vowel; in speech, a drawn-out word is as good as a pause.
  const over = goesOn(words, timing, i + 1) ? timing.until[i] : w.end;
  let cost = -Math.min(0.5, Math.max(0, next.start - over) * 0.9);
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
export function buildCues(words: Word[], options: CueOptions, recitation = NO_RECITATION): Cue[] {
  const cues: Cue[] = [];
  const timing = timingOf(words, recitation);
  const phrases = options.arabic ? phraseEdges(words) : new Set<number>();
  for (let from = 0; from < words.length; ) {
    let to = from + 1;
    while (to < words.length && !mustBreak(words, timing, to, phrases, options)) to++;
    cues.push(...divide(words, timing, from, to, options));
    from = to;
  }
  return time(words, timing, cues, options);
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
function mustBreak(words: Word[], timing: Timing, i: number, phrases: Set<number>, o: CueOptions): boolean {
  const [last, w] = [words[i - 1], words[i]];
  if (w.cue) return w.cue === "new";
  if (isReference(w)) return false;
  if (phrases.has(i) || (o.sentences && (endsSentence(last.text) || startsVerse(last, w)))) return true;
  return !goesOn(words, timing, i) && (w.para === true || pauseBefore(words, timing, i, o.pause));
}

/** Divides words[from..to) into subtitles within the limits, at the best places overall. */
function divide(words: Word[], timing: Timing, from: number, to: number, o: CueOptions): Cue[] {
  const n = to - from;
  const { until, verse } = timing;
  const limit = o.limit === "words" ? o.maxWords : o.maxCharacters;
  const best = new Float64Array(n + 1).fill(Infinity);
  const start = new Int32Array(n + 1);
  best[0] = 0;
  for (let j = 1; j <= n; j++) {
    let characters = -1;
    let held = false;
    /** Seconds of notes that are held before the last word. */
    let notes = 0;
    for (let i = j - 1; i >= 0; i--) {
      characters += lengthOf(words[from + i].text) + 1;
      const size = o.limit === "words" ? j - i : characters;
      if (i < j - 1) notes += until[from + i] - words[from + i].end;
      const duration = words[from + j - 1].end - words[from + i].start - notes;
      const tooLong = duration > MAX_DURATION && !(verse[from + i] >= 0 && verse[from + j - 1] >= 0);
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
    cues.unshift({ from: a, to: b, line2: o.lines === 2 ? secondLine(words, timing, a, b) : undefined, start: words[a].start, end: until[b - 1] });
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
function time(words: Word[], timing: Timing, cues: Cue[], o: CueOptions): Cue[] {
  return cues.map((cue, i) => {
    const latest = i + 1 < cues.length ? Math.max(cue.start + GAP, cues[i + 1].start - GAP) : Infinity;
    const wanted = Math.max(cue.end + LINGER, cue.start + o.minDuration);
    // Without this, short pauses would make the subtitles flicker.
    const end = latest - wanted < LINGER || (cue.to < words.length && goesOn(words, timing, cue.to)) ? latest : wanted;
    return { ...cue, end: Math.min(end, latest) };
  });
}

export const cueWords = (words: Word[], cue: Cue): Word[][] =>
  cue.line2 === undefined ? [words.slice(cue.from, cue.to)] : [words.slice(cue.from, cue.line2), words.slice(cue.line2, cue.to)];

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

/** How many characters a second somebody has to read. */
export const readingSpeed = (words: Word[], cue: Cue) => letters(words, cue.from, cue.to) / (cue.end - cue.start);

export function cueStats(words: Word[], cues: Cue[]): CueStats {
  let [characters, seconds, fast] = [0, 0, 0];
  for (const c of cues) {
    characters += letters(words, c.from, c.to);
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
