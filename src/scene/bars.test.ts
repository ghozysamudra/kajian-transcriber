import { describe, expect, test } from "vitest";
import { inRows, movedBar } from "./bars.ts";

describe("bars of layers on the timeline", () => {
  const bar = (start: number, end: number) => ({ start, end });
  const about = ({ start, end }: { start: number; end: number }) => ({ start: expect.closeTo(start, 6), end: expect.closeTo(end, 6) });

  test("share a row when one comes after the other", () => {
    expect(inRows([bar(0, 5), bar(3, 8), bar(5, 9), bar(8, 10)])).toEqual([0, 1, 0, 1]);
    expect(inRows([bar(6, 9), bar(0, 7)])).toEqual([1, 0]);
    expect(inRows([])).toEqual([]);
  });

  test("keep their length when they are moved, and stay in the recording", () => {
    expect(movedBar(bar(2, 6), 0, 3, 40, [], 0.1)).toEqual(bar(5, 9));
    expect(movedBar(bar(2, 6), 0, -9, 40, [], 0.1)).toEqual(bar(0, 4));
    expect(movedBar(bar(2, 6), 0, 90, 40, [], 0.1)).toEqual(bar(36, 40));
  });

  test("end and start where something else does, if that is near", () => {
    expect(movedBar(bar(2, 6), 0, 2.95, 40, [5, 20], 0.1)).toEqual(about(bar(5, 9)));
    expect(movedBar(bar(2, 6), 0, 3.96, 40, [10], 0.1)).toEqual(about(bar(6, 10)));
    expect(movedBar(bar(2, 6), 1, 3.96, 40, [10], 0.1)).toEqual(about(bar(2, 10)));
    expect(movedBar(bar(2, 6), 1, 3.8, 40, [10], 0.1)).toEqual(about(bar(2, 9.8)));
    // The nearest one, also if it's there already.
    expect(movedBar(bar(2, 6), 0, 3, 40, [5, 5.05, 9.02], 0.1)).toEqual(about(bar(5, 9)));
    expect(movedBar(bar(2, 6), 0, 3, 40, [5.05, 8.98], 0.1)).toEqual(about(bar(4.98, 8.98)));
  });

  test("never end before they start", () => {
    expect(movedBar(bar(2, 6), -1, 9, 40, [], 0.1)).toEqual(bar(5.9, 6));
    expect(movedBar(bar(2, 6), 1, -9, 40, [], 0.1)).toEqual(bar(2, 2.1));
    expect(movedBar(bar(2, 6), -1, -9, 40, [], 0.1)).toEqual(bar(0, 6));
  });
});
