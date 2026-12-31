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
  /** A silence this long always starts a new subtitle (s). */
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

/** How good a place it is to break after words[i], from about −1 (a natural pause) to 0.5 (right after "in the"). */
function breakCost(words: Word[], i: number): number {
  const [w, next] = [words[i], words[i + 1]];
  if (!next) return 0;
  let cost = -Math.min(0.5, Math.max(0, next.start - w.end) * 0.9);
  if (endsSentence(w.text)) cost -= 0.8;
  else if (endsClause(w.text)) cost -= 0.5;
  else if (LEANS_ON_NEXT.has(plain(w.text))) cost += 0.4;
  if (w.lang !== next.lang) cost -= 0.35;
  // Between two verses of the Qur'an, which have no full stops.
  if (w.quran && next.quran && w.quran !== next.quran) cost -= 0.8;
  return cost;
}

const letters = (words: Word[], from: number, to: number) => {
  let n = Math.max(0, to - from - 1);
  for (let i = from; i < to; i++) n += lengthOf(words[i].text);
  return n;
};

/** Cuts a transcript into subtitles. */
export function buildCues(words: Word[], options: CueOptions): Cue[] {
  const cues: Cue[] = [];
  const phrases = options.arabic ? phraseEdges(words) : new Set<number>();
  for (let from = 0; from < words.length; ) {
    let to = from + 1;
    while (to < words.length && !mustBreak(words, to, phrases, options)) to++;
    cues.push(...divide(words, from, to, options));
    from = to;
  }
  return time(cues, options);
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
function mustBreak(words: Word[], i: number, phrases: Set<number>, o: CueOptions): boolean {
  const [last, w] = [words[i - 1], words[i]];
  if (w.cue) return w.cue === "new";
  if (isReference(w)) return false;
  return (
    w.para === true ||
    (o.sentences && endsSentence(last.text)) ||
    phrases.has(i) ||
    w.start - last.end >= o.pause
  );
}

/** Divides words[from..to) into subtitles within the limits, at the best places overall. */
function divide(words: Word[], from: number, to: number, o: CueOptions): Cue[] {
  const n = to - from;
  const limit = o.limit === "words" ? o.maxWords : o.maxCharacters;
  const best = new Float64Array(n + 1).fill(Infinity);
  const start = new Int32Array(n + 1);
  best[0] = 0;
  for (let j = 1; j <= n; j++) {
    let characters = -1;
    let held = false;
    for (let i = j - 1; i >= 0; i--) {
      characters += lengthOf(words[from + i].text) + 1;
      const size = o.limit === "words" ? j - i : characters;
      const duration = words[from + j - 1].end - words[from + i].start;
      // Words kept together by hand may go over the limits, and so may a verse with its reference.
      if (j - i > 1 && !held && (size > limit || duration > MAX_DURATION)) break;
      held = words[from + i].cue === "same" || isReference(words[from + i]);
      if (held && i > 0) continue;
      let cost = 1 + 0.7 * (1 - Math.min(1, size / limit)) ** 2;
      if (duration < Math.min(0.6, o.minDuration)) cost += 0.3;
      if (j < n) cost += breakCost(words, from + j - 1);
      if (best[i] + cost < best[j]) {
        best[j] = best[i] + cost;
        start[j] = i;
      }
    }
  }
  const cues: Cue[] = [];
  for (let j = n; j > 0; j = start[j]) {
    const [a, b] = [from + start[j], from + j];
    cues.unshift({ from: a, to: b, line2: o.lines === 2 ? secondLine(words, a, b) : undefined, start: words[a].start, end: words[b - 1].end });
  }
  return cues;
}

/** Where the second line of a long subtitle starts: near the middle, at a good place. */
function secondLine(words: Word[], from: number, to: number): number | undefined {
  const total = letters(words, from, to);
  if (total <= 24 || to - from < 3) return undefined;
  let [at, least] = [from + 1, Infinity];
  for (let i = from + 1; i < to; i++) {
    const [first, second] = [letters(words, from, i), letters(words, i, to)];
    // A slightly longer second line looks better than a longer first one.
    const cost = Math.abs(first - second) / total + (first > second ? 0.05 : 0) + 0.3 * breakCost(words, i - 1);
    if (cost < least) [at, least] = [i, cost];
  }
  return at;
}

/** Lets subtitles stay on screen a little longer than their words where there is room. */
function time(cues: Cue[], o: CueOptions): Cue[] {
  return cues.map((cue, i) => {
    const latest = i + 1 < cues.length ? Math.max(cue.start + GAP, cues[i + 1].start - GAP) : Infinity;
    const wanted = Math.max(cue.end + LINGER, cue.start + o.minDuration);
    // Without this, short pauses would make the subtitles flicker.
    const end = latest - wanted < LINGER ? latest : wanted;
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
