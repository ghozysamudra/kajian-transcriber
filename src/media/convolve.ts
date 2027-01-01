/** Splits a sound of complex numbers into its frequencies, and puts it together again. Its length is a power of four. */
export class Fourier {
  private readonly length: number;
  private readonly cos: Float64Array;
  private readonly sin: Float64Array;
  /** Where each number goes first: its place, with the digits to the base of four the other way round. */
  private readonly places: Uint32Array;

  constructor(length: number) {
    this.length = length;
    this.cos = Float64Array.from({ length }, (_, i) => Math.cos((2 * Math.PI * i) / length));
    this.sin = Float64Array.from({ length }, (_, i) => Math.sin((2 * Math.PI * i) / length));
    this.places = new Uint32Array(length);
    for (let i = 1; i < length; i++) this.places[i] = (this.places[i >> 2] >> 2) + (i & 3) * (length >> 2);
  }

  /** In place. */
  split(re: Float64Array, im: Float64Array) {
    const { length, cos, sin, places } = this;
    for (let i = 0; i < length; i++) {
      const j = places[i];
      if (j <= i) continue;
      const x = re[i];
      const y = im[i];
      re[i] = re[j];
      im[i] = im[j];
      re[j] = x;
      im[j] = y;
    }
    for (let quarter = 1; quarter < length; quarter *= 4) {
      const step = length / (4 * quarter);
      for (let start = 0; start < length; start += 4 * quarter) {
        for (let a = start, k = 0; a < start + quarter; a++, k += step) {
          const b = a + quarter;
          const c = b + quarter;
          const d = c + quarter;
          const bx = re[b] * cos[k] + im[b] * sin[k];
          const by = im[b] * cos[k] - re[b] * sin[k];
          const cx = re[c] * cos[2 * k] + im[c] * sin[2 * k];
          const cy = im[c] * cos[2 * k] - re[c] * sin[2 * k];
          const dx = re[d] * cos[3 * k] + im[d] * sin[3 * k];
          const dy = im[d] * cos[3 * k] - re[d] * sin[3 * k];
          const sumX = re[a] + cx;
          const sumY = im[a] + cy;
          const apartX = re[a] - cx;
          const apartY = im[a] - cy;
          re[a] = sumX + bx + dx;
          im[a] = sumY + by + dy;
          re[b] = apartX + by - dy;
          im[b] = apartY - bx + dx;
          re[c] = sumX - bx - dx;
          im[c] = sumY - by - dy;
          re[d] = apartX - by + dy;
          im[d] = apartY + bx - dx;
        }
      }
    }
  }

  /** In place. */
  join(re: Float64Array, im: Float64Array) {
    // It's the same the other way round, with both halves of every number in each other's place.
    this.split(im, re);
    for (let i = 0; i < this.length; i++) {
      re[i] /= this.length;
      im[i] /= this.length;
    }
  }
}

type Spectrum = readonly [re: Float64Array, im: Float64Array];

/**
 * Gives a sound the answer of a room, one block after the other, as the `ConvolverNode` of a browser does. The answer is cut
 * into pieces as long as a block: what is heard in a block is all of them together, each for the one that was so long before.
 */
export class Convolver {
  private readonly block: number;
  private readonly fourier: Fourier;
  /** The pieces of the answer. Both ears are in one sound of complex numbers, which takes half the work. */
  private readonly pieces: Spectrum[];
  /** As many blocks of the sound, each with the one before it. The newest is at `at`, and the older ones come after it. */
  private readonly past: Spectrum[];
  private at = 0;
  private readonly last: Float64Array;
  private readonly heard: Spectrum;

  /** `block`: twice that is a power of four. */
  constructor([left, right]: readonly [left: Float32Array, right: Float32Array], block: number) {
    this.block = block;
    this.fourier = new Fourier(2 * block);
    const empty = (): Spectrum => [new Float64Array(2 * block), new Float64Array(2 * block)];
    this.pieces = Array.from({ length: Math.ceil(left.length / block) }, (_, i) => {
      const piece = empty();
      piece[0].set(left.subarray(i * block, (i + 1) * block));
      piece[1].set(right.subarray(i * block, (i + 1) * block));
      this.fourier.split(...piece);
      return piece;
    });
    this.past = this.pieces.map(empty);
    this.last = new Float64Array(block);
    this.heard = empty();
  }

  /** What both ears hear while this is said, of this and of all that was said before. Only the last block may be shorter. What is returned holds until the next one. */
  next(sound: Float32Array): readonly [left: Float64Array, right: Float64Array] {
    const { block, fourier, pieces, past, last } = this;
    this.at = (this.at + past.length - 1) % past.length;
    const [re, im] = past[this.at];
    re.set(last);
    re.fill(0, block);
    re.set(sound, block);
    im.fill(0);
    last.set(re.subarray(block));
    fourier.split(re, im);

    const [left, right] = this.heard;
    left.fill(0);
    right.fill(0);
    for (const [i, [pieceRe, pieceIm]] of pieces.entries()) {
      const [pastRe, pastIm] = past[(this.at + i) % past.length];
      for (let k = 0; k < left.length; k++) {
        left[k] += pastRe[k] * pieceRe[k] - pastIm[k] * pieceIm[k];
        right[k] += pastRe[k] * pieceIm[k] + pastIm[k] * pieceRe[k];
      }
    }
    fourier.join(left, right);
    return [left.subarray(block), right.subarray(block)];
  }
}
