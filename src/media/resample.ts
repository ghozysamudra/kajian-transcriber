/** Zero crossings of the low-pass filter on each side. */
const ZEROS = 12;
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
  /** Input still needed; its first sample is number `offset` of the padded input. */
  private rest: Float32Array;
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
    for (let p = 0; p < phases; p++) {
      const row = this.filter.subarray(p * this.taps, (p + 1) * this.taps);
      let sum = 0;
      for (let k = 0; k < this.taps; k++) {
        const t = k - this.half + 1 - p / phases;
        const sinc = t === 0 ? 1 : Math.sin(Math.PI * cutoff * t) / (Math.PI * cutoff * t);
        const window = Math.abs(t) >= this.half ? 0 : bessel(8 * Math.sqrt(1 - (t / this.half) ** 2)) / bessel(8);
        row[k] = sinc * window;
        sum += row[k];
      }
      for (let k = 0; k < this.taps; k++) row[k] /= sum;
    }
    this.rest = new Float32Array(this.half - 1);
    this.offset = 1 - this.half;
  }

  push(input: Float32Array): Float32Array {
    if (this.phases === this.step) return input;
    const { phases, step, half, taps, filter } = this;
    const data = new Float32Array(this.rest.length + input.length);
    data.set(this.rest);
    data.set(input, this.rest.length);
    const end = this.offset + data.length;

    const out = new Float32Array(Math.max(0, Math.ceil(((end - half) * phases) / step) - this.next + 1));
    let n = 0;
    for (; ; n++, this.next++) {
      const at = this.next * step;
      const whole = Math.floor(at / phases);
      if (whole + half >= end) break;
      const row = (at - whole * phases) * taps;
      const first = whole - half + 1 - this.offset;
      let sum = 0;
      for (let k = 0; k < taps; k++) sum += data[first + k] * filter[row + k];
      out[n] = sum;
    }
    const keep = Math.max(this.offset, Math.floor((this.next * step) / phases) - half + 1);
    this.rest = data.slice(keep - this.offset);
    this.offset = keep;
    return out.subarray(0, n);
  }

  /** The last samples, which were still waiting for what comes after them. */
  finish(): Float32Array {
    return this.phases === this.step ? new Float32Array(0) : this.push(new Float32Array(this.half));
  }
}
