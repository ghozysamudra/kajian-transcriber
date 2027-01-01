import type { Frame } from "../export/ass.ts";
import type { Canvas2D } from "../export/draw.ts";
import { lineOf } from "./background.ts";

/** A color that fades away, so that subtitles in front of it are easy to read whatever is behind it. */
export interface Shade {
  /** Where it's strongest: at a side of the frame, or in its middle. `all`: it's the same everywhere. */
  from: "bottom" | "top" | "left" | "right" | "middle" | "all";
  color: string;
  /** How much of the frame it takes up before nothing is left of it, from 0 to 1. */
  reach: number;
}

/** Which way it fades, as the angle of a gradient in CSS (°). */
const ANGLES: Record<Shade["from"], number> = { bottom: 0, top: 180, left: 90, right: 270, middle: 180, all: 180 };
export const SHADE_SIDES = Object.keys(ANGLES) as Shade["from"][];

const STEPS = 12;

/**
 * How much of the color is left along the way. It fades slowly at both ends: where an even gradient stops, the eye sees a
 * line. Only its opacity changes, so that a canvas mixes it as CSS does.
 */
export function shadeStops({ from, color, reach }: Shade): (readonly [at: number, color: string])[] {
  const fade = Array.from({ length: STEPS + 1 }, (_, i) => {
    const t = i / STEPS;
    const left = from === "all" ? 1 : 1 - t * t * (3 - 2 * t);
    return [t * reach, `${color}${Math.round(left * 255).toString(16).padStart(2, "0")}`] as const;
  });
  if (from !== "middle") return fade;
  const half = (side: 1 | -1) => fade.map(([at, color]) => [0.5 + (side * at) / 2, color] as const);
  return [...half(-1).reverse(), ...half(1).slice(1)];
}

/** As the `background` of an element. */
export const shadeCss = (shade: Shade) =>
  `linear-gradient(${ANGLES[shade.from]}deg, ${shadeStops(shade)
    .map(([at, color]) => `${color} ${at * 100}%`)
    .join(", ")})`;

/** Draws it over a frame. */
export function paintShade(ctx: Canvas2D, shade: Shade, frame: Frame) {
  const gradient = ctx.createLinearGradient(...lineOf(ANGLES[shade.from], frame));
  for (const [at, color] of shadeStops(shade)) gradient.addColorStop(at, color);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, frame.width, frame.height);
}
