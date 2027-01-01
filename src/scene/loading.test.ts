import { describe, expect, test } from "vitest";
import { type Coming, loadedAt } from "./loading.ts";

const video = (id: string, start: number, end: number, isHeard = false): Coming => ({ id, start, end, isHeard });

describe("the videos that are loaded", () => {
  const long = [video("a", 0, 20), video("b", 20, 40), video("c", 40, 60), video("d", 200, 220)];

  test("are those that are seen, and those that soon will be", () => {
    expect(loadedAt(long, 0)).toEqual(["a"]);
    expect(loadedAt(long, 9)).toEqual(["a"]);
    expect(loadedAt(long, 10)).toEqual(["a", "b"]);
    expect(loadedAt(long, 21)).toEqual(["a", "b"]);
    expect(loadedAt(long, 25)).toEqual(["b"]);
    expect(loadedAt(long, 100)).toEqual([]);
    expect(loadedAt(long, 195)).toEqual(["d"]);
  });

  test("are few, however short they are", () => {
    const short = Array.from({ length: 100 }, (_, i) => video(`${i}`, i / 2, (i + 1) / 2));
    for (let time = 0; time < 50; time += 0.7) {
      const loaded = loadedAt(short, time);
      expect(loaded.length).toBeLessThanOrEqual(1 + 4 + 4);
      expect(loaded).toContain(`${Math.floor(time * 2)}`);
    }
  });

  test("are more of those that are heard, long before", () => {
    const heard = [video("x", 300, 310), ...[50, 10, 90, 400, 130, 170].map((start) => video(`${start}`, start, start + 5, true))];
    expect(loadedAt(heard, 0)).toEqual(["50", "10", "90", "130"]);
    expect(loadedAt(heard, 20)).toEqual(["50", "90", "130", "170"]);
    expect(loadedAt(heard, 180)).toEqual(["400"]);
  });
});
