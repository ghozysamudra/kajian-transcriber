// What a field for a number makes of what is typed in it, and how far its buttons, its keys and dragging its name go.

/** The numbers a field can hold. */
export interface Scale {
  min: number;
  max: number;
  /** What the buttons and the arrow keys change it by. */
  step: number;
  /** All of them are multiples of this. None: of `step`. */
  fine?: number;
}

const NUMBER = String.raw`\s*(?:\d+\.?\d*|\.\d+)\s*`;
const TERM = String.raw`${NUMBER}(?:[*/]\s*[-+]?${NUMBER})*`;
const SUM = new RegExp(String.raw`^\s*[-+]?${TERM}(?:[-+]${TERM})*$`);
const TERMS = new RegExp(`[-+]?${TERM}`, "g");

/** "8*3/2" → 12 */
const product = (term: string) =>
  term.split(/(?=[*/])/).reduce((n, part) => (part[0] === "*" ? n * Number(part.slice(1)) : part[0] === "/" ? n / Number(part.slice(1)) : Number(part)), 0);

/**
 * Reads a number as people type it: with a comma or a point, with its unit or without, or as a sum, such as "58 + 6" or
 * "1080/4". null: it isn't one.
 */
export function readNumber(text: string): number | null {
  const sum = text
    .replace(/,/g, ".")
    .replace(/[−–]/g, "-")
    .replace(/[÷:]/g, "/")
    .replace(/(\d\s*)[x×](?=\s*\d)/gi, "$1*")
    // Its unit. What is on both sides of it isn't one number.
    .replace(/[\p{L}%°]+/gu, " ");
  if (!SUM.test(sum)) return null;
  const n = (sum.replace(/\s/g, "").match(TERMS) ?? []).reduce((all, term) => all + product(term), 0);
  return Number.isFinite(n) ? n : null;
}

/** Without what is left over from reckoning: 0.1 + 0.2 is 0.3. */
const clean = (n: number) => Math.round(n * 1e6) / 1e6;
const limit = (n: number, { min, max }: Scale) => Math.min(max, Math.max(min, n));

/** The number of a field that is the closest to this one. */
export const nearest = (n: number, scale: Scale) => limit(clean(Math.round(n / (scale.fine ?? scale.step)) * (scale.fine ?? scale.step)), scale);

/** The next multiple of `by` above a number, or below it: 53 and 5 are 55. */
export function stepped(n: number, direction: 1 | -1, by: number, scale: Scale): number {
  const at = clean(n / by);
  return limit(clean((direction > 0 ? Math.floor(at) + 1 : Math.ceil(at) - 1) * by), scale);
}

/** What the arrow keys change a number by, with Shift and with Alt. */
export const stepOf = ({ step, fine = step }: Scale, { shiftKey = false, altKey = false }: { shiftKey?: boolean; altKey?: boolean } = {}) =>
  shiftKey ? Math.max(10 * fine, 2 * step) : altKey ? fine : step;

/** So far a name is dragged to go from one end of its numbers to the other (px), unless these are more. */
const LENGTH = 240;

/** What a number becomes when its name is dragged this far (px). */
export function scrubbed(from: number, dx: number, scale: Scale): number {
  const fine = scale.fine ?? scale.step;
  const apart = Math.max(1, LENGTH / ((scale.max - scale.min) / fine));
  return nearest(from + Math.round(dx / apart) * fine, scale);
}
