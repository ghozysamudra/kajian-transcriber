// A recitation can sound as if it was made in a studio or a mosque. What the walls there answer to a single clap is worked out
// here; everything that is said gets that answer. In the preview the browser does this (see state/hall.ts), and in a saved video
// the app itself (see convolve.ts): with the same answer, so that both sound the same.

export const EFFECT_KINDS = ["none", "studio", "mosque", "echo"] as const;
export type EffectKind = (typeof EFFECT_KINDS)[number];

/** What is done to the sound of a recitation. */
export interface Effect {
  kind: EffectKind;
  /** How loud the answer is: from 0 to 1, where it's as loud as the voice. */
  amount: number;
}

export const NO_EFFECT: Effect = { kind: "none", amount: 0.3 };

interface Space {
  /** How long it takes to answer (s). Until then, the start of a word is heard alone: that keeps words clear, also in a large room. */
  wait: number;
  /** How long the answer takes to grow (s). */
  swell: number;
  /** How long it takes to die away, by 60 dB (s). */
  tail: number;
  /** The highest sounds in it, at first and at its end: walls and air swallow these sooner (Hz). */
  highs: readonly [first: number, last: number];
  /** The voice comes back too, again and again: so much later and softer every time. `tail`: how loud the rest is beside it. */
  repeat?: { after: number; keeps: number; tail: number };
}

const SPACES: Record<Exclude<EffectKind, "none">, Space> = {
  studio: { wait: 0.055, swell: 0.012, tail: 2.2, highs: [7500, 3000] },
  mosque: { wait: 0.075, swell: 0.045, tail: 3.8, highs: [5200, 1800] },
  echo: { wait: 0.06, swell: 0.01, tail: 1.3, highs: [5000, 2500], repeat: { after: 0.42, keeps: 0.4, tail: 0.5 } },
};

/** Nothing in an answer is lower than this: it would only boom (Hz). */
const LOWEST = 200;
/** Where most of a voice is (Hz). */
const VOICE: readonly [low: number, high: number] = [150, 2500];
/** What is this much softer isn't heard any more: 60 dB. */
const SILENT = 1e-3;
/** How often it's looked up how high an answer still goes (samples). */
const STEP = 64;

/** How fast a filter follows, so that it leaves out what is higher than `hertz`. */
const paceOf = (hertz: number, rate: number) => 1 - Math.exp((-2 * Math.PI * hertz) / rate);

/** Noise between -1 and 1 that is the same every time. */
function noise(seed: number) {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 31 - 1;
  };
}

/** How much there is in this of what a voice has most. */
function voiceIn(sound: Float32Array, rate: number): number {
  const [slow, fast] = VOICE.map((hertz) => paceOf(hertz, rate));
  let [low, high, sum] = [0, 0, 0];
  for (let i = 0; i < sound.length; i++) {
    low += slow * (sound[i] - low);
    high += fast * (sound[i] - high);
    sum += (high - low) ** 2;
  }
  return Math.sqrt(sum);
}

/** How loud a voice is that gets this answer to everything: 1 is as loud as before. */
function loudness(answer: Float32Array, rate: number): number {
  const clap = new Float32Array(rate / 10);
  clap[0] = 1;
  return voiceIn(answer, rate) / voiceIn(clap, rate);
}

/** What one ear hears after a clap. Each has a noise of its own, which is why the room is all around. */
function heardBy(ear: number, { wait, swell, tail, highs, repeat }: Space, rate: number): Float32Array<ArrayBuffer> {
  const repeats = repeat ? Math.ceil(Math.log(SILENT) / Math.log(repeat.keeps)) * repeat.after : 0;
  const sound = new Float32Array(Math.ceil((wait + tail + repeats) * rate));
  const next = noise(ear + 1);
  const from = Math.round(wait * rate);
  const length = Math.round(tail * rate);
  const [fading, growing] = [SILENT ** (1 / length), Math.exp(-1 / (swell * rate))];
  let [pace, one, two, loud, missing] = [0, 0, 0, 1, 1];
  for (let i = 0; i < length; i++) {
    if (i % STEP === 0) pace = paceOf(highs[0] * (highs[1] / highs[0]) ** (i / length), rate);
    one += pace * (next() - one);
    two += pace * (one - two);
    sound[from + i] = two * loud * (1 - missing);
    loud *= fading;
    missing *= growing;
  }

  if (repeat) {
    const share = repeat.tail / loudness(sound, rate);
    for (let i = 0; i < sound.length; i++) sound[i] *= share;
    // The voice itself is the first. Each of the others is made of the one before, and a little duller.
    sound[0] = 1 / repeat.keeps;
    const every = Math.round(repeat.after * rate);
    const pace = paceOf(highs[0], rate);
    let dull = 0;
    for (let i = every; i < sound.length; i++) {
      dull += pace * (sound[i - every] - dull);
      sound[i] += repeat.keeps * dull;
    }
    sound[0] = 0;
  }

  const slow = paceOf(LOWEST, rate);
  let [low, lower] = [0, 0];
  for (let i = 0; i < sound.length; i++) {
    low += slow * (sound[i] - low);
    const without = sound[i] - low;
    lower += slow * (without - lower);
    sound[i] = without - lower;
  }
  return sound;
}

/** What is heard after a clap, by both ears: as loud as the clap, if that was a voice. */
export function answerOf(kind: Exclude<EffectKind, "none">, rate: number): [left: Float32Array<ArrayBuffer>, right: Float32Array<ArrayBuffer>] {
  const [left, right] = [0, 1].map((ear) => heardBy(ear, SPACES[kind], rate));
  const loud = Math.hypot(loudness(left, rate), loudness(right, rate)) / Math.SQRT2;
  for (const sound of [left, right]) for (let i = 0; i < sound.length; i++) sound[i] /= loud;
  return [left, right];
}

/** How loud the voice and its answer are, so that both together are about as loud as the voice was. */
export function levelsOf({ kind, amount }: Effect): { voice: number; answer: number } {
  const answer = kind === "none" ? 0 : amount;
  const voice = 1 / Math.hypot(1, answer);
  return { voice, answer: voice * answer };
}
