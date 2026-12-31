import { describe, expect, test } from "vitest";
import {
  COMPACT_BOTTOM_RESERVE,
  DEFAULT_RIGHT,
  MIN_CENTER,
  MIN_COMPACT_STAGE,
  MIN_LEFT,
  MIN_RIGHT,
  resolveCompactStage,
  resolveDesktopPanes,
} from "./resize.ts";

describe("resizable workspace panes", () => {
  test("desktop defaults match proportional 1fr / 1.5fr / 20rem split", () => {
    const r = resolveDesktopPanes(1442, { left: null, right: null });
    expect(r.right).toBe(DEFAULT_RIGHT);
    expect(r.left).toBe(Math.round((1440 - DEFAULT_RIGHT) * 0.4));
    expect(1440 - r.left - r.right).toBeGreaterThanOrEqual(MIN_CENTER);
  });

  test("desktop preferred widths are respected when space permits", () => {
    const r = resolveDesktopPanes(1602, { left: 520, right: 400 });
    expect(r.left).toBe(520);
    expect(r.right).toBe(400);
    expect(r.leftMax).toBe(1600 - 400 - MIN_CENTER);
    expect(r.rightMax).toBe(1600 - 520 - MIN_CENTER);
  });

  test("desktop panels shrink proportionally when the window narrows while protecting center minimum", () => {
    const r = resolveDesktopPanes(1122, { left: 700, right: 500 });
    expect(r.left).toBeGreaterThanOrEqual(MIN_LEFT);
    expect(r.right).toBeGreaterThanOrEqual(MIN_RIGHT);
    expect(1120 - r.left - r.right).toBeGreaterThanOrEqual(MIN_CENTER);
    expect(r.left).toBeLessThan(700);
    expect(r.right).toBeLessThan(500);
  });

  test("desktop minimums are never violated even on tight widths", () => {
    const r = resolveDesktopPanes(900, { left: 100, right: 100 });
    expect(r.left).toBe(MIN_LEFT);
    expect(r.right).toBe(MIN_RIGHT);
  });

  test("compact stage height clamps cleanly to container height and supports reset", () => {
    expect(resolveCompactStage(800, null)).toEqual({
      height: null,
      min: MIN_COMPACT_STAGE,
      max: 800 - COMPACT_BOTTOM_RESERVE,
    });
    expect(resolveCompactStage(800, 50).height).toBe(MIN_COMPACT_STAGE);
    expect(resolveCompactStage(800, 900).height).toBe(800 - COMPACT_BOTTOM_RESERVE);
    expect(resolveCompactStage(800, 320).height).toBe(320);
  });
});
