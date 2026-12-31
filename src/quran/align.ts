import { pairOf, WEIGHT } from "./corpus.ts";

// Letters that somebody heard next to letters of the Qur'an, starting where the two agree and going on in both
// directions for as long as they mostly do.

/** What it costs to leave out a letter, for every point that it counts. */
const GAP = 0.7;
/** The search ends where the score has fallen this far below its best: about two words of something else. */
const DROP = 6;

export interface Alignment {
  score: number;
  /** Letters that stand for each other, in order: a place in what was heard, and one in the Qur'an. */
  pairs: [number, number][];
}

const [DIAGONAL, UP, LEFT] = [1, 2, 3];

// The rows of the table, used again for every search: there are thousands of them.
let scores = new Float32Array(1024);
let last = new Float32Array(1024);
let moves = new Uint8Array(1 << 16);

/** Goes on from (`a0`, `b0`) in steps of `step`, up to but not including `aEnd` and `bEnd`. */
function extend(a: ArrayLike<number>, b: ArrayLike<number>, a0: number, b0: number, step: 1 | -1, aEnd: number, bEnd: number): Alignment {
  const rows = Math.max(0, (aEnd - a0) * step);
  // Nothing goes on for longer than this many letters without a counterpart.
  const columns = Math.min(Math.max(0, (bEnd - b0) * step), rows + Math.ceil((rows + DROP) / GAP) + 16);
  if (last.length < columns + 2) [scores, last] = [new Float32Array(2 * columns), new Float32Array(2 * columns)];
  let [best, bestRow, bestColumn] = [0, 0, 0];
  // Only the columns from `low` to `high` of a row are worth going on from.
  let [low, high] = [0, 0];
  /** Where the moves of each row are kept, less its first column. */
  const kept: number[] = [];
  let used = 0;
  const room = (count: number) => {
    if (used + count <= moves.length) return;
    const more = new Uint8Array(2 * (used + count));
    more.set(moves);
    moves = more;
  };

  room(columns + 1);
  kept.push(0);
  last[0] = 0;
  moves[used++] = 0;
  while (high < columns) {
    const score = last[high] - GAP * WEIGHT[b[b0 + high * step]];
    if (score < -DROP) break;
    last[++high] = score;
    moves[used++] = LEFT;
  }
  for (let row = 1; row <= rows; row++) {
    const letter = a[a0 + (row - 1) * step];
    const skip = GAP * WEIGHT[letter];
    room(columns - low + 1);
    kept.push(used - low);
    let [first, end] = [-1, -1];
    let beside = -Infinity;
    for (let column = low; column <= columns; column++) {
      let score = -Infinity;
      let move = DIAGONAL;
      if (column > 0) {
        const other = b[b0 + (column - 1) * step];
        if (column > low && column - 1 <= high) score = last[column - 1] + pairOf(letter, other);
        const left = beside - GAP * WEIGHT[other];
        if (left > score) [score, move] = [left, LEFT];
      }
      if (column <= high && last[column] - skip > score) [score, move] = [last[column] - skip, UP];
      if (score < best - DROP) score = -Infinity;
      scores[column] = beside = score;
      moves[used++] = move;
      if (score > -Infinity) {
        if (first < 0) first = column;
        end = column;
        if (score > best) [best, bestRow, bestColumn] = [score, row, column];
      } else if (column > high) break;
    }
    if (first < 0) break;
    [last, scores] = [scores, last];
    [low, high] = [first, end];
  }

  const pairs: [number, number][] = [];
  for (let [row, column] = [bestRow, bestColumn]; row > 0 || column > 0; ) {
    const move = moves[kept[row] + column];
    if (move === DIAGONAL) pairs.push([a0 + (row - 1) * step, b0 + (column - 1) * step]);
    if (move !== LEFT) row--;
    if (move !== UP) column--;
  }
  return { score: best, pairs: step === 1 ? pairs.reverse() : pairs };
}

/** The best alignment of `a` and `b` through a place where they agree, within b[bStart..bEnd). */
export function alignThrough(a: ArrayLike<number>, b: ArrayLike<number>, at: number, there: number, bStart: number, bEnd: number): Alignment {
  const after = extend(a, b, at, there, 1, a.length, bEnd);
  const before = extend(a, b, at - 1, there - 1, -1, -1, bStart - 1);
  return { score: before.score + after.score, pairs: [...before.pairs, ...after.pairs] };
}
