import { FRAMES } from "./features.ts";
import type { Model } from "./model.ts";

// Finds when each word of a known text is said: the most likely way through all the sounds of the words, in order,
// each for as long as it is heard. Between the words there may be silence, or something that isn't in the text.

export interface Said {
  /** The ways to say it, each a list of sounds; none: it is not known how it is said. */
  ways?: number[][];
  /** It is said somewhere between these two times (s). */
  from: number;
  to: number;
  /** When it was recognized (s), if it was. */
  about?: number;
}

export interface Heard {
  start: number;
  end: number;
}

/** What it costs to start on something that isn't in the text. */
const OTHER = 40;
/** Any speech always fits a little better than the right words do. This much is taken off for every moment: before the text, within it, and after it. */
const [BEFORE, WITHIN, AFTER] = [2, 4, 3];
/** It is looked at only so often: one in so many moments. */
const EVERY = 3;
/**
 * Words are recognized a little after they start. For every moment that a word starts after it was recognized, or
 * earlier before that than usual (s), this is what it costs. It decides where one held vowel leads to another.
 */
const LATE = 1;
const EARLY = 0.25;
const USUAL = 0.8;
/** Ways that have fallen this far behind the best one are given up. In an echo, the right one can be far behind for a while. */
const BEAM = 600;

const [SILENCE, SOMETHING] = [-1, -2];

/** A sound between two others. */
interface Node {
  /** The word it belongs to, or that comes after it. */
  word: number;
  /** Which way to say the word; or silence, or something else. */
  way: number;
  sound: number;
  left: number;
  right: number;
  isFirst: boolean;
  isLast: boolean;
  /** Its first state. */
  first: number;
  /** What can come after it, within the same way to say the word. */
  next: Node[];
}

/** Every sound of every way to say every word, between every two sounds that can be beside it, in order. */
function nodesOf({ silence, other }: Model, words: Said[]): Node[] {
  const nodes: Node[] = [];
  const add = (word: number, way: number, sound: number, [left, right] = [silence, silence], [isFirst, isLast] = [false, false]) => {
    const node: Node = { word, way, sound, left, right, isFirst, isLast, first: 0, next: [] };
    nodes.push(node);
    return node;
  };
  const beside = (word: number, at: 0 | -1) => new Set([silence, ...(words[word]?.ways ?? []).map((way) => way.at(at) as number)]);
  for (let word = 0; word <= words.length; word++) {
    add(word, SILENCE, silence);
    add(word, SOMETHING, other);
    if (word === words.length) break;
    const { ways } = words[word];
    if (!ways) add(word, 0, other, undefined, [true, true]);
    ways?.forEach((sounds, way) => {
      let before: Node[] = [];
      sounds.forEach((sound, i) => {
        const [isFirst, isLast] = [i === 0, i === sounds.length - 1];
        const here: Node[] = [];
        for (const left of isFirst ? beside(word - 1, -1) : [sounds[i - 1]]) {
          for (const right of isLast ? beside(word + 1, 0) : [sounds[i + 1]]) here.push(add(word, way, sound, [left, right], [isFirst, isLast]));
        }
        for (const node of before) node.next = here;
        before = here;
      });
    });
  }
  return nodes;
}

/** When each of the words is said in the sound that `features` were made from; null when they cannot be found in it. */
export function align(model: Model, features: Float32Array, words: Said[]): Heard[] | null {
  const { size, silence, other } = model;
  const frames = features.length / size;
  const count = words.length;
  if (count === 0 || frames === 0) return null;

  const nodes = nodesOf(model, words);
  const opening = Array.from({ length: count + 1 }, (_, word) => nodes.filter((n) => n.word === word && (n.way < 0 || n.isFirst)));
  // The states of each, and from which others it is reached, at what cost
  const mixtures: number[] = [];
  const nodeOf: Node[] = [];
  for (const node of nodes) {
    node.first = nodeOf.length;
    // Something else is a single state, for as long as it takes.
    const parts = node.sound === other ? [0] : model.statesOf(node.sound).map((state) => state.part);
    for (const part of parts) {
      nodeOf.push(node);
      mixtures.push(model.mixtureOf(node.left, node.sound, node.right, part));
    }
  }
  const total = nodeOf.length;
  const [sources, costs]: number[][][] = [0, 1].map(() => Array.from({ length: total }, () => []));
  const connect = (from: number, to: number, cost: number) => {
    sources[to].push(from);
    costs[to].push(cost);
  };
  const leave = (from: number, node: Node, cost: number) => {
    for (const next of node.next) connect(from, next.first, cost);
    if (node.way >= 0 && !node.isLast) return;
    for (const next of opening[node.way < 0 ? node.word : node.word + 1]) {
      if (next === node) continue;
      // Sounds that touch are said as beside each other, and those beside a pause or an unknown word as beside silence.
      const isTouching = [node, next].every(({ way, sound }) => way >= 0 && sound !== other);
      const [right, left] = isTouching ? [next.sound, node.sound] : [silence, silence];
      if (node.right === right && next.left === left) connect(from, next.first, cost - (next.way === SOMETHING ? OTHER : 0));
    }
  };
  for (const node of nodes) {
    if (node.sound === other) {
      connect(node.first, node.first, 0);
      leave(node.first, node, 0);
      continue;
    }
    const states = model.statesOf(node.sound);
    states.forEach(({ next }, i) => {
      for (const [to, cost] of next) {
        if (to < states.length) connect(node.first + i, node.first + to, cost);
        else leave(node.first + i, node, cost);
      }
    });
  }

  // When each state can be in use, and when the word it starts was recognized; pauses lie between the words around them
  const from = words.map((w) => Math.floor(w.from * FRAMES));
  const to = words.map((w) => Math.ceil(w.to * FRAMES));
  for (let i = 1; i < count; i++) to[i] = Math.max(to[i], to[i - 1]);
  for (let i = count - 2; i >= 0; i--) from[i] = Math.min(from[i], from[i + 1]);
  const lowest = Int32Array.from(nodeOf, ({ way, word }) => (way < 0 ? from[word - 1] ?? 0 : from[word]));
  const highest = Int32Array.from(nodeOf, ({ way, word }) => (way < 0 ? to[word] ?? frames : to[word]));
  const about = Int32Array.from(nodeOf, ({ isFirst, first, word }, s) => {
    const recognized = words[word]?.about;
    return isFirst && s === first && recognized !== undefined ? Math.round(recognized * FRAMES) : -1;
  });

  // How well a moment fits a mixture: by the best of its Gaussians
  const { starts, peaks, means, slopes } = model;
  const fits = new Float32Array(starts.length - 1);
  const fitAt = new Int32Array(starts.length - 1).fill(-1);
  /** The Gaussian that was the best one last time: likely to be so again, which spares looking at much of the others. */
  const favorite = starts.slice();
  const fit = (mixture: number, t: number) => {
    if (fitAt[mixture] === t) return fits[mixture];
    let best = -Infinity;
    const [begin, end, tried] = [t * size, (t + 1) * size, favorite[mixture]];
    for (let k = starts[mixture] - 1; k < starts[mixture + 1]; k++) {
      if (k === tried) continue;
      const g = k < starts[mixture] ? tried : k;
      let sum = peaks[g];
      // It only gets worse from here, so most can be given up after a few values.
      for (let i = begin, at = g * size; i < end && sum > best; ) {
        for (const stop = i + 8; i < stop; i++, at++) {
          const distance = features[i] - means[at];
          sum -= distance * distance * slopes[at];
        }
      }
      if (sum > best) [best, favorite[mixture]] = [sum, g];
    }
    fitAt[mixture] = t;
    return (fits[mixture] = best);
  };

  const anything = new Float32Array(Math.ceil(frames / EVERY)).fill(NaN);
  /** How well a moment fits any speech, which is much to compute. */
  const speechFit = (t: number) => {
    const at = Math.floor(t / EVERY);
    if (Number.isNaN(anything[at])) anything[at] = Math.max(...model.speech.map((mixture) => fit(mixture, at * EVERY)));
    return anything[at];
  };
  const stateFit = (s: number, t: number) => {
    const { way, word, sound } = nodeOf[s];
    if (sound !== other) return fit(mixtures[s], t);
    return speechFit(t) - (way >= 0 ? WITHIN : word === 0 ? BEFORE : word === count ? AFTER : WITHIN);
  };

  // From moment to moment: how good the best way to each state is, and by which of its sources it came
  let [last, now] = [new Float64Array(total).fill(-Infinity), new Float64Array(total).fill(-Infinity)];
  const [sourceAt, source, cost] = [new Int32Array(total + 1), Int32Array.from(sources.flat()), Float64Array.from(costs.flat())];
  for (let s = 0; s < total; s++) sourceAt[s + 1] = sourceAt[s] + sources[s].length;
  const came: { low: number; by: Uint8Array }[] = [];
  let [low, high, best] = [0, 0, -Infinity];
  for (const { first, left } of opening[0]) {
    if (left !== silence) continue;
    last[first] = stateFit(first, 0);
    best = Math.max(best, last[first]);
  }
  for (let t = 1; t < frames; t++) {
    now.fill(-Infinity);
    while (low < total && highest[low] < t) low++;
    while (high < total && lowest[high] <= t) high++;
    const by = new Uint8Array(Math.max(0, high - low));
    const limit = best - BEAM;
    best = -Infinity;
    for (let s = low; s < high; s++) {
      let [score, choice] = [-Infinity, 0];
      for (let i = sourceAt[s]; i < sourceAt[s + 1]; i++) {
        const value = last[source[i]] + cost[i];
        if (value > score) [score, choice] = [value, i - sourceAt[s]];
      }
      if (score < limit || t < lowest[s] || t > highest[s]) continue;
      if (about[s] >= 0) {
        const early = about[s] - t;
        score -= early < 0 ? -early * LATE : Math.max(0, early - USUAL * FRAMES) * EARLY;
      }
      score += stateFit(s, t);
      now[s] = score;
      by[s - low] = choice;
      if (score > best) best = score;
    }
    if (best === -Infinity) return null;
    came.push({ low, by });
    [last, now] = [now, last];
  }

  // Back from the best end
  let state = -1;
  nodeOf.forEach(({ word, way, isLast, right }, s) => {
    const isEnd = way < 0 ? word === count : word === count - 1 && isLast && right === silence;
    if (isEnd && last[s] > (last[state] ?? -Infinity)) state = s;
  });
  if (state < 0) return null;
  const heard = words.map((): Heard => ({ start: 0, end: 0 }));
  for (let t = frames - 1; t >= 0; t--) {
    const { way, word } = nodeOf[state];
    if (way >= 0) {
      const found = heard[word];
      found.start = t / FRAMES;
      if (!found.end) found.end = (t + 1) / FRAMES;
    }
    if (t > 0) state = source[sourceAt[state] + came[t - 1].by[state - came[t - 1].low]];
  }
  return heard;
}
