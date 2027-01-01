import { describe, expect, test } from "vitest";
import { movedBar } from "./bars.ts";

describe("bars of layers on the timeline", () => {
  const bar = (start: number, end: number) => ({ start, end });
  const all = bar(0, 40);
  const about = ({ start, end }: { start: number; end: number }) => ({ start: expect.closeTo(start, 6), end: expect.closeTo(end, 6) });

  test("keep their length when they are moved, and stay in the recording", () => {
    expect(movedBar(bar(2, 6), 0, 3, all, [], 0.1)).toEqual(bar(5, 9));
    expect(movedBar(bar(2, 6), 0, -9, all, [], 0.1)).toEqual(bar(0, 4));
    expect(movedBar(bar(2, 6), 0, 90, all, [], 0.1)).toEqual(bar(36, 40));
  });

  test("end and start where something else does, if that is near", () => {
    expect(movedBar(bar(2, 6), 0, 2.95, all, [5, 20], 0.1)).toEqual(about(bar(5, 9)));
    expect(movedBar(bar(2, 6), 0, 3.96, all, [10], 0.1)).toEqual(about(bar(6, 10)));
    expect(movedBar(bar(2, 6), 1, 3.96, all, [10], 0.1)).toEqual(about(bar(2, 10)));
    expect(movedBar(bar(2, 6), 1, 3.8, all, [10], 0.1)).toEqual(about(bar(2, 9.8)));
    // The nearest one, also if it's there already.
    expect(movedBar(bar(2, 6), 0, 3, all, [5, 5.05, 9.02], 0.1)).toEqual(about(bar(5, 9)));
    expect(movedBar(bar(2, 6), 0, 3, all, [5.05, 8.98], 0.1)).toEqual(about(bar(4.98, 8.98)));
  });

  test("are stretched only as far as there is room", () => {
    expect(movedBar(bar(8, 12), -1, -9, bar(5, 15), [], 0.1)).toEqual(bar(5, 12));
    expect(movedBar(bar(8, 12), 1, 9, bar(5, 15), [], 0.1)).toEqual(bar(8, 15));
    // Also if something else is near.
    expect(movedBar(bar(8, 12), 1, 2.98, bar(5, 15), [15.05], 0.1)).toEqual(bar(8, 15));
    // So little can be left of one where the recording is cut that it can't even be as long as others are at least.
    expect(movedBar(bar(8, 8.01), 1, -3, bar(5, 8.01), [], 0.1)).toEqual(bar(8, 8.01));
  });

  test("never end before they start", () => {
    expect(movedBar(bar(2, 6), -1, 9, all, [], 0.1)).toEqual(bar(5.9, 6));
    expect(movedBar(bar(2, 6), 1, -9, all, [], 0.1)).toEqual(bar(2, 2.1));
    expect(movedBar(bar(2, 6), -1, -9, all, [], 0.1)).toEqual(bar(0, 6));
  });
});
