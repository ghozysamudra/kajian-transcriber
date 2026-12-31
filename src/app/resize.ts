// Layout clamping and persistence for resizable Workspace sections.

export interface PaneSizes {
  /** Preferred desktop left panel width (px); null uses the proportional default. */
  left: number | null;
  /** Preferred desktop right panel width (px); null uses the default (20rem / 320px). */
  right: number | null;
  /** Preferred compact-mode preview stage height (px); null uses CSS default (36dvh). */
  compactStage: number | null;
}

export const DEFAULT_PANE_SIZES: PaneSizes = { left: null, right: null, compactStage: null };

export const MIN_LEFT = 260;
export const MIN_CENTER = 340;
export const MIN_RIGHT = 280;
export const DEFAULT_RIGHT = 320;
export const MIN_COMPACT_STAGE = 110;
export const COMPACT_BOTTOM_RESERVE = 260;

const STORAGE_KEY = "kajian-panes";

const finite = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) && v > 0 ? Math.round(v) : null);

export function loadPaneSizes(): PaneSizes {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}") as Partial<PaneSizes>;
    return {
      left: finite(raw.left),
      right: finite(raw.right),
      compactStage: finite(raw.compactStage),
    };
  } catch {
    return { ...DEFAULT_PANE_SIZES };
  }
}

export function savePaneSizes(sizes: PaneSizes): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(sizes));
  } catch {
    // private windows may refuse; sizes still persist for the current session
  }
}

export interface ResolvedDesktopPanes {
  left: number;
  right: number;
  leftMin: number;
  leftMax: number;
  rightMin: number;
  rightMax: number;
}

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), Math.max(min, max));

/**
 * Resolves effective desktop left & right widths (px) inside `containerWidth`, preserving preferred widths when space
 * permits and shrinking gracefully without crushing the center preview when the window narrows.
 */
export function resolveDesktopPanes(
  containerWidth: number,
  preferred: Pick<PaneSizes, "left" | "right">,
): ResolvedDesktopPanes {
  // Account for two 1px splitter tracks.
  const usable = Math.max(MIN_LEFT + MIN_CENTER + MIN_RIGHT, containerWidth - 2);
  const defaultRight = DEFAULT_RIGHT;
  const defaultLeft = Math.max(MIN_LEFT, Math.round((usable - defaultRight) * 0.4));

  let left = Math.max(MIN_LEFT, preferred.left ?? defaultLeft);
  let right = Math.max(MIN_RIGHT, preferred.right ?? defaultRight);

  const availableSides = Math.max(MIN_LEFT + MIN_RIGHT, usable - MIN_CENTER);
  const overflow = left + right - availableSides;
  if (overflow > 0) {
    // Shrink both sides proportionally above their minimums so neither panel gets disproportionately crushed.
    const leftFlex = Math.max(0, left - MIN_LEFT);
    const rightFlex = Math.max(0, right - MIN_RIGHT);
    const totalFlex = leftFlex + rightFlex;
    if (totalFlex > 0) {
      const cutLeft = Math.round((overflow * leftFlex) / totalFlex);
      const cutRight = overflow - cutLeft;
      left = Math.max(MIN_LEFT, left - cutLeft);
      right = Math.max(MIN_RIGHT, right - cutRight);
    } else {
      left = MIN_LEFT;
      right = MIN_RIGHT;
    }
  }

  const leftMax = Math.max(MIN_LEFT, usable - right - MIN_CENTER);
  const rightMax = Math.max(MIN_RIGHT, usable - left - MIN_CENTER);

  return {
    left: clamp(Math.round(left), MIN_LEFT, leftMax),
    right: clamp(Math.round(right), MIN_RIGHT, rightMax),
    leftMin: MIN_LEFT,
    leftMax,
    rightMin: MIN_RIGHT,
    rightMax,
  };
}

/** Resolves effective compact-mode stage height bounds for a container height (px). */
export function resolveCompactStage(containerHeight: number, preferred: number | null): {
  height: number | null;
  min: number;
  max: number;
} {
  const max = Math.max(MIN_COMPACT_STAGE, Math.round(containerHeight - COMPACT_BOTTOM_RESERVE));
  const height = preferred === null ? null : clamp(Math.round(preferred), MIN_COMPACT_STAGE, max);
  return { height, min: MIN_COMPACT_STAGE, max };
}
