import { cn } from "@cloudflare/kumo";
import { type KeyboardEvent, type PointerEvent, useEffect, useRef, useState } from "react";

export interface SplitHandleProps {
  /** "vertical" separates left/right columns (dragged horizontally); "horizontal" separates top/bottom rows (dragged vertically). */
  orientation: "vertical" | "horizontal";
  /** Accessible name describing which panel this splitter resizes. */
  label: string;
  /** Accessible description/hint (e.g. double-click or Enter to reset). */
  hint: string;
  /** ID of the primary controlled pane. */
  controls?: string;
  /** Current size in pixels, for ARIA valuenow/valuetext. */
  value: number;
  min: number;
  max: number;
  /** Direction multiplier for drag/arrow delta: 1 for left/top edge growing right/down, -1 for right edge growing left. */
  sign?: 1 | -1;
  /** Called continuously during drag or keyboard adjustment with the new clamped pixel value. */
  onChange: (next: number) => void;
  /** Called when a drag or keyboard resize finishes so preferences can be persisted. */
  onCommit?: (final: number) => void;
  /** Resets the controlled section to its default size (triggered by double-click or Enter). */
  onReset: () => void;
  className?: string;
}

const KEY_STEP = 16;
const KEY_STEP_LARGE = 48;

/**
 * Accessible window splitter (WAI-ARIA `role="separator"`) with pointer capture, keyboard resizing, double-click/Enter
 * reset, and scoped `touch-action` so orthogonal page scrolling continues to work on touch screens.
 */
export function SplitHandle({
  orientation,
  label,
  hint,
  controls,
  value,
  min,
  max,
  sign = 1,
  onChange,
  onCommit,
  onReset,
  className,
}: SplitHandleProps) {
  const vertical = orientation === "vertical";
  const [dragging, setDragging] = useState(false);
  const drag = useRef<{ startPos: number; startValue: number; latest: number; rtlFlip: number } | null>(null);

  useEffect(() => {
    return () => {
      if (drag.current) {
        drag.current = null;
        delete document.documentElement.dataset.resizing;
      }
    };
  }, []);

  const clampValue = (v: number) => Math.round(Math.min(max, Math.max(min, v)));

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !e.isPrimary) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    const rtlFlip = vertical && getComputedStyle(e.currentTarget).direction === "rtl" ? -1 : 1;
    drag.current = {
      startPos: vertical ? e.clientX : e.clientY,
      startValue: value,
      latest: value,
      rtlFlip,
    };
    setDragging(true);
    document.documentElement.dataset.resizing = orientation;
  };

  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const state = drag.current;
    if (!state) return;
    const delta = ((vertical ? e.clientX : e.clientY) - state.startPos) * sign * state.rtlFlip;
    const next = clampValue(state.startValue + delta);
    if (next !== state.latest) {
      state.latest = next;
      onChange(next);
    }
  };

  const endDrag = (e: PointerEvent<HTMLDivElement>) => {
    const state = drag.current;
    if (!state) return;
    drag.current = null;
    setDragging(false);
    delete document.documentElement.dataset.resizing;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    onCommit?.(state.latest);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? KEY_STEP_LARGE : KEY_STEP;
    const rtlFlip = vertical && getComputedStyle(e.currentTarget).direction === "rtl" ? -1 : 1;
    let next: number | null = null;

    if (vertical) {
      if (e.key === "ArrowLeft") next = clampValue(value - step * sign * rtlFlip);
      else if (e.key === "ArrowRight") next = clampValue(value + step * sign * rtlFlip);
    } else {
      if (e.key === "ArrowUp") next = clampValue(value - step * sign);
      else if (e.key === "ArrowDown") next = clampValue(value + step * sign);
    }

    if (e.key === "Home") next = min;
    else if (e.key === "End") next = max;
    else if (e.key === "Enter") {
      e.preventDefault();
      e.stopPropagation();
      onReset();
      return;
    }

    if (next === null) return;
    e.preventDefault();
    e.stopPropagation();
    onChange(next);
    onCommit?.(next);
  };

  const pct = max > min ? Math.round(((value - min) / (max - min)) * 100) : 50;

  return (
    <div
      role="separator"
      tabIndex={0}
      aria-orientation={orientation}
      aria-label={label}
      aria-description={hint}
      aria-controls={controls}
      aria-valuenow={pct}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuetext={`${Math.round(value)} px`}
      data-dragging={dragging || undefined}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onDoubleClick={onReset}
      onKeyDown={onKeyDown}
      className={cn(
        "split-handle group relative z-10 select-none bg-kumo-hairline focus-visible:z-20 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-kumo-focus",
        vertical ? "h-full w-px cursor-col-resize touch-pan-y" : "h-px w-full cursor-row-resize touch-pan-x",
        className,
      )}
    >
      {/* Expanded invisible hit target so grabbing the 1px hairline is effortless on mouse and touch. */}
      <span
        aria-hidden="true"
        className={cn(
          "absolute",
          vertical ? "inset-y-0 -inset-x-1.5 pointer-coarse:-inset-x-3" : "inset-x-0 -inset-y-1.5 pointer-coarse:-inset-y-3",
        )}
      />
      {/* Visible active indicator bar on hover, keyboard focus, or active drag. */}
      <span
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute rounded-full transition-colors duration-150",
          vertical ? "inset-y-0 left-1/2 w-[3px] -translate-x-1/2" : "inset-x-0 top-1/2 h-[3px] -translate-y-1/2",
          dragging
            ? "bg-kumo-brand"
            : "bg-transparent group-hover:bg-kumo-brand/55 group-focus-visible:bg-kumo-brand",
        )}
      />
      {/* Subtle centered grip pill that appears on hover, focus, or drag. */}
      <span
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full transition-opacity duration-150",
          vertical ? "h-8 w-1" : "h-1 w-8",
          dragging
            ? "bg-kumo-brand opacity-100"
            : "bg-kumo-brand/80 opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100",
        )}
      />
    </div>
  );
}
