import { shownOf } from "../pipeline/repeats.ts";
import { lengthOf } from "../pipeline/text.ts";
import type { Word } from "../pipeline/types.ts";
import { type Corpus, isSame, lettersOf, pairOf, WEIGHT } from "./corpus.ts";
import { findVerses, findVersesIn, type Verse } from "./find.ts";

// A recording that is a recitation from start to end. Here verses aren't looked for between other words: what was heard
// is followed through the text of the surahs, word by word, also where the reciter says something again, goes on
// somewhere else, or was not understood.

/** The words of the surahs that may be recited, one after the other, each surah with the basmalah in front of it. */
interface Track {
  text: string[];
  surah: number[];
  /** 0 for the basmalah in front of a surah. */
  ayah: number[];
  /** Which of the different words in it each one is: how they are heard, some in two ways, and how much that says (bits). */
  word: number[];
  different: { ways: Sound[]; bits: number }[];
  /** How alike the different words are to what was heard so far, and what that says. */
  compared: Map<string, { alike: Float32Array; speaks: Float32Array }>;
  /** Whether a verse starts or ends with the word, and where its surah starts and ends in the track. */
  opens: boolean[];
  closes: boolean[];
  from: number[];
  to: number[];
  verses: number;
}

/** What is said around a recitation, and in prayers. These are no verses, but some sound like a part of one. */
const PHRASES = `
أَعُوذُ بِاللَّهِ مِنَ الشَّيْطَانِ الرَّجِيمِ
صَدَقَ اللَّهُ الْعَظِيمُ
آمِينَ
اللَّهُ أَكْبَرُ
سَمِعَ اللَّهُ لِمَنْ حَمِدَهُ
رَبَّنَا وَلَكَ الْحَمْدُ
السَّلَامُ عَلَيْكُمْ وَرَحْمَةُ اللَّهِ
`
  .trim()
  .split("\n")
  .map((phrase) => phrase.split(" "));
/** They stand in the track in place of a surah. */
const NO_SURAH = 0;
/** Written like letters that are said one by one, but heard as names. */
const NAMES: Record<string, string> = { طه: "طاها", يس: "ياسين" };
const bare = (text: string) => text.replace(/\p{M}/gu, "");

/** The basmalah, as it is written at the start of the first surah. */
const BASMALAH = 4;

function trackOf(corpus: Corpus, surahs: number[]): Track {
  const track: Track = { text: [], surah: [], ayah: [], word: [], different: [], compared: new Map(), opens: [], closes: [], from: [], to: [], verses: 0 };
  const known = new Map<string, number>();
  const add = (words: { text: string; ayah: number; ways: number[][]; bits: number }[], surah: number) => {
    const from = track.text.length;
    words.forEach(({ text, ayah, ways, bits }, i) => {
      track.text.push(text);
      track.surah.push(surah);
      track.ayah.push(ayah);
      const id = `${text} ${bits}`;
      if (!known.has(id)) known.set(id, track.different.push({ ways: ways.map(soundOf), bits }) - 1);
      track.word.push(known.get(id) as number);
      track.opens.push(ayah !== words[i - 1]?.ayah);
      track.closes.push(ayah !== words[i + 1]?.ayah);
      track.from.push(from);
      track.to.push(from + words.length);
      if (ayah !== words[i - 1]?.ayah) track.verses++;
    });
  };
  const wordAt = (i: number, ayah: number) => {
    const text = corpus.words[i];
    const spoken = [...corpus.letters.subarray(corpus.starts[i], corpus.starts[i + 1])];
    const written = lettersOf(NAMES[bare(text)] ?? text);
    return { text, ayah, ways: spoken.join() === written.join() ? [spoken] : [spoken, written], bits: corpus.rarity[i] };
  };
  for (const phrase of PHRASES) add(phrase.map((text) => ({ text, ayah: 0, ways: [lettersOf(text)], bits: 10 })), NO_SURAH);
  for (const surah of surahs) {
    const first = corpus.surah.indexOf(surah);
    let end = first;
    while (corpus.surah[end] === surah) end++;
    const words = Array.from({ length: end - first }, (_, k) => wordAt(first + k, corpus.ayah[first + k]));
    const basmalah = surah === 1 || surah === 9 ? [] : Array.from({ length: BASMALAH }, (_, k) => wordAt(k, 0));
    add([...basmalah, ...words], surah);
  }
  return track;
}

/** One or more words of the transcript that stand for one of the Qur'an: "alif lam mim" are three. */
interface Unit {
  from: number;
  to: number;
  letters: number[];
}

/** The letters that open some surahs, as they are said. They are heard as something else than they are written. */
function openingsOf(corpus: Corpus): Sound[] {
  const openings = new Map<string, Sound>();
  corpus.words.forEach((word, i) => {
    const spoken = [...corpus.letters.subarray(corpus.starts[i], corpus.starts[i + 1])];
    if (corpus.ayah[i] <= 2 && spoken.length > lettersOf(word).length) openings.set(spoken.join(), soundOf(spoken));
  });
  return [...openings.values()];
}

/** The words of a transcript, with such letters put together. */
function unitsOf(openings: Sound[], words: Word[], from: number): Unit[] {
  const letters = words.map((w) => lettersOf(w.text));
  const units: Unit[] = [];
  for (let i = from; i < words.length; ) {
    let count = 1;
    if (letters[i].length <= 5) {
      for (let k = 2; k <= 6 && i + k <= words.length; k++) {
        const joined = letters.slice(i, i + k).flat();
        if (openings.some((spoken) => likeness(soundOf(joined), spoken) > 0.88)) count = k;
      }
    }
    units.push({ from: i, to: i + count, letters: letters.slice(i, i + count).flat() });
    i += count;
  }
  return units;
}

/** The letters of a word, what they count for together, and which kinds of letters are among them, as bits. */
interface Sound {
  letters: number[];
  weight: number;
  kinds: number;
}

/** For each letter, the first of those that sound like it: there are fewer than 31 of them. */
const kindOf = Array.from(WEIGHT, (_, letter) => {
  let kind = 1;
  while (kind < letter && pairOf(letter, kind) <= 0) kind++;
  return kind;
});
const soundOf = (letters: number[]): Sound => ({
  letters,
  weight: letters.reduce((sum, letter) => sum + WEIGHT[letter], 0),
  kinds: letters.reduce((bits, letter) => bits | (1 << kindOf[letter]), 0),
});

let cells = new Float32Array(64);

/** How alike two words sound, from 0 to 1; less than CHANCE may be given as 0. */
function likeness(a: Sound, b: Sound): number {
  const total = a.weight + b.weight;
  let most = 0;
  for (const letter of a.letters) if (b.kinds & (1 << kindOf[letter])) most += WEIGHT[letter];
  if (4 * Math.min(most, b.weight) < 2 * CHANCE * total) return 0;
  const [rows, columns] = [a.letters.length, b.letters.length];
  if (cells.length <= columns) cells = new Float32Array(2 * columns);
  cells.fill(0, 0, columns + 1);
  for (let i = 0; i < rows; i++) {
    const letter = a.letters[i];
    let [corner, before] = [0, 0];
    for (let j = 1; j <= columns; j++) {
      const [above, other] = [cells[j], b.letters[j - 1]];
      const same = isSame(letter, other) ? WEIGHT[other] : kindOf[letter] === kindOf[other] ? WEIGHT[other] / 2 : 0;
      cells[j] = before = Math.max(above, before, corner + same);
      corner = above;
    }
  }
  return (2 * cells[columns]) / total;
}

// What speaks for a way through the text, and what it costs (bits). A word says as much as it is rare; where the
// recitation goes on is as unlikely as there are places for that.

/** A word this alike says nothing, and one that is more alike by this much says all it can. */
const [CHANCE, CLEAR] = [0.5, 0.4];
/** How well the letters that open a surah have to be heard. */
const CLEAR_LETTERS = 0.85;
/** A word of the verse was heard as another one, was not heard, or something was heard that isn't there. */
const WRONG = 5;
const SKIPPED = 5;
const EXTRA = 5;
/** Something else is said after a verse, or in the middle of it. */
const LEAVE = 3;
const BREAK_OFF = 8;
/** Going on somewhere else, at the start of a verse or within it, on top of what the number of places costs. */
const JUMP = 7;
const INTO = 4;
/** Going back to say a verse again, and a part of the one that is recited. */
const AGAIN = 5;
const AGAIN_WITHIN = 7;
/** To the start of the next surah after the end of one, or of any after a phrase; and to the start of another one. */
const NEXT = 1;
const ANOTHER = 5;

const says = (alike: number, bits: number) =>
  alike > CHANCE ? bits * Math.min(1, (alike - CHANCE) / CLEAR) : (-WRONG * (CHANCE - alike)) / CHANCE;

/**
 * Which way a place in the text was reached: from the word before it; the same, but it was not heard; something else was
 * heard after it; from elsewhere in its surah, from another one, and from words that are no part of any; from further on in
 * its verse.
 */
const [NEXT_WORD, UNHEARD, OTHER, WITHIN, ACROSS, ENTER, BACK] = [0, 1, 2, 3, 4, 5, 6];

/** What a unit is: the word of the track at `at`, or none; `unit` is -1 for a word that was not heard. */
interface Step {
  unit: number;
  at: number;
  alike: number;
}

/** The likeliest way through the track for what was heard; `start`: the last word that was recited before. */
function follow(track: Track, units: Unit[], start: number): Step[] {
  const [rows, columns] = [units.length, track.text.length];
  const ways = new Uint8Array(rows * columns);
  /** For each row: where the best way of each surah and of all of them ended before it, and the best one to leave from. */
  const best: Int32Array[] = [];
  /** The same for each verse. Several can begin alike, and only when it goes on is it clear in which one a reciter went back. */
  const bestIn: Int32Array[] = [];
  const exits = new Int32Array(rows).fill(-1);
  /** Whether what was heard is outside of the text since the word before (or came from `exits`). */
  const stays = new Uint8Array(rows);

  // The same as in the track, but quicker to look up: a long surah has millions of pairs of words.
  const [word, ayah, to] = [track.word, track.ayah, track.to].map((list) => Int32Array.from(list));
  const surahStarts = [...new Set(track.from)];
  const blocks = surahStarts.length;
  const blockOf = new Int32Array(columns);
  surahStarts.forEach((start, b) => blockOf.fill(b, start, to[start]));
  const verseOf = new Int32Array(columns);
  for (let q = 1; q < columns; q++) verseOf[q] = verseOf[q - 1] + Number(track.opens[q]);
  const [PHRASE_START, SURAH_START, VERSE_START, WITHIN_PHRASE, WITHIN_VERSE] = [0, 1, 2, 3, 4];
  // A surah starts with the basmalah or without it.
  const kind = Uint8Array.from(track.surah, (surah, q) => {
    if (surah === NO_SURAH) return track.opens[q] ? PHRASE_START : WITHIN_PHRASE;
    return track.opens[q] ? (ayah[q] <= 1 ? SURAH_START : VERSE_START) : WITHIN_VERSE;
  });

  const log = Math.log2;
  const anyVerse = JUMP + log(1 + track.verses);
  const anyWord = JUMP + INTO + log(1 + columns);
  /** What it costs to go on at a verse so many verses further, and at a word of another verse in the same surah. */
  const toVerse = Float64Array.from({ length: 300 }, (_, apart) => 2 * log(1 + apart));
  const toWord = surahStarts.map((start) => JUMP + INTO + log(to[start] - start));
  /** What it costs to go on somewhere from words that are no part of the text, by the kind of place. */
  const entering = [ANOTHER, ANOTHER, anyVerse, anyWord, anyWord];
  /** The same from the end of `p`, in another surah; the surah after its own is `next`. */
  const across = (p: number) => {
    // A phrase is said from its start to its end.
    const leaving = track.closes[p] ? LEAVE : BREAK_OFF;
    const costs = [leaving, track.surah[p] === NO_SURAH ? NEXT : p + 1 < to[p] ? JUMP + ANOTHER : ANOTHER, anyVerse, leaving + BREAK_OFF, anyWord];
    if (track.surah[p] === NO_SURAH && !track.closes[p]) costs.fill(anyWord, 1);
    return costs;
  };

  let [last, now] = [new Float64Array(columns).fill(-Infinity), new Float64Array(columns)];
  let outside = 0;
  if (start >= 0) [last[start], outside] = [0, -LEAVE];

  const compare = (letters: number[]) => {
    const id = letters.join();
    let result = track.compared.get(id);
    if (!result) {
      const [sound, count] = [soundOf(letters), track.different.length];
      result = { alike: new Float32Array(count), speaks: new Float32Array(count) };
      for (let k = 0; k < count; k++) {
        const { ways, bits } = track.different[k];
        let value = 0;
        for (const way of ways) value = Math.max(value, likeness(sound, way));
        // The letters that open a surah are a part of many words.
        if (ways.length > 1 && value < CLEAR_LETTERS) value = 0;
        result.alike[k] = value;
        result.speaks[k] = says(value, bits);
      }
      track.compared.set(id, result);
    }
    return result;
  };
  const heard = units.map(({ letters }) => compare(letters));

  for (let i = 0; i < rows; i++) {
    const { speaks } = heard[i];
    const tops = new Int32Array(blocks + 1).fill(-1);
    const ends = new Int32Array(track.verses).fill(-1);
    let [exit, exitScore] = [-1, -Infinity];
    for (let q = 0; q < columns; q++) {
      const score = last[q];
      if (score === -Infinity) continue;
      const [b, v] = [blockOf[q], verseOf[q]];
      if (tops[b] < 0 || score > last[tops[b]]) tops[b] = q;
      if (ends[v] < 0 || score > last[ends[v]]) ends[v] = q;
      const left = score - (track.closes[q] ? LEAVE : BREAK_OFF);
      if (left > exitScore) [exit, exitScore] = [q, left];
    }
    for (let b = 0; b < blocks; b++) if (tops[b] >= 0 && (tops[blocks] < 0 || last[tops[b]] > last[tops[blocks]])) tops[blocks] = tops[b];
    best.push(tops);
    bestIn.push(ends);

    const top = tops[blocks];
    const topScore = top < 0 ? -Infinity : last[top];
    const crossing = top < 0 ? entering : across(top);
    const follows = top >= 0 && track.surah[top] !== NO_SURAH && top + 1 === to[top] ? track.surah[top] + 1 : -1;
    for (let b = 0; b < blocks; b++) {
      const own = tops[b];
      const ownScore = own < 0 ? -Infinity : last[own];
      const [ownAyah, elsewhere] = [own < 0 ? 0 : ayah[own], toWord[b]];
      const otherScore = top >= 0 && blockOf[top] === b ? -Infinity : topScore;
      const isNext = track.surah[surahStarts[b]] === follows;
      let [previous, before] = [-Infinity, -Infinity];
      /** Where the best way of this verse ended. */
      let end = -1;
      for (let q = surahStarts[b]; q < to[surahStarts[b]]; q++) {
        const place = kind[q];
        const opens = place <= VERSE_START;
        let score = previous;
        let way = NEXT_WORD;
        if (opens) end = ends[verseOf[q]];
        const back = end < q ? -Infinity : last[end] - (opens ? AGAIN : AGAIN_WITHIN);
        if (back > score) [score, way] = [back, BACK];
        const jump = ownScore - (opens ? (q <= own ? AGAIN : JUMP) + toVerse[Math.abs(ownAyah - ayah[q])] : elsewhere);
        if (jump > score) [score, way] = [jump, WITHIN];
        const cross = otherScore - (isNext && place === SURAH_START ? NEXT : crossing[place]);
        if (cross > score) [score, way] = [cross, ACROSS];
        const enter = outside - entering[place];
        if (enter > score) [score, way] = [enter, ENTER];
        score += speaks[word[q]];
        previous = last[q];
        if (previous - EXTRA > score) [score, way] = [previous - EXTRA, OTHER];
        if (before - SKIPPED > score) [score, way] = [before - SKIPPED, UNHEARD];
        now[q] = before = score;
        ways[i * columns + q] = way;
      }
    }
    exits[i] = exit;
    stays[i] = Number(outside >= exitScore);
    outside = Math.max(outside, exitScore);
    [last, now] = [now, last];
  }

  // Back from the best end.
  const steps: Step[] = [];
  let at = -1;
  let most = outside;
  for (let q = 0; q < columns; q++) if (last[q] > most) [at, most] = [q, last[q]];
  for (let i = rows - 1; i >= 0; ) {
    if (at < 0) {
      steps.push({ unit: i, at: -1, alike: 0 });
      if (!stays[i]) at = exits[i];
      i--;
      continue;
    }
    const way = ways[i * columns + at];
    if (way === UNHEARD) {
      steps.push({ unit: -1, at, alike: 0 });
      at--;
      continue;
    }
    if (way === OTHER) {
      steps.push({ unit: i, at: -2, alike: 0 });
      i--;
      continue;
    }
    steps.push({ unit: i, at, alike: heard[i].alike[word[at]] });
    if (way === NEXT_WORD) at--;
    else if (way === BACK) at = bestIn[i][verseOf[at]];
    else if (way === WITHIN) at = best[i][blockOf[at]];
    else if (way === ACROSS) at = best[i][blocks];
    else at = -1;
    i--;
  }
  return steps.reverse();
}

/** So many words in a row that belong to no verse are something else, and not just a part of one that wasn't understood. */
const WORDS = 4;
/** What a part of the way has to say, unless it goes on with the verse before or after it (bits). */
const ENOUGH = 14;
/** The first and the last word of a part are heard at least this well. */
const CERTAIN = 0.65;

/** Leaves out the parts of a way that are there by chance. */
function withoutChance(track: Track, steps: Step[]): Step[] {
  const result: Step[] = [];
  const outside = (part: Step[]) => part.filter(({ unit }) => unit >= 0).map(({ unit }) => ({ unit, at: -1, alike: 0 }));
  const verseOf = (step?: Step) => (step && step.at >= 0 ? `${track.from[step.at]} ${track.ayah[step.at]}` : "");
  /** The parts in which one word comes after the other, and what is between them. */
  const parts: Step[][] = [];
  for (const step of steps) {
    const part = parts.at(-1);
    const last = part?.findLast((s) => s.at >= 0);
    const goesOn = step.at === -2 || (step.at >= 0 ? last && last.at + 1 === step.at && track.from[last.at] === track.from[step.at] : part && !last);
    if (part && goesOn) part.push(step);
    else parts.push([step]);
  }
  const known = parts.map((part) => part.filter((s) => s.at >= 0));
  parts.forEach((part, i) => {
    const words = known[i];
    if (words.length === 0) return result.push(...outside(part));
    const first = part.findIndex((s) => s.at >= 0 && s.alike >= CERTAIN);
    const last = part.findLastIndex((s) => s.at >= 0 && s.alike >= CERTAIN);
    const kept = part.slice(first, last + 1).filter((s) => s.at >= 0);
    let isMeant = first >= 0;
    if (track.surah[words[0].at] === NO_SURAH) {
      const phrase = track.to[words[0].at] - track.from[words[0].at];
      isMeant &&= kept.length >= Math.max(1, phrase - 1) && kept.reduce((sum, s) => sum + s.alike, 0) > 0.75 * phrase;
    } else if (kept.reduce((sum, s) => sum + says(s.alike, track.different[track.word[s.at]].bits), 0) < ENOUGH) {
      const besideIt = [known[i - 1]?.at(-1), known[i + 1]?.[0]].map(verseOf);
      isMeant &&= besideIt.includes(verseOf(kept[0])) || besideIt.includes(verseOf(kept[kept.length - 1]));
    }
    if (!isMeant) return result.push(...outside(part));
    result.push(...outside(part.slice(0, first)), ...part.slice(first, last + 1), ...outside(part.slice(last + 1)));
  });

  // A few words between two of the same verse are no words, but something in it that was not understood.
  for (let i = 0; i < result.length; i++) {
    if (result[i].at !== -1) continue;
    let end = i;
    while (result[end]?.at === -1) end++;
    if (end - i < WORDS && i > 0 && end < result.length && verseOf(result[i - 1]) === verseOf(result[end])) {
      for (let k = i; k < end; k++) result[k] = { ...result[k], at: -2 };
    }
    i = end;
  }
  return result;
}

/** A word of the finished text: one of the track (`at`), or what was heard. */
interface Piece {
  at: number;
  start: number;
  end: number;
  /** How well it was heard; 0: it wasn't. */
  alike: number;
  /** What was heard, where that is no part of the text. */
  words?: Word[];
  /** Its times are only a guess. */
  guessed?: boolean;
}

/** Words that nobody heard were recited if there is this much of the time they need, and not much more (as parts of it). */
const ROOM = 0.45;
const TOO_LONG = 4;
/** Fewer words than this are never left out in the middle of a verse: they were just not understood. */
const FEW = 3;
/** Words of the reciter that weren't understood come right before those that were (s). */
const BESIDE = 4;
/** This much of a verse has to be heard, unless there is something else that may be the rest. */
const MOSTLY = 0.5;

function piecesOf(track: Track, words: Word[], units: Unit[], steps: Step[]): Piece[] {
  const pieces: Piece[] = [];
  for (const { unit, at, alike } of steps) {
    if (at === -2) {
      // A word that isn't there, in the middle of a verse: a sound that was taken for one.
      continue;
    }
    const heard = unit < 0 ? [] : words.slice(units[unit].from, units[unit].to);
    if (unit < 0) pieces.push({ at, start: NaN, end: NaN, alike: 0 });
    else pieces.push({ at, start: heard[0].start, end: heard[heard.length - 1].end, alike, ...(at < 0 && { words: heard }) });
  }

  // How long a letter takes this reciter, with the notes that are held (s).
  const paces: number[] = [];
  pieces.forEach((p, i) => {
    const next = pieces[i + 1];
    if (p.at >= 0 && next?.at === p.at + 1 && p.alike > 0 && next.alike > 0) paces.push((next.start - p.start) / lengthOf(track.text[p.at]));
  });
  const pace = paces.sort((a, b) => a - b)[paces.length >> 1] ?? 0.12;
  const needed = (from: number, to: number) => {
    let sum = 0;
    for (let q = from; q < to; q++) sum += lengthOf(track.text[q]) * pace;
    return sum;
  };

  const result: Piece[] = [];
  /** The last word that was heard, and what was heard since that is no part of the text. */
  let known: Piece | undefined;
  let since: Piece[] = [];
  const lay = (from: number, to: number, start: number, end: number) => {
    const total = needed(from, to);
    let time = start;
    for (let q = from; q < to; q++) {
      const length = ((end - start) * needed(q, q + 1)) / total;
      result.push({ at: q, start: time, end: time + length, alike: 0, guessed: true });
      time += length;
    }
  };
  /** Puts words that nobody heard between two others; they take some of the time of the one before them if they have to. */
  const squeeze = (from: number, to: number, end: number) => {
    const before = result.at(-1);
    let start = before?.end ?? 0;
    if (before && end - start < ROOM * needed(from, to)) {
      const share = needed(before.at, before.at + 1) / (needed(before.at, before.at + 1) + needed(from, to));
      before.end = start = before.start + (end - before.start) * share;
    }
    lay(from, to, start, Math.max(start, Math.min(end, start + 1.5 * needed(from, to))));
  };

  for (const piece of pieces) {
    if (piece.at < 0) {
      since.push(piece);
      continue;
    }
    if (piece.alike === 0) continue;
    const { at } = piece;
    const time = piece.start - (known?.end ?? 0);
    const goesOn = known && track.from[known.at] === track.from[at] && at > known.at + 1;
    if (known && goesOn) {
      const [from, need] = [known.at + 1, needed(known.at + 1, at)];
      const few = at - from < FEW && track.ayah[known.at] === track.ayah[at];
      if (few || (time > ROOM * need && time < TOO_LONG * need + BESIDE)) {
        squeeze(from, at, piece.start);
        since = [];
      } else startOf(at, piece.start);
    } else if (known?.at !== at - 1) startOf(at, piece.start);
    result.push(...since, { ...piece });
    since = [];
    known = piece;
  }
  endOf();
  result.push(...since);
  return result;

  /** Adds the words before the first one that was heard, if they belong to the verse and there is time for them. */
  function startOf(at: number, start: number) {
    endOf();
    let from = at;
    while (!track.opens[from]) from--;
    // A surah that starts with a word or two, which are easily missed.
    if (from === at && track.ayah[at] === 2 && at - track.from[at] <= BASMALAH + 2) while (from > track.from[at] && track.ayah[from - 1] === 1) from--;
    if (from === at) return;
    let end = at;
    while (!track.closes[end]) end++;
    const inside = !track.opens[at];
    /** The time before it was a breath, if the reciter goes back within the verse. Only its first word is easily missed. */
    const isBack = known && known.at >= at && known.at <= end && at > from + 1;
    const need = needed(from, at);
    const room = start - (result.at(-1)?.end ?? 0);
    const unknown = since.filter((p) => start - p.end < need + BESIDE);
    if (room < ROOM * need || (unknown.length === 0 && (!inside || isBack || at - from > (end + 1 - from) * (1 - MOSTLY)))) return;
    const begin = unknown.length ? Math.min(unknown[0].start, start - ROOM * need) : start - Math.min(room, need);
    since = since.filter((p) => !unknown.includes(p));
    result.push(...since);
    since = [];
    lay(from, at, Math.max(begin, result.at(-1)?.end ?? 0), start);
  }

  /** Adds the last words of a verse, if they were not understood. */
  function endOf() {
    if (!known || track.closes[known.at]) return;
    const from = known.at + 1;
    let to = from;
    while (!track.closes[to - 1]) to++;
    const need = needed(from, to);
    const start = known.end;
    const unknown = since.filter((p) => p.start - start < need + BESIDE);
    if (unknown.length === 0) return;
    const end = unknown[unknown.length - 1].end;
    if (end - start < ROOM * need) return;
    since = since.filter((p) => !unknown.includes(p));
    lay(from, to, start, end);
  }
}

/** Words that weren't heard as they are written get this, which marks them as unsure. */
const UNSURE = -1;
/** So much of a verse may be heard wrongly before anybody has to look at it. */
const TOLERATED = 0.3;

/** One time that a verse is recited: pieces, some of which say again what was said before. */
function textOf(track: Track, pieces: Piece[]): Word[] {
  const again = new Set<Piece>();
  /** What can't be shown, as the words after it were said before. */
  const lost = new Set<Piece>();
  /** Where the words are in a verse of which something is said again. */
  const places = new Map<Piece, number>();
  /** The pieces of each time that a verse is recited. */
  const times: Piece[][] = [];
  let open: { pieces: Piece[]; verse: string; /** Its last word was said. */ isOver: boolean } | undefined;
  const verseOf = (p: Piece) => `${track.from[p.at]} ${track.ayah[p.at]}`;
  for (const piece of pieces) {
    if (piece.at < 0) {
      open = undefined;
      continue;
    }
    const verse = verseOf(piece);
    const first = open?.pieces[0].at ?? 0;
    // After its end, it starts anew with its first word. So it does where somebody who started in the middle goes back further.
    if (!open || open.verse !== verse || piece.at < first || (open.isOver && piece.at === first)) times.push((open = { verse, pieces: [], isOver: false }).pieces);
    open.pieces.push(piece);
    open.isOver ||= track.closes[piece.at] && !track.opens[piece.at];
  }
  for (const time of times) {
    const shown = shownOf(time);
    if (shown.length < time.length) {
      let first = time[0].at;
      while (!track.opens[first]) first--;
      for (const piece of time) {
        places.set(piece, piece.at - first);
        if (!shown.includes(piece)) (shown.some(({ at }) => at === piece.at) ? again : lost).add(piece);
      }
    }

    const lengths = (list: Piece[]) => list.reduce((sum, p) => sum + lengthOf(track.text[p.at]), 0);
    const unsure = shown.filter((p) => p.alike < CHANCE + CLEAR / 2);
    if (lengths(unsure) <= TOLERATED * lengths(shown)) for (const p of unsure) p.alike = 1;
  }

  const opening = new Set(times.map((time) => time[0]));
  let outside = true;
  return pieces.flatMap((piece): Word[] => {
    const { at, start, end, alike } = piece;
    if (piece.words) {
      const heard = outside ? piece.words : piece.words.map((w, i) => (i === 0 && !w.para ? { ...w, para: true } : w));
      outside = true;
      return heard;
    }
    outside = false;
    const verse = track.surah[at] !== NO_SURAH;
    if (verse && lost.has(piece)) return [];
    return [
      {
        text: track.text[at],
        start,
        end,
        lang: "ar",
        conf: alike < CHANCE + CLEAR / 2 ? UNSURE : 0,
        ...(opening.has(piece) && { para: true }),
        ...(verse && { quran: `${track.surah[at]}:${track.ayah[at]}` }),
        ...(verse && places.has(piece) && { at: places.get(piece) }),
        ...(verse && again.has(piece) && { again: true }),
        ...(verse && piece.guessed && { guessed: true }),
      },
    ];
  });
}

/** The surahs that somebody recites in words[from..to). */
function surahsIn(found: Verse[], from: number, to: number): number[] {
  const here = found.filter((v) => v.to > from && v.from < to);
  const surahs = new Set<number>();
  for (const { places } of here) if (places.length === 1) surahs.add(places[0].surah);
  for (const { places } of here) if (!places.some((p) => surahs.has(p.surah))) surahs.add(places[0].surah);
  return [...surahs].sort((a, b) => a - b);
}

/** A long transcript is followed so many words at a time; the next part starts at a verse this far before the end of one. */
const PART = 2400;
const SEAM = 200;

/** What stands in more places than this doesn't tell which surah it is. */
const MANY = 5;

/** Where so many units in a row are no part of the text. */
function restOf(steps: Step[]): [from: number, to: number][] {
  const rest: [number, number][] = [];
  for (const { unit, at } of steps) {
    if (unit < 0 || at >= 0) continue;
    const last = rest.at(-1);
    if (last?.[1] === unit) last[1]++;
    else rest.push([unit, unit + 1]);
  }
  return rest.filter(([from, to]) => to - from >= WORDS);
}

export interface ReciteOptions {
  /** The only surah that is recited, if somebody said so. */
  surah?: number;
  /** The words before this one are in place already. */
  from?: number;
}

/**
 * The words that take the place of words[from..]: the verses as they are written, with the times at which they were
 * recited. What is said again within a verse is marked with `again`. What is no part of any stays as it was heard.
 */
export function followRecitation(corpus: Corpus, words: Word[], { surah, from = 0 }: ReciteOptions = {}): Word[] {
  const result: Word[] = [];
  const unplaced = words.map((w, i) => (i < from ? w : { ...w, quran: undefined }));
  const found = surah ? [] : findVerses(corpus, unplaced);
  const before = words.slice(0, from).findLast((w) => w.quran);
  let position = before?.quran ? { ref: before.quran, text: before.text } : undefined;
  const units = unitsOf(openingsOf(corpus), words, from);

  /** The parts of a long surah have the same track. */
  let latest: { surahs: string; track: Track } | undefined;
  const trackFor = (surahs: number[]) => {
    if (latest?.surahs !== surahs.join()) latest = { surahs: surahs.join(), track: trackOf(corpus, surahs) };
    return latest.track;
  };
  for (let first = 0; first < units.length; ) {
    const part = units.slice(first, first + PART);
    const isLast = first + PART >= units.length;
    const end = part[part.length - 1].to;
    const surahs = surah ? [surah] : surahsIn(found, part[0].from, end);
    const own = Number(position?.ref.split(":")[0]);
    if (own && !surahs.includes(own)) surahs.push(own);
    let track = trackFor(surahs);
    const start = () => track.text.findLastIndex((text, q) => text === position?.text && `${track.surah[q]}:${track.ayah[q]}` === position?.ref);
    let steps = withoutChance(track, follow(track, part, start()));
    if (!surah) {
      // Some surahs are only found where it is known that a verse is recited.
      const others = restOf(steps)
        .flatMap(([from, to]) => findVersesIn(corpus, unplaced, part[from].from, part[to - 1].to))
        .filter((v) => v.places.length < MANY && v.places.every((p) => !surahs.includes(p.surah)) && v.places[0].words.length >= WORDS);
      if (others.length > 0) {
        surahs.push(...surahsIn(others, 0, Infinity));
        track = trackFor(surahs);
        steps = withoutChance(track, follow(track, part, start()));
      }
    }
    if (!isLast) {
      // What comes next may still change the way through the last words.
      const seam = (min: number) => steps.findLastIndex((s) => s.unit >= min && s.unit < PART - SEAM && s.at >= 0 && track.closes[s.at]);
      const cut = [PART / 2, 1].map(seam).find((i) => i >= 0);
      if (cut !== undefined) steps = steps.slice(0, cut + 1);
    }
    const pieces = piecesOf(track, words, part, steps);
    const text = textOf(track, pieces);
    // The verse that the last words are from goes on.
    if (first === 0 && text[0]?.quran === before?.quran && pieces[0]?.at > start()) delete text[0].para;
    result.push(...text);
    const reached = pieces.findLast((p) => p.at >= 0);
    if (reached) position = { ref: `${track.surah[reached.at]}:${track.ayah[reached.at]}`, text: track.text[reached.at] };
    first += isLast ? part.length : 1 + (steps.findLast((s) => s.unit >= 0)?.unit ?? part.length - 1);
  }
  return result;
}
