// The acoustic model of mfa-quran-hafs, as scripts/build-aligner.mjs packs it: how every sound of a recitation sounds
// between two others, and by which sounds every word of the Qur'an is said.

/** A sound is a number, and so is a mixture: the Gaussians that stand for a part of a sound. */
interface Description {
  /** Values in what is compared with the mixtures, and in what is made into it. */
  size: number;
  spliced: number;
  silence: number;
  /** Stands for something else that is said. */
  other: number;
  kinds: { mixture: number; next: [state: number, probability: number][] }[][];
  kindOf: number[];
  /** Four numbers for each question: the place it is about, the set of sounds it asks for, and where to go on if so, if not. Below 0: a mixture. */
  tree: { start: number; nodes: number[]; sets: number[][] };
  /** The most common mixture of each sound of speech. */
  speech: number[];
  /** How many each mixture has. */
  gaussians: number[];
  /** How the bytes of each column are read: the lowest value, and the step between two. */
  means: [low: number, step: number][];
  logs: [low: number, step: number][];
  letters: number;
  words: string;
}

export interface State {
  /** Which part of its sound it is, for `mixtureOf`. */
  part: number;
  /** Where it goes on, and the logarithm of how likely that is; the number of states: the sound ends. */
  next: [state: number, cost: number][];
}

export interface Model {
  size: number;
  silence: number;
  other: number;
  /** The most common mixture of each sound of speech: the best of them tells how well a moment fits any speech. */
  speech: number[];
  /** Turns the cepstra of seven moments into what is compared: `size` rows. */
  transform: Float32Array;
  statesOf(sound: number): State[];
  mixtureOf(left: number, sound: number, right: number, part: number): number;
  /** Where the Gaussians of each mixture start; one more than there are mixtures. */
  starts: Uint32Array;
  /** For each Gaussian: how well it fits at best, and for each value the middle, and what the square of the distance from there costs. */
  peaks: Float32Array;
  means: Float32Array;
  slopes: Float32Array;
  /** The ways in which a word is said, each as a list of sounds. */
  waysOf(word: string): number[][] | undefined;
}

export function readModel(bytes: Uint8Array<ArrayBuffer>): Model {
  const length = new DataView(bytes.buffer, bytes.byteOffset).getUint32(0, true);
  const d: Description = JSON.parse(new TextDecoder().decode(bytes.subarray(4, 4 + length)));
  const { size, spliced, kinds, kindOf, tree } = d;
  let at = 4 + length;
  const take = (count: number) => bytes.subarray(at, (at += count));
  const transform = new Float32Array(take(4 * size * spliced).slice().buffer);

  const starts = new Uint32Array(d.gaussians.length + 1);
  d.gaussians.forEach((count, i) => (starts[i + 1] = starts[i] + count));
  const count = starts[starts.length - 1];
  const peaks = Float32Array.from(take(count), (weight) => -weight / 32 - (size / 2) * Math.log(2 * Math.PI));
  /** Unpacks what is kept column by column. */
  const read = (columns: Description["means"], each: (value: number, at: number, gaussian: number) => void) => {
    columns.forEach(([low, step], column) => {
      take(count).forEach((v, i) => each(low + v * step, i * size + column, i));
    });
  };
  const [means, slopes] = [new Float32Array(count * size), new Float32Array(count * size)];
  read(d.means, (mean, at) => (means[at] = mean));
  read(d.logs, (log, at, gaussian) => {
    peaks[gaussian] += 0.5 * log;
    slopes[at] = 0.5 * Math.exp(log);
  });

  const states = kinds.map((kind) =>
    kind.slice(0, -1).map(({ mixture, next }): State => ({ part: mixture, next: next.map(([to, p]) => [to, Math.log(p)]) })),
  );
  const sets = tree.sets.map((set) => new Set(set));
  const known = new Map<number, number>();
  const words = new Map(d.words.split("\n").map((line) => line.split("\t") as [string, string]));

  return {
    size,
    silence: d.silence,
    other: d.other,
    speech: d.speech,
    transform,
    statesOf: (sound) => states[kindOf[sound]],
    mixtureOf(left, sound, right, part) {
      const id = ((left * 256 + sound) * 256 + right) * 8 + part;
      let node = known.get(id);
      if (node === undefined) {
        const asked = [left, sound, right];
        node = tree.start;
        while (node >= 0) {
          const [place, set, yes, no]: number[] = tree.nodes.slice(4 * node, 4 * node + 4);
          // Place -1 is the part.
          node = sets[set].has(place < 0 ? part : asked[place]) ? yes : no;
        }
        known.set(id, node);
      }
      return -1 - node;
    },
    starts,
    peaks,
    means,
    slopes,
    waysOf: (word) =>
      words
        .get(word.normalize("NFC"))
        ?.split(" ")
        .map((way) => Array.from(way, (letter) => letter.charCodeAt(0) - d.letters)),
  };
}
