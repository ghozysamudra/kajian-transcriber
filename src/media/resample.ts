/** Zero crossings of the low-pass filter on each side. */
const ZEROS = 8;
const MAX_PHASES = 1000;

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b));

/** Modified Bessel function of the first kind, for the Kaiser window. */
function bessel(x: number): number {
  let [sum, term] = [1, 1];
  for (let k = 1; term > 1e-9 * sum; k++) {
    term *= (x / (2 * k)) ** 2;
    sum += term;
  }
  return sum;
}

/** Changes the sample rate of mono audio that arrives in pieces (windowed sinc, polyphase). */
export class Resampler {
  /** Output sample n sits at input position n * step / phases. */
  private readonly phases: number;
  private readonly step: number;
  private readonly half: number;
  private readonly taps: number;
  private readonly filter: Float32Array;
  /** Reusable input buffer: [0..restLen) holds unread history, followed by the newly pushed chunk. */
  private buf: Float32Array;
  private restLen: number;
  /** Reusable output scratch buffer returned as a subarray view; copied by caller before the next push. */
  private out: Float32Array;
  private offset: number;
  private next = 0;

  constructor(from: number, to: number) {
    const common = gcd(from, to);
    let [phases, step] = [to / common, from / common];
    if (phases > MAX_PHASES) [phases, step] = [MAX_PHASES, Math.round((MAX_PHASES * from) / to)];
    this.phases = phases;
    this.step = step;

    // Cut off a little below the lower of the two Nyquist frequencies.
    const cutoff = Math.min(1, to / from) * 0.94;
    this.half = Math.ceil(ZEROS / cutoff);
    this.taps = 2 * this.half;
    this.filter = new Float32Array(phases * this.taps);
    const invBessel8 = 1 / bessel(8);
    for (let p = 0; p < phases; p++) {
      const row = this.filter.subarray(p * this.taps, (p + 1) * this.taps);
      let sum = 0;
      for (let k = 0; k < this.taps; k++) {
        const t = k - this.half + 1 - p / phases;
        const sinc = t === 0 ? 1 : Math.sin(Math.PI * cutoff * t) / (Math.PI * cutoff * t);
        const window = Math.abs(t) >= this.half ? 0 : bessel(8 * Math.sqrt(1 - (t / this.half) ** 2)) * invBessel8;
        row[k] = sinc * window;
        sum += row[k];
      }
      const invSum = 1 / sum;
      for (let k = 0; k < this.taps; k++) row[k] *= invSum;
    }
    this.restLen = this.half - 1;
    this.buf = new Float32Array(Math.max(4096, this.taps * 4));
    this.out = new Float32Array(2048);
    this.offset = 1 - this.half;
  }

  push(input: Float32Array): Float32Array {
    if (this.phases === this.step) return input;
    const { phases, step, half, taps, filter } = this;
    const totalLen = this.restLen + input.length;
    if (this.buf.length < totalLen) {
      const grown = new Float32Array(Math.max(totalLen, this.buf.length * 2));
      grown.set(this.buf.subarray(0, this.restLen));
      this.buf = grown;
    }
    const data = this.buf;
    data.set(input, this.restLen);
    const end = this.offset + totalLen;

    const needed = Math.max(0, Math.ceil(((end - half) * phases) / step) - this.next + 1);
    if (this.out.length < needed) {
      this.out = new Float32Array(Math.max(needed, this.out.length * 2));
    }
    const out = this.out;
    let n = 0;
    const offset = this.offset;
    if (phases === 1) {
      // Exact integer downsampling (e.g. 48/32/96 kHz -> 16 kHz): single symmetric phase, zero division/modulo.
      const center = half - 1;
      const symEnd = taps - 2;
      const centerWeight = filter[center];
      let whole = this.next * step;
      const limit = end - half;
      for (; whole < limit; n++, whole += step) {
        const first = whole - center - offset;
        let sum = data[first + center] * centerWeight;
        let k = 0;
        const unrolled = center - 3;
        for (; k < unrolled; k += 4) {
          sum +=
            (data[first + k] + data[first + symEnd - k]) * filter[k] +
            (data[first + k + 1] + data[first + symEnd - k - 1]) * filter[k + 1] +
            (data[first + k + 2] + data[first + symEnd - k - 2]) * filter[k + 2] +
            (data[first + k + 3] + data[first + symEnd - k - 3]) * filter[k + 3];
        }
        for (; k < center; k++) sum += (data[first + k] + data[first + symEnd - k]) * filter[k];
        out[n] = sum;
      }
      this.next += n;
    } else {
      for (; ; n++, this.next++) {
        const at = this.next * step;
        const whole = Math.floor(at / phases);
        if (whole + half >= end) break;
        const row = (at - whole * phases) * taps;
        const first = whole - half + 1 - offset;
        let sum = 0;
        let k = 0;
        const unrolled = taps - 3;
        for (; k < unrolled; k += 4) {
          sum +=
            data[first + k] * filter[row + k] +
            data[first + k + 1] * filter[row + k + 1] +
            data[first + k + 2] * filter[row + k + 2] +
            data[first + k + 3] * filter[row + k + 3];
        }
        for (; k < taps; k++) sum += data[first + k] * filter[row + k];
        out[n] = sum;
      }
    }
    const keep = Math.max(offset, Math.floor((this.next * step) / phases) - half + 1);
    const shift = keep - offset;
    const nextRest = totalLen - shift;
    if (shift > 0 && nextRest > 0) data.copyWithin(0, shift, totalLen);
    this.restLen = nextRest;
    this.offset = keep;
    return out.subarray(0, n);
  }

  /** The last samples, which were still waiting for what comes after them. */
  finish(): Float32Array {
    return this.phases === this.step ? new Float32Array(0) : this.push(new Float32Array(this.half));
  }
}
