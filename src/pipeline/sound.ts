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
/** Consonants that are easily taken for each other. */
const CLOSE = new Set(["xh", "xk", "kg", "sz", "dt", "dz", "bf", "mn", "jg", "jz", "js", "lr", "ln"].flatMap((p) => [p, p[1] + p[0]]));

/** The consonants of a word: "zilluhu" and ظله are both "zlh". */
export function consonants(text: string): string {
  if (isArabic(text)) return [...text].map((c) => ARABIC[c] ?? "").join("");
  const single = text.toLowerCase().replace(/(.)\1+/g, "$1");
  return LATIN.reduce((t, [spelling, sound]) => t.replace(spelling, sound), single).replace(/[^bdfghjklmnrstxz]/g, "");
}

interface Sound {
  is: string;
  time: number;
  word: number;
}

const sounds = (words: HypWord[]): Sound[] =>
  words.flatMap((w, word) => {
    const all = consonants(w.text);
    const length = spokenEnd(w, words[word + 1]) - w.start;
    return [...all].map((is, i) => ({ is, time: w.start + ((i + 0.5) / all.length) * length, word }));
  });

/** Price of a sound that only one of the two has, and of one second between two that belong together. */
const ALONE = 0.7;
const APART = 0.3;
/** The models time words up to this differently (s). */
const NEAR = 0.8;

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

/** For each of these words, what the other model heard at that time. */
export function echoes(words: HypWord[], others: HypWord[]): Echo[] {
  const [a, b] = [sounds(words), sounds(others)];
  const width = b.length + 1;
  const best = new Float32Array((a.length + 1) * width);
  const step = new Uint8Array(best.length);
  const alike = (i: number, j: number) => (a[i].is === b[j].is ? 1 : CLOSE.has(a[i].is + b[j].is) ? 0.5 : 0);
  for (let i = 0; i <= a.length; i++) {
    for (let j = 0; j <= b.length; j++) {
      if (i === 0 && j === 0) continue;
      let [price, from] = [Infinity, 0];
      if (i > 0) [price, from] = [best[(i - 1) * width + j] + ALONE, 1];
      if (j > 0 && best[i * width + j - 1] + ALONE < price) [price, from] = [best[i * width + j - 1] + ALONE, 2];
      const apart = i > 0 && j > 0 ? Math.abs(a[i - 1].time - b[j - 1].time) : Infinity;
      if (apart < NEAR) {
        const together = best[(i - 1) * width + j - 1] + 1 - alike(i - 1, j - 1) + APART * apart;
        if (together < price) [price, from] = [together, 3];
      }
      best[i * width + j] = price;
      step[i * width + j] = from;
    }
  }

  const matched: { with: number; alike: number }[][] = words.map(() => []);
  for (let i = a.length, j = b.length; i > 0 || j > 0; ) {
    const from = step[i * width + j];
    if (from !== 2) i--;
    if (from !== 1) j--;
    if (from === 3) matched[a[i].word].push({ with: j, alike: alike(i, j) });
  }
  return words.map((w, i) => {
    const m = matched[i];
    if (m.length === 0) return { same: 0, conf: 0, as: -1, part: 0 };
    const at = m.map((x) => x.with);
    const share = new Map<number, number>();
    for (const x of m) share.set(b[x.with].word, (share.get(b[x.with].word) ?? 0) + x.alike);
    const [as, most] = [...share].reduce((a, x) => (x[1] > a[1] ? x : a));
    const all = consonants(w.text).length;
    const total = m.reduce((sum, x) => sum + x.alike, 0);
    const conf = m.reduce((sum, x) => sum + others[b[x.with].word].conf, 0) / m.length;
    return { same: total / Math.max(all, Math.max(...at) - Math.min(...at) + 1), conf, as, part: most / all };
  });
}
