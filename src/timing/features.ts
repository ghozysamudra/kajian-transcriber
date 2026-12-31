import type { Model } from "./model.ts";

// Turns sound into what the acoustic model compares: for every 10 ms the cepstrum of the moment and those around it, the
// way Kaldi computes them.

const RATE = 16_000;
/** Moments a second. */
export const FRAMES = 100;
const SHIFT = RATE / FRAMES;
const WINDOW = 400;
const SIZE = 512;
const BANDS = 23;
const CEPSTRA = 13;
/** Moments on both sides that are looked at as well. */
const BESIDE = 3;

const mel = (hz: number) => 1127 * Math.log(1 + hz / 700);

const window = Float64Array.from({ length: WINDOW }, (_, i) => (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (WINDOW - 1))) ** 0.85);

/** For each band the first bin of the spectrum in it, and the weights of those from there. */
const bands = (() => {
  const [low, high] = [mel(20), mel(7800)];
  const step = (high - low) / (BANDS + 1);
  return Array.from({ length: BANDS }, (_, band) => {
    const [left, center, right] = [low + band * step, low + (band + 1) * step, low + (band + 2) * step];
    const bins = Array.from({ length: SIZE / 2 }, (_, i) => mel((RATE / SIZE) * i));
    const inside = bins.flatMap((m, i) => (m > left && m < right ? [i] : []));
    const weights = inside.map((i) => (bins[i] <= center ? (bins[i] - left) / (center - left) : (right - bins[i]) / (right - center)));
    return { first: inside[0], weights: Float64Array.from(weights) };
  });
})();

/** The cosine transform, with the higher cepstra raised. */
const cosines = Array.from({ length: CEPSTRA }, (_, k) => {
  const scale = (k ? Math.sqrt(2 / BANDS) : Math.sqrt(1 / BANDS)) * (1 + 11 * Math.sin((Math.PI * k) / 22));
  return Float64Array.from({ length: BANDS }, (_, band) => scale * Math.cos((Math.PI / BANDS) * (band + 0.5) * k));
});

const turns = { re: new Float64Array(SIZE / 2), im: new Float64Array(SIZE / 2) };
for (let i = 0; i < SIZE / 2; i++) {
  turns.re[i] = Math.cos((-2 * Math.PI * i) / SIZE);
  turns.im[i] = Math.sin((-2 * Math.PI * i) / SIZE);
}

/** A Fourier transform in place. */
function transform(re: Float64Array, im: Float64Array) {
  for (let i = 1, j = 0; i < SIZE; i++) {
    let bit = SIZE >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let half = 1; half < SIZE; half *= 2) {
    const step = SIZE / 2 / half;
    for (let k = 0; k < half; k++) {
      const [c, s] = [turns.re[k * step], turns.im[k * step]];
      for (let a = k; a < SIZE; a += 2 * half) {
        const b = a + half;
        const x = re[b] * c - im[b] * s;
        const y = re[b] * s + im[b] * c;
        re[b] = re[a] - x;
        im[b] = im[a] - y;
        re[a] += x;
        im[a] += y;
      }
    }
  }
}

/** The cepstra of every moment, less their mean. */
function cepstra(sound: Int16Array): Float32Array {
  const count = Math.floor((sound.length + SHIFT / 2) / SHIFT);
  const out = new Float32Array(count * CEPSTRA);
  const x = new Float64Array(WINDOW);
  const [re, im] = [new Float64Array(SIZE), new Float64Array(SIZE)];
  const energy = new Float64Array(BANDS);
  for (let t = 0; t < count; t++) {
    const first = t * SHIFT + SHIFT / 2 - WINDOW / 2;
    let mean = 0;
    for (let i = 0; i < WINDOW; i++) {
      // Beyond its ends, the sound is mirrored.
      let at = first + i;
      while (at < 0 || at >= sound.length) at = at < 0 ? -at - 1 : 2 * sound.length - 1 - at;
      x[i] = sound[at];
      mean += x[i];
    }
    mean /= WINDOW;
    re.fill(0);
    im.fill(0);
    for (let i = WINDOW - 1; i >= 0; i--) re[i] = (x[i] - mean - 0.97 * (x[Math.max(0, i - 1)] - mean)) * window[i];
    transform(re, im);
    for (let b = 0; b < BANDS; b++) {
      const { first, weights } = bands[b];
      let sum = 0;
      for (let i = 0, bin = first; i < weights.length; i++, bin++) sum += weights[i] * (re[bin] * re[bin] + im[bin] * im[bin]);
      energy[b] = Math.log(Math.max(sum, 1.19e-7));
    }
    for (let k = 0; k < CEPSTRA; k++) {
      let sum = 0;
      for (let b = 0; b < BANDS; b++) sum += cosines[k][b] * energy[b];
      out[t * CEPSTRA + k] = sum;
    }
  }
  for (let k = 0; k < CEPSTRA; k++) {
    let mean = 0;
    for (let i = k; i < out.length; i += CEPSTRA) mean += out[i];
    mean /= count;
    for (let i = k; i < out.length; i += CEPSTRA) out[i] -= mean;
  }
  return out;
}

/** What the model compares: `model.size` values for every 10 ms of the sound (16 kHz). */
export function featuresOf({ size, transform }: Model, sound: Int16Array): Float32Array {
  const single = cepstra(sound);
  const count = single.length / CEPSTRA;
  const columns = transform.length / size;
  const out = new Float32Array(count * size);
  const around = new Float32Array(columns);
  for (let t = 0; t < count; t++) {
    for (let c = -BESIDE; c <= BESIDE; c++) {
      const from = Math.min(count - 1, Math.max(0, t + c)) * CEPSTRA;
      around.set(single.subarray(from, from + CEPSTRA), (c + BESIDE) * CEPSTRA);
    }
    for (let row = 0; row < size; row++) {
      let sum = 0;
      for (let i = 0, at = row * columns; i < columns; i++, at++) sum += transform[at] * around[i];
      out[t * size + row] = sum;
    }
  }
  return out;
}
