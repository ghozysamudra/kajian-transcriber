import { isArabic, usualLength } from "../pipeline/text.ts";
import type { Word } from "../pipeline/types.ts";
import { alignThrough } from "./align.ts";
import { type Corpus, GRAM, gramAt, isSame, lettersOf, WEIGHT } from "./corpus.ts";
import { phrases } from "./phrases.ts";
import type { Reference } from "./surahs.ts";

/** A word of the Qur'an with the time it was said. */
export interface TimedWord {
  text: string;
  ayah: number;
  start: number;
  end: number;
}

/** One place in the Qur'an that says what was heard. */
export interface Place extends Reference {
  /** Words of the Qur'an, counted from its first. */
  first: number;
  words: TimedWord[];
}

/** words[from..to) of a transcript are a quotation from the Qur'an. */
export interface Verse {
  from: number;
  to: number;
  /** How much of it was heard as it is written, from 0 to 1. */
  same: number;
  /** Where it stands, the likeliest place first: some sentences occur many times. */
  places: Place[];
}

export interface Limits {
  /** The fewest words. */
  words: number;
  /** How much has to speak for a quotation, in bits: the rarer the words that were heard right, the more they say. */
  evidence: number;
  /** The least part of what all of its words together would say. */
  part: number;
  /** How many runs of letters have to be the same before a place is looked at. */
  hits: number;
}

/** For looking through a whole transcript: what is found has to be a quotation. */
export const STRICT: Limits = { words: 3, evidence: 36, part: 0.5, hits: 3 };
/** For words that somebody says are a quotation. */
export const LENIENT: Limits = { words: 1, evidence: 8, part: 0.25, hits: 1 };
/** For phrases that are not from the Qur'an: they only have to fit better than a verse does. */
const ANY: Limits = { words: 1, evidence: -Infinity, part: 0, hits: 2 };
/** Quotations tend to start and end where verses do. That says this much, for each of the two (bits). */
const WHOLE = 4;
/** A letter too many speaks against it (bits, for every point that it counts). */
const EXTRA = 1.2;

/** Runs of letters that occur more often than this say nothing about the place. */
const COMMON = 400;
/** How far the letters may be out of step, and how far apart, to be of one quotation. */
const STEP = 16;
const REACH = 40;
const MOST_PLACES = 60;

interface Heard {
  letters: number[];
  /** Which word of the transcript each letter is from. */
  wordOf: number[];
  /** What the letters of each word count for together. */
  weights: Map<number, number>;
  /** Words in Latin letters among them. */
  latin: number[];
}

interface Candidate {
  from: number;
  to: number;
  first: number;
  last: number;
  score: number;
  same: number;
  /** What speaks for it, and how much that could be at most (bits). */
  evidence: number;
  possible: number;
  /** Which word was heard for which: pairs of a word of the transcript and one of the Qur'an. */
  links: [number, number][];
}

/** Every quotation from the Qur'an in a transcript, in order. */
export function findVerses(corpus: Corpus, words: Word[]): Verse[] {
  const found = quotationsIn(corpus, words, STRICT);
  settle(found, inPlace(corpus, words));
  return found;
}

/** The quotations in words[from..to), of which somebody says that there are some. */
export function findVersesIn(corpus: Corpus, words: Word[], from: number, to: number): Verse[] {
  // Verses that are in place already can be looked up again, to choose another place for them.
  const part = words.slice(from, to).map((w) => (w.quran && isArabic(w.text) ? { ...w, quran: undefined } : w));
  const found = quotationsIn(corpus, part, LENIENT).map((verse) => ({ ...verse, from: from + verse.from, to: from + verse.to }));
  settle(found, inPlace(corpus, words).filter((other) => other.to <= from || other.from >= to));
  return found;
}

function quotationsIn(corpus: Corpus, words: Word[], limits: Limits): Verse[] {
  const found: Verse[] = [];
  for (const runs of arabicRuns(words)) {
    let left = runs.flatMap((heard) => candidates(corpus, heard, limits)).sort((a, b) => b.score - a.score);
    if (limits === STRICT && left.length > 0) {
      const others = runs.flatMap((heard) => candidates(phrases, heard, ANY));
      left = left.filter((c) => !others.some((other) => other.score >= c.score && shared(c, other) > (c.to - c.from) / 2));
    }
    while (left.length > 0) {
      const best = left[0];
      const alike = left.filter((c) => c !== best && overlap(c, best) > 0.8 && c.score > best.score - 1);
      left = left.filter((c) => c.to <= best.from || c.from >= best.to);
      found.push({ from: best.from, to: best.to, same: best.same, places: placesOf(corpus, words, best, alike) });
    }
  }
  return found.sort((a, b) => a.from - b.from);
}

const shared = (a: Candidate, b: Candidate) => Math.max(0, Math.min(a.to, b.to) - Math.max(a.from, b.from));
const overlap = (a: Candidate, b: Candidate) => shared(a, b) / Math.max(a.to - a.from, b.to - b.from);

/** So many words of a verse may be written in Latin letters, and be this far apart (s). */
const BRIDGE = 2;
const BREATH = 4;

/** The parts of a transcript in Arabic: as a whole, and between the Latin words in them, if there are any. */
function arabicRuns(words: Word[]): Heard[][] {
  const runs: Heard[][] = [];
  /** The run that is going on, all of it and since its last Latin word, and the word after its last Arabic one. */
  let [whole, part, end]: [Heard | undefined, Heard | undefined, number] = [undefined, undefined, 0];
  const empty = (): Heard => ({ letters: [], wordOf: [], weights: new Map(), latin: [] });
  const add = (heard: Heard, i: number) => {
    const letters = lettersOf(words[i].text);
    for (const code of letters) {
      heard.letters.push(code);
      heard.wordOf.push(i);
    }
    heard.weights.set(i, letters.reduce((sum, code) => sum + WEIGHT[code], 0));
    if (!isArabic(words[i].text)) heard.latin.push(i);
  };
  words.forEach((w, i) => {
    // Verses that are in place already are not looked for again.
    if (w.quran) whole = undefined;
    if (w.quran || !isArabic(w.text)) return;
    const bridged = i > end;
    // Between two verses, a reciter may pause for any time.
    if (!whole || i - end > BRIDGE || (bridged && w.start - words[end - 1].end >= BREATH)) {
      runs.push([(whole = part = empty())]);
    } else if (bridged) {
      const run = runs[runs.length - 1];
      if (run.length === 1) {
        // From here on, its first part and the whole of it are no longer the same.
        whole = { letters: [...run[0].letters], wordOf: [...run[0].wordOf], weights: new Map(run[0].weights), latin: [] };
        run.unshift(whole);
      }
      for (let k = end; k < i; k++) add(whole, k);
      run.push((part = empty()));
    }
    add(whole, i);
    if (part && part !== whole) add(part, i);
    end = i + 1;
  });
  return runs;
}

/** Places where what was heard and the Qur'an have the same letters, for as long as the two stay in step. */
interface Trail {
  hits: number;
  surah: number;
  /** The latest one: a letter that was heard, one of the Qur'an, and how many came right before it. */
  last: number;
  lastThere: number;
  run: number;
  /** Where to start comparing: in every stretch of it, the end of the longest unbroken row. */
  seeds: { from: number; at: number; there: number; run: number }[];
}

function trailsOf(corpus: Corpus, heard: Heard): Trail[] {
  const trails: Trail[] = [];
  const open = new Map<number, Trail>();
  for (let at = 0; at + GRAM <= heard.letters.length; at++) {
    const gram = gramAt(heard.letters, at);
    let count = 0;
    for (let there = corpus.first.get(gram) ?? -1; there >= 0 && count <= COMMON; there = corpus.next[there]) count++;
    if (count > COMMON) continue;
    for (let there = corpus.first.get(gram) ?? -1; there >= 0; there = corpus.next[there]) {
      const lane = Math.floor((there - at) / STEP);
      const surah = corpus.surah[corpus.wordOf[there]];
      const trail = [lane, lane - 1, lane + 1].map((l) => open.get(l)).find((t) => t && t.surah === surah && at - t.last <= REACH);
      if (!trail) {
        const fresh: Trail = { hits: 1, surah, last: at, lastThere: there, run: 1, seeds: [{ from: at, at, there, run: 1 }] };
        open.set(lane, fresh);
        trails.push(fresh);
        continue;
      }
      trail.hits++;
      trail.run = at === trail.last + 1 && there === trail.lastThere + 1 ? trail.run + 1 : 1;
      [trail.last, trail.lastThere] = [at, there];
      const seed = trail.seeds[trail.seeds.length - 1];
      if (at - seed.from > REACH) trail.seeds.push({ from: at, at, there, run: trail.run });
      else if (trail.run > seed.run) Object.assign(seed, { at, there, run: trail.run });
    }
  }
  return trails;
}

/** What a part of the transcript may be quoting. */
function candidates(corpus: Corpus, heard: Heard, limits: Limits): Candidate[] {
  const all: Candidate[] = [];
  const seen = new Set<string>();
  const enough = Math.min(limits.hits, heard.letters.length - GRAM + 1);
  const trails = trailsOf(corpus, heard).filter((t) => t.hits >= enough);
  trails.sort((a, b) => b.hits - a.hits);
  for (const { surah, seeds } of trails.slice(0, 40 + heard.letters.length)) {
    let done = -1;
    for (const { at, there } of seeds) {
      if (at <= done) continue;
      const { score, pairs } = alignThrough(heard.letters, corpus.letters, at, there, corpus.surahStarts[surah], corpus.surahStarts[surah + 1]);
      done = pairs.at(-1)?.[0] ?? done;
      const candidate = asWords(corpus, heard, pairs, score);
      if (!candidate) continue;
      const { from, first, last, evidence, possible } = candidate;
      const id = `${from} ${first}`;
      if (seen.has(id)) continue;
      seen.add(id);
      if (last - first + 1 >= limits.words && evidence >= limits.evidence && evidence >= limits.part * possible) all.push(candidate);
    }
  }
  return all;
}

/** How much of a word has to be heard to be at the edge of a quotation; more, if it is all there is of its verse. */
const EDGE = 0.6;
const EDGE_ALONE = 0.9;

/** How far a word speaks for the quotation, by how much of it was heard. */
const worth = (heard: number) => (heard < 0.65 ? -0.35 : Math.min(1, (heard - 0.65) / 0.3));

/** What the words of another verse at the edge of a quotation have to say to be a part of it (bits). */
const ANOTHER = 12;

/**
 * How much of what was heard goes with no word of the Qur'an: from each one of them up to the next one inwards, which is
 * the one after it at the start of a quotation (1), and the one before it at its end (-1).
 */
function sparePerWord(heard: Heard, links: Iterable<{ w: number; q: number; weight: number }>) {
  const matched = new Map<number, number>();
  const edges = new Map<number, { min: number; max: number }>();
  for (const { w, q, weight } of links) {
    matched.set(w, (matched.get(w) ?? 0) + weight);
    const edge = edges.get(q);
    edges.set(q, { min: Math.min(edge?.min ?? w, w), max: Math.max(edge?.max ?? w, w) });
  }
  const order = [...edges.keys()].sort((a, b) => a - b);
  const at = new Map(order.map((q, i) => [q, i]));
  return (q: number, step: 1 | -1): number => {
    const [own, inner] = [edges.get(q), edges.get(order[(at.get(q) ?? NaN) + step])];
    if (!own || !inner) return 0;
    let sum = 0;
    const [from, to] = step === 1 ? [own.min, inner.min] : [inner.max + 1, own.max + 1];
    for (let w = from; w < to; w++) sum += Math.max(0, (heard.weights.get(w) as number) - (matched.get(w) ?? 0));
    return sum;
  };
}

/** The whole words that aligned letters make up on both sides, or null if they don't. */
function asWords(corpus: Corpus, heard: Heard, pairs: [number, number][], score: number): Candidate | null {
  const links = new Map<string, { w: number; q: number; weight: number }>();
  const [mine, theirs] = [new Map<number, number>(), new Map<number, number>()];
  for (const [a, b] of pairs) {
    if (!isSame(heard.letters[a], corpus.letters[b])) continue;
    const [w, q, weight] = [heard.wordOf[a], corpus.wordOf[b], WEIGHT[corpus.letters[b]]];
    theirs.set(q, (theirs.get(q) ?? 0) + weight);
    const link = links.get(`${w} ${q}`);
    if (link) link.weight += weight;
    else links.set(`${w} ${q}`, { w, q, weight });
  }
  if (links.size === 0) return null;
  const weightOf = (q: number) => {
    let sum = 0;
    for (let i = corpus.starts[q]; i < corpus.starts[q + 1]; i++) sum += WEIGHT[corpus.letters[i]];
    return sum;
  };

  let [first, last] = [Math.min(...theirs.keys()), Math.max(...theirs.keys())];
  const loose = (q: number, inner: number) =>
    (theirs.get(q) ?? 0) < weightOf(q) * (inner >= first && inner <= last && corpus.ayah[q] !== corpus.ayah[inner] ? EDGE_ALONE : EDGE);
  const says = (q: number) => corpus.rarity[q] * worth((theirs.get(q) ?? 0) / weightOf(q));
  // Words at the ends that together say nothing are there by chance: "Allah", three words before the verse. What was
  // said between them and the rest speaks against them, and where they are of another verse, they have to say more.
  const spare = sparePerWord(heard, links.values());
  const cut = (from: number, to: number, step: 1 | -1) => {
    let edge = from;
    let sum = 0;
    for (let q = from; q !== to + step; q += step) {
      sum += says(q) - EXTRA * spare(q, step);
      const border = q !== to && corpus.ayah[q] !== corpus.ayah[q + step];
      if (sum <= 0 || (border && sum < ANOTHER)) [edge, sum] = [q + step, 0];
      else if (border) sum = Infinity;
    }
    return edge;
  };
  first = cut(first, last, 1);
  if (first <= last) last = cut(last, first, -1);
  while (first <= last && loose(first, first + 1)) first++;
  while (last >= first && loose(last, last - 1)) last--;
  if (first > last) return null;

  const used = [...links.values()].filter(({ q }) => q >= first && q <= last);
  for (const { w, weight } of used) mine.set(w, (mine.get(w) ?? 0) + weight);
  const whole = [...mine].filter(([w, weight]) => weight >= (heard.weights.get(w) as number) / 2).map(([w]) => w);
  if (whole.length === 0) return null;
  const [from, to] = [Math.min(...whole), Math.max(...whole) + 1];
  // A Latin word that doesn't sound like the verse is the speaker's own.
  if (heard.latin.some((w) => w > from && w < to && (mine.get(w) ?? 0) < 0.5 * (heard.weights.get(w) as number))) return null;

  const kept = used.filter(({ w }) => w >= from && w < to);
  // Without the words of the verse that were only heard in what is left out.
  [first, last] = [Math.min(...kept.map(({ q }) => q)), Math.max(...kept.map(({ q }) => q))];
  const matched = kept.reduce((sum, { weight }) => sum + weight, 0);
  let [mineAll, theirsAll] = [0, 0];
  for (let w = from; w < to; w++) mineAll += heard.weights.get(w) as number;
  const starts = first === 0 || corpus.ayah[first] !== corpus.ayah[first - 1];
  const ends = last + 1 === corpus.words.length || corpus.ayah[last] !== corpus.ayah[last + 1];
  let evidence = WHOLE * (Number(starts) + Number(ends)) - EXTRA * (mineAll - matched);
  let possible = 0;
  for (let q = first; q <= last; q++) {
    theirsAll += weightOf(q);
    possible += corpus.rarity[q];
    evidence += says(q);
  }
  const same = (2 * matched) / (mineAll + theirsAll);
  return { from, to, first, last, score, same, evidence, possible, links: kept.map(({ w, q }) => [w, q]) };
}

/** Everywhere in the Qur'an that says the same, `best` first. */
function placesOf(corpus: Corpus, words: Word[], best: Candidate, alike: Candidate[]): Place[] {
  const count = best.last - best.first + 1;
  const all = [best];
  for (const c of alike) {
    const links = c.links.filter(([w]) => w >= best.from && w < best.to);
    if (links.length > 0 && all.every((other) => c.last < other.first || c.first > other.last)) all.push({ ...c, links });
  }
  for (let at = 0; at + count <= corpus.words.length && all.length < MOST_PLACES; at++) {
    let k = 0;
    while (k < count && corpus.key[at + k] === corpus.key[best.first + k] && corpus.surah[at + k] === corpus.surah[at]) k++;
    if (k < count || all.some((c) => c.first === at)) continue;
    const by = at - best.first;
    all.push({ ...best, first: at, last: at + count - 1, links: best.links.map(([w, q]) => [w, q + by]) });
  }
  return all.map((c) => ({
    surah: corpus.surah[c.first],
    ayah: corpus.ayah[c.first],
    last: corpus.ayah[c.last],
    first: c.first,
    words: timed(corpus, words.slice(best.from, best.to), best.from, c),
  }));
}

/** Gives the words of the Qur'an the times at which they were heard. */
function timed(corpus: Corpus, heard: Word[], from: number, { first, last, links }: Candidate): TimedWord[] {
  // Words that were heard for each other share their time; mostly that is one for one.
  interface Group {
    heard: [number, number];
    words: [number, number];
  }
  const groups: Group[] = [];
  for (const [w, q] of [...links].sort((a, b) => a[1] - b[1] || a[0] - b[0])) {
    const group = groups.at(-1);
    if (group && (w <= group.heard[1] || q <= group.words[1])) {
      group.heard[1] = Math.max(group.heard[1], w);
      group.words[1] = Math.max(group.words[1], q);
    } else groups.push({ heard: [w, w], words: [q, q] });
  }
  groups[0].words[0] = first;
  const result: TimedWord[] = [];
  groups.forEach((group, i) => {
    const next = groups[i + 1];
    const known = group.words[1];
    // Words in between that nobody heard come after the ones before them.
    const until = next ? next.words[0] - 1 : last;
    const start = heard[(i === 0 ? from : group.heard[0]) - from].start;
    const latest = next ? heard[next.heard[0] - from].start : heard[heard.length - 1].end;
    let end = Math.min(latest, heard[group.heard[1] - from].end);
    for (let q = known + 1; q <= until; q++) end = Math.min(latest, end + usualLength(corpus.words[q]));
    const lengthOf = (q: number) => corpus.starts[q + 1] - corpus.starts[q] + 1;
    let total = 0;
    for (let q = group.words[0]; q <= until; q++) total += lengthOf(q);
    let at = start;
    for (let q = group.words[0]; q <= until; q++) {
      const length = ((end - start) * lengthOf(q)) / total;
      result.push({ text: corpus.words[q], ayah: corpus.ayah[q], start: at, end: at + length });
      at += length;
    }
  });
  return result;
}

/** How near two quotations have to be, in the transcript and in the Qur'an, to be of one passage (words). */
const NEARBY = 150;
const PASSAGE = 60;

/** Words of a transcript whose place in the Qur'an is known. */
interface Known {
  from: number;
  to: number;
  first: number;
}

/** The verses that were put in place already. */
function inPlace(corpus: Corpus, words: Word[]): Known[] {
  const known: Known[] = [];
  words.forEach(({ quran }, i) => {
    if (!quran) return;
    if (i > 0 && quran === words[i - 1].quran) known[known.length - 1].to = i + 1;
    else {
      const [surah, ayah] = quran.split(":").map(Number);
      // The basmalah in front of a surah has the number 0.
      const verse = Math.max(1, ayah);
      known.push({ from: i, to: i + 1, first: corpus.surah.findIndex((s, k) => s === surah && corpus.ayah[k] === verse) });
    }
  });
  return known;
}

/** Where a sentence occurs more than once, the place is the one that the quotations around it are from. */
function settle(found: Verse[], placed: Known[]) {
  const known = [...placed];
  for (const { from, to, places } of found) if (places.length === 1) known.push({ from, to, first: places[0].first });
  for (const verse of found) {
    if (verse.places.length < 2) continue;
    let [best, least] = [0, Infinity];
    for (const other of known) {
      const apart = Math.max(other.from - verse.to, verse.from - other.to);
      if (apart > NEARBY) continue;
      verse.places.forEach((place, k) => {
        const distance = Math.abs(place.first - other.first);
        if (distance < PASSAGE && distance + apart < least) [best, least] = [k, distance + apart];
      });
    }
    if (best > 0) verse.places.unshift(...verse.places.splice(best, 1));
  }
}
