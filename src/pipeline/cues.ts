import type { Writing } from "../quran/writing.ts";
import { type Ayah, ayahsIn, limitOf, NO_COMMENTARY, withAyahs } from "./ayahs.ts";
import { leansOnNext, type Second, secondsIn } from "./pairs.ts";
import { LONGEST, NO_RECITATION, type Recitation } from "./recitation.ts";
import { type Saying, sayingsOf } from "./repeats.ts";
import { asWritten, endsClause, endsSentence, isReference, lengthOf, scriptRuns, tokensOf } from "./text.ts";
import type { Stretch, Word } from "./types.ts";

export interface CueOptions extends Writing {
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
  /** Every verse of the Qur'an is one subtitle, whatever the limits say. Without it, what stands below a verse stays while that goes by. */
  ayahs: boolean;
  /** Verses end with their number. */
  numbers: boolean;
  /** The language(s) of the translation below them; "auto": that of the talk; "id+en" / "en+id": both, with the first as main. */
  meaning: "auto" | "none" | "id" | "en" | "id+en" | "en+id";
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
  quranText: "simple",
  pauseMarks: false,
};

/** One subtitle: words[from..to), the second line starting at `line2` if there is one. */
export interface Cue {
  from: number;
  to: number;
  line2?: number;
  start: number;
  end: number;
  /** In a subtitle of verses: their numbers, each after the word where the verse ends, and what stands below them. Those that share it are one object. */
  verse?: {
    numbers: { word: number; text: string }[];
    below: string;
    /** What the verse means alone, without the reference. */
    meaning?: string;
    /** A second translation below the main one, when both Indonesian and English are shown. */
    secondMeaning?: string;
    /** Language of the second translation. */
    secondLang?: "id" | "en";
    /** The reference(s) for the verse(s) in this subtitle, when references are shown. */
    reference?: string;
    lang: "id" | "en";
  };
  /** When what stands below the verse is there, where it stays for several subtitles. */
  stays?: Stretch;
  /** It was there before: the reciter goes back to it. */
  again?: true;
  /** What the second track says there. It stands below this one, except where a verse has a translation of its own. */
  second?: Second;
}

/** Not counting the notes that a reciter holds; verses take as long as they take (s). */
const MAX_DURATION = 7;
/** Arabic phrases of fewer words stay within the sentence around them. */
const PHRASE = 3;
/** A subtitle lingers this long after its last word, and never touches the next one (s). */
const LINGER = 0.3;
const GAP = 0.04;

/** When the words are said. */
interface Timing {
  /** When the voice sets in for each word. */
  from: Float64Array;
  /** When each word is over, with the note that is held at its end. */
  until: Float64Array;
  /** The verse of the Qur'an that is recited at each word, or -1. */
  verse: Int32Array;
  /** When what is said right before each word is over. That isn't the word before it where a reciter has gone back. */
  before: Float64Array;
  /** How often each word is said right after the one before it. */
  passed: Uint16Array;
  /** All that is said, in order of time, with the times above; only if some of it is said again. */
  sayings?: Saying[];
}

/** Puts the recitation that was heard in the recording next to the words, which may also be a translation of it. */
function timingOf(words: Word[], { early, held, verses }: Recitation): Timing {
  const [from, until, before] = [new Float64Array(words.length), new Float64Array(words.length), new Float64Array(words.length)];
  const verse = new Int32Array(words.length).fill(-1);
  const passed = new Uint16Array(words.length);
  let [e, h, v] = [0, 0, 0];
  let last: Saying | undefined;
  const sayings = sayingsOf(words).map((said): Saying => {
    const { index: i, start, end, again } = said;
    while (e < early.length && early[e].end < start - 0.01) e++;
    while (h < held.length && held[h].end <= end) h++;
    const heard: Saying = {
      ...said,
      start: early[e]?.end <= start + 0.01 ? early[e].start : start,
      end: held[h]?.start <= end + 0.01 ? held[h].end : end,
    };
    if (last?.index === i - 1) passed[i]++;
    if (!again) {
      [from[i], until[i], before[i]] = [heard.start, heard.end, last?.end ?? 0];
      const middle = (start + end) / 2;
      while (v < verses.length && verses[v].end < middle) v++;
      if (verses[v]?.start <= middle) verse[i] = v;
    }
    last = heard;
    return heard;
  });
  return { from, until, verse, before, passed, ...(sayings.length > words.length && { sayings }) };
}

/** Whether words[i] goes on with the verse of the word before it, however long the reciter took to get there. */
const goesOn = ({ from, before, verse }: Timing, i: number) => verse[i] >= 0 && verse[i] === verse[i - 1] && from[i] - before[i] < LONGEST;

/** Whether there is a pause before words[i] that starts a new subtitle. A note held between two Arabic words is none. */
function pauseBefore(words: Word[], { from, before }: Timing, i: number, pause: number): boolean {
  const [last, w] = [words[i - 1], words[i]];
  return (last.lang === "ar" && w.lang === "ar" ? from[i] - before[i] : w.start - last.end) >= pause;
}

/** How good a place it is to break after words[i], from about −1 (a natural pause) to 0.5 (right after "in the"). */
function breakCost(words: Word[], timing: Timing, i: number): number {
  const [w, next] = [words[i], words[i + 1]];
  if (!next) return 0;
  // Within a verse, a breath is a better place than a long vowel; in speech, a drawn-out word is as good as a pause.
  const silence = goesOn(timing, i + 1) ? timing.from[i + 1] - timing.before[i + 1] : next.start - w.end;
  let cost = -Math.min(0.5, Math.max(0, silence) * 0.9);
  if (endsSentence(w.text)) cost -= 0.8;
  else if (endsClause(w.text)) cost -= 0.5;
  else if (leansOnNext(w.text)) cost += 0.4;
  if (w.lang !== next.lang) cost -= 0.35;
  if (startsVerse(w, next)) cost -= 0.8;
  // Within what is said again, the subtitles would go back and forth.
  if (timing.passed[i + 1] > 1) cost += 0.5;
  return cost;
}

/** Whether a verse of the Qur'an ends with `last` and another one starts with `w`. They have no full stops. */
const startsVerse = (last: Word, w: Word) => last.quran !== undefined && w.quran !== undefined && last.quran !== w.quran;

const letters = (words: Word[], from: number, to: number) => {
  let [n, shown] = [0, 0];
  for (let i = from; i < to; i++) {
    if (words[i].written === "") continue;
    n += lengthOf(words[i].written ?? words[i].text);
    shown++;
  }
  return n + Math.max(0, shown - 1);
};

/** Cuts a transcript into subtitles, with what another track says below it. */
export function buildCues(words: Word[], options: CueOptions, recitation = NO_RECITATION, commentary = NO_COMMENTARY, others?: Word[]): Cue[] {
  const timing = timingOf(words, recitation);
  const phrases = options.arabic ? phraseEdges(words) : new Set<number>();
  const ayahs = ayahsIn(words);
  const places = ayahPlaces(words, ayahs);
  /** Divides words[from..to) wherever it has to be, and then within the limits. */
  const cut = (from: number, to: number, isBreak: (i: number) => boolean, limitFor: (at: number) => VerseLimit | undefined): Cue[] => {
    const cues: Cue[] = [];
    for (let at = from, next = from; at < to; at = next) {
      for (next = at + 1; next < to && !isBreak(next); ) next++;
      cues.push(...divide(words, timing, at, next, limitFor(at), options));
    }
    return cues;
  };
  const limitFor = (at: number): VerseLimit | undefined => {
    const ayah = ayahs[places[at] - 1];
    return ayah && { letters: limitOf(words, ayah, commentary, options.ayahs) };
  };
  const cues = cut(0, words.length, (i) => mustBreak(words, timing, i, phrases, places, options), limitFor);
  const quoted = ayahs.length > 0 ? withAyahs(words, cues, ayahs, options, commentary) : cues;
  /** What stands below a verse stays, while the verse goes by in subtitles like any others. */
  const goingBy = ({ from, to, verse }: Cue) => cut(from, to, (i) => mustBreakWithin(words, timing, i, phrases, options), () => ({})).map((cue) => ({ ...cue, verse }));
  const all = options.ayahs ? quoted : quoted.flatMap((cue) => (cue.verse ? goingBy(cue) : [cue]));
  return time(timing, goingBack(words, timing, others ? withSecond(words, all, others) : all), options);
}

/** Adds what another track says. Of the Qur'an, only a translation by people who know it is shown, and that is there already. */
function withSecond(words: Word[], cues: Cue[], others: Word[]): Cue[] {
  const seconds = secondsIn(words, cues, others);
  return cues.map((cue, i) => (cue.verse || !seconds[i] ? cue : { ...cue, second: seconds[i] }));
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
  const w = words[i];
  if (w.cue) return w.cue === "new";
  if (isReference(w)) return false;
  if (places[i] !== places[i - 1]) return true;
  if (places[i]) return timing.from[i] - timing.before[i] >= LONGEST;
  return mustBreakWithin(words, timing, i, phrases, o);
}

/** The same within a verse that isn't one subtitle, and in everything else. */
function mustBreakWithin(words: Word[], timing: Timing, i: number, phrases: Set<number>, o: CueOptions): boolean {
  const [last, w] = [words[i - 1], words[i]];
  if (w.cue) return w.cue === "new";
  if (isReference(w)) return false;
  if (phrases.has(i) || (o.sentences && (endsSentence(last.text) || startsVerse(last, w)))) return true;
  return !goesOn(timing, i) && (w.para === true || pauseBefore(words, timing, i, o.pause));
}

/** What a subtitle of a verse may hold. Without `letters`, that is what any subtitle may. */
interface VerseLimit {
  letters?: number;
}

/** Divides words[from..to) into subtitles within the limits, at the best places overall. */
function divide(words: Word[], timing: Timing, from: number, to: number, /** In a verse. */ verseLimit: VerseLimit | undefined, o: CueOptions): Cue[] {
  const n = to - from;
  const { until, verse } = timing;
  const ayah = verseLimit?.letters;
  const byWords = o.limit === "words" && !ayah;
  const limit = ayah ?? (byWords ? o.maxWords : o.maxCharacters);
  const best = new Float64Array(n + 1).fill(Infinity);
  const start = new Int32Array(n + 1);
  best[0] = 0;
  for (let j = 1; j <= n; j++) {
    let [count, characters] = [0, -1];
    let held = false;
    /** Seconds of notes that are held before the last word. */
    let notes = 0;
    for (let i = j - 1; i >= 0; i--) {
      // The reference in the transcript is not shown with a verse, which has one of its own. A joined word is counted once, at its end.
      const isEnd = i === j - 1 || words[from + i + 1].written !== "";
      if ((!verseLimit || !isReference(words[from + i])) && isEnd) {
        const shown = words[hostOf(words, from + i)];
        count++;
        characters += lengthOf(shown.written ?? shown.text) + 1;
      }
      const size = byWords ? count : characters;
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
    // An ayah takes as many lines as it needs, and a reference after it is in none of them.
    const line2 = o.lines === 2 && !ayah ? secondLine(words, timing, a, verseLimit && isReference(words[b - 1]) ? b - 1 : b) : undefined;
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
    if (words[i].written === "") continue;
    const [first, second] = [letters(words, from, i), letters(words, i, to)];
    // A slightly longer second line looks better than a longer first one.
    const cost = Math.abs(first - second) / total + (first > second ? 0.05 : 0) + 0.3 * breakCost(words, timing, i - 1);
    if (cost < least) [at, least] = [i, cost];
  }
  return least < Infinity ? at : undefined;
}

/** Shows subtitles again where a reciter goes back to what is in them. */
function goingBack(words: Word[], { sayings }: Timing, cues: Cue[]): Cue[] {
  if (!sayings) return cues;
  const places = new Int32Array(words.length);
  cues.forEach(({ from, to }, i) => places.fill(i, from, to));
  const shown: Cue[] = [];
  const known = new Set<number>();
  let last = -1;
  for (const { index, start, end } of sayings) {
    const place = places[index];
    if (place === last) {
      shown[shown.length - 1].end = end;
      continue;
    }
    shown.push({ ...cues[place], start, end, ...(known.has(place) && { again: true }) });
    known.add(place);
    last = place;
  }
  return shown;
}

/** Whether the same stands below two subtitles that follow each other. */
const sharesVerse = ({ verse }: Cue, next?: Cue) => Boolean(verse?.below || verse?.secondMeaning || verse?.reference) && verse === next?.verse;

/** Lets subtitles stay on screen a little longer than their words where there is room, and until the next within a verse. */
function time({ verse }: Timing, cues: Cue[], o: CueOptions): Cue[] {
  const timed = cues.map((cue, i): Cue => {
    const next = cues.at(i + 1);
    // What stays would flicker.
    const latest = next ? Math.max(cue.start + GAP, next.start - (sharesVerse(cue, next) ? 0 : GAP)) : Infinity;
    const wanted = Math.max(cue.end + LINGER, cue.start + o.minDuration);
    const isWithin = next !== undefined && verse[next.from] >= 0 && verse[next.from] === verse[cue.to - 1] && next.start - cue.end < LONGEST;
    // Without this, short pauses would make the subtitles flicker.
    const end = latest - wanted < LINGER || isWithin ? latest : wanted;
    return { ...cue, end: Math.min(end, latest) };
  });
  for (let from = 0, to = 0; from < timed.length; from = to) {
    for (to = from + 1; sharesVerse(timed[to - 1], timed[to]) && timed[to].start === timed[to - 1].end; ) to++;
    const stays = { start: timed[from].start, end: timed[to - 1].end };
    if (to > from + 1) for (const cue of timed.slice(from, to)) cue.stays = stays;
  }
  return timed;
}

/** A word as a subtitle shows it. */
export interface Shown extends Word {
  /** Its place in the transcript; −1: it is not in there. */
  index: number;
  /** The number of the verse follows it. */
  numbered?: boolean;
  /** It stands below a verse, or below what is said in another language. */
  below?: boolean;
  /** It is the second translation below the main one, when both Indonesian and English are shown. */
  secondary?: boolean;
  /** It is the reference to a verse, shown in a place of its own when detached. */
  reference?: boolean;
}

/** The word that is shown for words[i]: some ways to write the Qur'an join words that are two in the transcript. */
export function hostOf(words: Word[], i: number): number {
  while (i > 0 && words[i]?.written === "") i--;
  return i;
}

/** What a subtitle shows, line by line. */
export function cueLines(words: Word[], { from, to, line2, start, end, verse, second }: Cue, separateReference = false): Shown[][] {
  const line = (a: number, b: number) =>
    words.slice(a, b).flatMap((w, k): Shown[] => {
      if ((verse && isReference(w)) || w.written === "") return [];
      const number = verse?.numbers.find(({ word }) => hostOf(words, word) === a + k);
      const { written: text = w.text, ...word } = w;
      // They are held together: a line never starts with the number.
      return [{ ...word, text, index: a + k, ...(number && { text: `${text}\u00A0${number.text}`, numbered: true }) }];
    });
  const lines = line2 === undefined ? [line(from, to)] : [line(from, line2), line(line2, to)];
  const detached = separateReference && Boolean(verse?.reference);
  const belowText = detached ? (verse?.meaning ?? "") : (verse?.below ?? "");
  const below = verse ? tokensOf(belowText).map((text) => ({ text, lang: verse.lang })) : asWritten(second?.words ?? []);
  lines.push(below.map(({ text, lang }) => ({ text, start, end, lang, conf: 0, index: -1, below: true })));
  if (verse?.secondMeaning) {
    const secondLang = verse.secondLang ?? (verse.lang === "id" ? "en" : "id");
    lines.push(
      tokensOf(verse.secondMeaning).map((text) => ({ text, start, end, lang: secondLang, conf: 0, index: -1, below: true, secondary: true })),
    );
  }
  if (detached && verse?.reference) {
    lines.push(
      tokensOf(verse.reference).map((text) => ({ text, start, end, lang: verse.lang, conf: 0, index: -1, below: true, reference: true })),
    );
  }
  return lines.filter((shown) => shown.length > 0);
}

/**
 * What is said while a subtitle is there, in order of time. Each word is the spoken one until the next one starts, also where
 * a reciter goes back; the first one is from the start of the subtitle.
 */
export function spokenIn(words: Word[], { from, to, start, end }: Cue): Saying[] {
  const all = sayingsOf(words, from, to);
  // What is said again may be in this subtitle only when it's there another time.
  const here = all.length > to - from ? all.filter((said) => said.start >= start && said.start < end) : all;
  const [first, ...others] = here.length > 0 ? here : all;
  const said = [{ ...first, start }, ...others].map((one) => ({ ...one, index: hostOf(words, one.index) }));
  return said.filter(({ index }, i) => index !== said[i - 1]?.index);
}

/** The word of a subtitle that is said at `time`. */
export function spokenAt(words: Word[], cue: Cue, time: number): number {
  const said = spokenIn(words, cue);
  let i = 0;
  while (i + 1 < said.length && said[i + 1].start <= time) i++;
  return said[i].index;
}

/** Each subtitle once, in the order of the text, also if a reciter goes back to it. */
export const withoutReturns = (cues: Cue[]): Cue[] => (cues.some(({ again }) => again) ? cues.filter(({ again }) => !again).sort((a, b) => a.from - b.from) : cues);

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

/** How many characters a second somebody has to read. That is either the verse or what it means, and one of two languages. */
export function readingSpeed(words: Word[], { from, to, start, end, stays = { start, end }, verse, second }: Cue): number {
  const shown = words.slice(from, to).filter((w) => !verse || !isReference(w));
  const below = verse ? Math.max(verse.below.length, verse.secondMeaning?.length ?? 0) : second ? letters(second.words, 0, second.words.length) : 0;
  return Math.max(letters(shown, 0, shown.length) / (end - start), below / (stays.end - stays.start));
}

export function cueStats(words: Word[], cues: Cue[]): CueStats {
  let [characters, seconds, fast] = [0, 0, 0];
  // What comes back has been read before.
  const read = withoutReturns(cues);
  for (const c of read) {
    const [speed, length] = [readingSpeed(words, c), c.end - c.start];
    characters += speed * length;
    seconds += length;
    if (speed > FAST) fast++;
  }
  return {
    count: read.length,
    words: read.length ? words.length / read.length : 0,
    speed: seconds ? characters / seconds : 0,
    fast,
  };
}
