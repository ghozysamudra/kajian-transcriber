import { isArabic, spokenEnd } from "./text.ts";
import type { HypWord } from "./types.ts";

// Whether two models heard the same thing, although one wrote "illa zilluhu" and the other إلا ظله. Vowels are written
// too differently to be of use, so words are compared by their consonants, in classes that both spellings share.

const ARABIC: Record<string, string> = {
  ...{ ب: "b", ت: "t", ط: "t", ث: "s", س: "s", ش: "s", ص: "s", ج: "j", ح: "h", ه: "h", خ: "x", د: "d", ض: "d" },
  ...{ ذ: "z", ز: "z", ظ: "z", ر: "r", غ: "g", ف: "f", ق: "k", ك: "k", ل: "l", م: "m", ن: "n" },
};
const LATIN: readonly [RegExp, string][] = [
  [/sy|sh|ts/g, "s"],
  [/kh/g, "x"],
  [/gh/g, "g"],
  [/d[hl]/g, "d"],
  [/dz/g, "z"],
  [/th/g, "t"],
  [/ng|ny/g, "n"],
  [/c/g, "j"],
  [/p/g, "b"],
  [/q/g, "k"],
  [/v/g, "f"],
];
/** Consonants that are easily taken for each other, indexed by ASCII char code pairs. */
const CLOSE = new Set(["xh", "xk", "kg", "sz", "dt", "dz", "bf", "mn", "jg", "jz", "js", "lr", "ln"].flatMap((p) => [p, p[1] + p[0]]));

/** Precomputed 128x128 similarity lookup table (1 = same, 0.5 = close, 0 = different) for ASCII consonant codes. */
const SIM = new Float32Array(128 * 128);
for (let c = 0; c < 128; c++) SIM[(c << 7) | c] = 1;
for (const pair of CLOSE) SIM[(pair.charCodeAt(0) << 7) | pair.charCodeAt(1)] = 0.5;

/** The consonants of a word: "zilluhu" and ظله are both "zlh". */
export function consonants(text: string): string {
  if (isArabic(text)) {
    let out = "";
    for (let i = 0; i < text.length; i++) {
      const mapped = ARABIC[text[i]];
      if (mapped) out += mapped;
    }
    return out;
  }
  const single = text.toLowerCase().replace(/(.)\1+/g, "$1");
  return LATIN.reduce((t, [spelling, sound]) => t.replace(spelling, sound), single).replace(/[^bdfghjklmnrstxz]/g, "");
}

interface Sound {
  code: number;
  time: number;
  word: number;
}

function sounds(words: HypWord[]): { items: Sound[]; counts: Int32Array } {
  const items: Sound[] = [];
  const counts = new Int32Array(words.length);
  for (let word = 0; word < words.length; word++) {
    const w = words[word];
    const all = consonants(w.text);
    counts[word] = all.length;
    if (all.length === 0) continue;
    const length = spokenEnd(w, words[word + 1]) - w.start;
    const inv = length / all.length;
    for (let i = 0; i < all.length; i++) {
      items.push({ code: all.charCodeAt(i), time: w.start + (i + 0.5) * inv, word });
    }
  }
  return { items, counts };
}

/** Whether a word sounds like the end of another one: كان like "mengatakan". */
export function soundsLikeEndOf(word: string, other: string): boolean {
  const [a, b] = [consonants(word), consonants(other)];
  let same = 0;
  for (let i = 1; i <= Math.min(a.length, b.length); i++) same += SIM[(a.charCodeAt(a.length - i) << 7) | b.charCodeAt(b.length - i)];
  return a.length > 0 && same >= ALIKE * a.length;
}

/** Price of a sound that only one of the two has, and of one second between two that belong together. */
const ALONE = 0.7;
const APART = 0.3;
/** The models time words up to this differently (s). */
const NEAR = 0.8;
const PAIR_BASE = 2 * ALONE - 1; // 0.4: net savings over leaving both unmatched when alike=0, apart=0

/** Two words that share this much of their sounds are the same one. */
export const ALIKE = 0.6;

/** How much two models heard the same. */
export interface Echo {
  /** 0: nothing alike, 1: every consonant. */
  same: number;
  /** How sure the other model was of what it wrote for them: mean log-probability. */
  conf: number;
  /** The word of the other model that has most of them, or -1; and how many it has, from 0 to 1. */
  as: number;
  part: number;
}

function summarize(
  words: HypWord[],
  counts: Int32Array,
  others: HypWord[],
  otherItems: Sound[],
  matched: { with: number; alike: number }[][],
): Echo[] {
  const result: Echo[] = new Array(words.length);
  for (let i = 0; i < words.length; i++) {
    const m = matched[i];
    if (m.length === 0) {
      result[i] = { same: 0, conf: 0, as: -1, part: 0 };
      continue;
    }
    let minAt = Infinity;
    let maxAt = -Infinity;
    let total = 0;
    let confSum = 0;
    const share = new Map<number, number>();
    for (let k = 0; k < m.length; k++) {
      const { with: pos, alike: al } = m[k];
      if (pos < minAt) minAt = pos;
      if (pos > maxAt) maxAt = pos;
      total += al;
      const otherWord = otherItems[pos].word;
      confSum += others[otherWord].conf;
      share.set(otherWord, (share.get(otherWord) ?? 0) + al);
    }
    let as = -1;
    let most = -1;
    for (const [wIdx, val] of share) {
      if (val > most) {
        most = val;
        as = wIdx;
      }
    }
    const all = counts[i];
    result[i] = {
      same: total / Math.max(all, maxAt - minAt + 1),
      conf: confSum / m.length,
      as,
      part: most / all,
    };
  }
  return result;
}

function isNonDecreasing(items: Sound[]): boolean {
  for (let i = 1; i < items.length; i++) if (items[i].time < items[i - 1].time) return false;
  return true;
}

/**
 * Computes both directions `[echoes(wordsA, wordsB), echoes(wordsB, wordsA)]` in a single sparse alignment pass.
 *
 * Minimizing deletion+match cost where matches are only allowed for `|t_a - t_b| < NEAR` is mathematically identical
 * to maximizing `sum(2*ALONE - (1 - alike + APART*|t_a - t_b|))` over monotonic matchings (every allowed pair has
 * strictly positive net weight > 0.16). Using a Fenwick tree over `b` lets us visit only pairs within the `NEAR` time
 * window instead of an `O(|a|*|b|)` grid.
 */
export function echoPairs(wordsA: HypWord[], wordsB: HypWord[]): [Echo[], Echo[]] {
  const { items: a, counts: countsA } = sounds(wordsA);
  const { items: b, counts: countsB } = sounds(wordsB);
  const matchedA: { with: number; alike: number }[][] = Array.from({ length: wordsA.length }, () => []);
  const matchedB: { with: number; alike: number }[][] = Array.from({ length: wordsB.length }, () => []);

  const nA = a.length;
  const nB = b.length;
  if (nA > 0 && nB > 0) {
    const bitVal = new Float64Array(nB + 1);
    const bitNode = new Int32Array(nB + 1).fill(-1);

    let cap = Math.max(64, nA * 8);
    let nodeI = new Int32Array(cap);
    let nodeJ = new Int32Array(cap);
    let nodePrev = new Int32Array(cap);
    let nodeAlike = new Float32Array(cap);
    let nodeCount = 0;

    const pushNode = (i: number, j: number, prev: number, al: number): number => {
      if (nodeCount === cap) {
        cap *= 2;
        const nextI = new Int32Array(cap);
        const nextJ = new Int32Array(cap);
        const nextPrev = new Int32Array(cap);
        const nextAlike = new Float32Array(cap);
        nextI.set(nodeI);
        nextJ.set(nodeJ);
        nextPrev.set(nodePrev);
        nextAlike.set(nodeAlike);
        nodeI = nextI;
        nodeJ = nextJ;
        nodePrev = nextPrev;
        nodeAlike = nextAlike;
      }
      const id = nodeCount++;
      nodeI[id] = i;
      nodeJ[id] = j;
      nodePrev[id] = prev;
      nodeAlike[id] = al;
      return id;
    };

    const sorted = isNonDecreasing(a) && isNonDecreasing(b);
    let jLo = 0;
    let jHi = 0;
    let bestScore = 0;
    let bestNode = -1;

    for (let i = 0; i < nA; i++) {
      const ta = a[i].time;
      const ca = a[i].code << 7;
      let startJ: number;
      let endJ: number;
      if (sorted) {
        while (jLo < nB && b[jLo].time <= ta - NEAR) jLo++;
        while (jHi < nB && b[jHi].time < ta + NEAR) jHi++;
        startJ = jLo;
        endJ = jHi - 1;
      } else {
        startJ = 0;
        endJ = nB - 1;
      }
      // Iterate j descending so Fenwick prefix queries over [0..j-1] only read rows < i.
      for (let j = endJ; j >= startJ; j--) {
        const apart = Math.abs(ta - b[j].time);
        if (apart >= NEAR) continue;
        const al = SIM[ca | b[j].code];
        const gain = PAIR_BASE + al - APART * apart;
        let prevScore = 0;
        let prevNode = -1;
        for (let idx = j; idx > 0; idx -= idx & -idx) {
          if (bitVal[idx] > prevScore) {
            prevScore = bitVal[idx];
            prevNode = bitNode[idx];
          }
        }
        const score = prevScore + gain;
        const id = pushNode(i, j, prevNode, al);
        for (let idx = j + 1; idx <= nB; idx += idx & -idx) {
          if (score > bitVal[idx]) {
            bitVal[idx] = score;
            bitNode[idx] = id;
          }
        }
        if (score > bestScore) {
          bestScore = score;
          bestNode = id;
        }
      }
    }

    for (let id = bestNode; id >= 0; id = nodePrev[id]) {
      const i = nodeI[id];
      const j = nodeJ[id];
      const al = nodeAlike[id];
      matchedA[a[i].word].push({ with: j, alike: al });
      matchedB[b[j].word].push({ with: i, alike: al });
    }
  }

  return [summarize(wordsA, countsA, wordsB, b, matchedA), summarize(wordsB, countsB, wordsA, a, matchedB)];
}

/** For each of these words, what the other model heard at that time. */
export function echoes(words: HypWord[], others: HypWord[]): Echo[] {
  return echoPairs(words, others)[0];
}
