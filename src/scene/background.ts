import type { Frame } from "../export/ass.ts";
import type { Canvas2D } from "../export/draw.ts";

/** What is behind all layers: one color, or a gradient. */
export interface Background {
  kind: "solid" | "linear" | "radial";
  /** The only color, or the first of a gradient. */
  color: string;
  /** In the middle of a gradient; null: there are only two. */
  middle: string | null;
  /** The last of a gradient. */
  end: string;
  /** Where a linear gradient goes: 0 is up, 90 to the right (°). */
  angle: number;
}

export const PLAIN: Background = { kind: "solid", color: "#0c0c0c", middle: null, end: "#14532d", angle: 180 };

type Look = Partial<Background> & Pick<Background, "kind" | "color">;

/** Dark enough for white subtitles, except the last two. */
export const BACKGROUNDS: readonly { name: string; look: Look }[] = [
  { name: "Black", look: { kind: "solid", color: PLAIN.color } },
  { name: "Navy", look: { kind: "solid", color: "#14213d" } },
  { name: "Forest", look: { kind: "solid", color: "#12372a" } },
  { name: "Maroon", look: { kind: "solid", color: "#4a1420" } },
  { name: "Night", look: { kind: "linear", color: "#050b1f", end: "#27407f", angle: 180 } },
  { name: "Emerald", look: { kind: "linear", color: "#03261f", end: "#128a62", angle: 145 } },
  { name: "Dusk", look: { kind: "linear", color: "#1b1440", middle: "#7a2f5d", end: "#e0813f", angle: 180 } },
  { name: "Ocean", look: { kind: "linear", color: "#06283d", end: "#1f8a9e", angle: 145 } },
  { name: "Lantern", look: { kind: "radial", color: "#8a5a1c", end: "#1c0f05" } },
  { name: "Amethyst", look: { kind: "radial", color: "#55358f", end: "#120a26" } },
  { name: "Paper", look: { kind: "solid", color: "#f4eddd" } },
  { name: "Dawn", look: { kind: "linear", color: "#f9e3c4", end: "#a9c8e8", angle: 0 } },
];

/** Whether a background still looks like one of these. */
export const matchesLook = (background: Background, look: Look) => {
  const all: Background = { ...background, middle: null, ...look };
  const isSame = (key: keyof Background) => background[key] === all[key];
  return isSame("kind") && isSame("color") && (look.kind === "solid" || (isSame("middle") && isSame("end") && (look.kind === "radial" || isSame("angle"))));
};

type Triple = [number, number, number];

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toGamma = (c: number) => (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055);

/** A color in Oklab, where a step is as large to the eye wherever it's made. */
function toOklab(hex: string): Triple {
  const [r, g, b] = [1, 3, 5].map((i) => toLinear(Number.parseInt(hex.slice(i, i + 2), 16) / 255));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}

function toHex([L, a, b]: Triple): string {
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3;
  const m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3;
  const s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const rgb = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
  return `#${rgb.map((c) => Math.round(Math.min(1, Math.max(0, toGamma(Math.max(0, c)))) * 255).toString(16).padStart(2, "0")).join("")}`;
}

/** Steps from one color of a gradient to the next. */
const STEPS = 12;

/**
 * The colors of a gradient, evenly spaced. A canvas mixes them in sRGB, where the middle of two colors can be dull or too
 * dark. With many that are mixed better, it looks as smooth, and the same in the preview as in a saved video.
 */
export function stopsOf({ kind, color, middle, end }: Background): string[] {
  if (kind === "solid") return [color];
  const colors = (middle ? [color, middle, end] : [color, end]).map(toOklab);
  const between = colors.slice(1).flatMap((to, i) =>
    Array.from({ length: STEPS }, (_, k) => toHex(to.map((c, j) => colors[i][j] + ((c - colors[i][j]) * (k + 1)) / STEPS) as Triple)),
  );
  return [color, ...between];
}

/** As the `background` of an element. */
export function cssOf(background: Background): string {
  const stops = stopsOf(background).join(", ");
  if (background.kind === "solid") return stops;
  return background.kind === "linear" ? `linear-gradient(${background.angle}deg, ${stops})` : `radial-gradient(circle farthest-corner, ${stops})`;
}

/** Where a linear gradient starts and ends, as in CSS: the corners it goes to get just the first and the last color. */
export function lineOf(angle: number, { width, height }: Frame): [x0: number, y0: number, x1: number, y1: number] {
  const turn = (angle * Math.PI) / 180;
  const [dx, dy] = [Math.sin(turn), -Math.cos(turn)];
  const half = (Math.abs(width * dx) + Math.abs(height * dy)) / 2;
  return [width / 2 - dx * half, height / 2 - dy * half, width / 2 + dx * half, height / 2 + dy * half];
}

/** Fills a frame with it. */
export function paintBackground(ctx: Canvas2D, background: Background, frame: Frame) {
  const { width, height } = frame;
  const stops = stopsOf(background);
  if (stops.length === 1) {
    ctx.fillStyle = stops[0];
  } else {
    const [x, y] = [width / 2, height / 2];
    const gradient = background.kind === "linear" ? ctx.createLinearGradient(...lineOf(background.angle, frame)) : ctx.createRadialGradient(x, y, 0, x, y, Math.hypot(x, y));
    stops.forEach((color, i) => gradient.addColorStop(i / (stops.length - 1), color));
    ctx.fillStyle = gradient;
  }
  ctx.fillRect(0, 0, width, height);
}
