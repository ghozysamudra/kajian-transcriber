import { describe, expect, test } from "vitest";
import { fade, pacer, together, writeCopy, type Writer } from "./splice.ts";

describe("joining parts", () => {
  test("keeps every second picture of 60 a second for 30, although their times are rounded", () => {
    const isDue = pacer(30);
    const kept = Array.from({ length: 600 }, (_, i) => i).filter((i) => isDue(Math.round((i / 60) * 1e6) / 1e6));
    expect(kept).toEqual(Array.from({ length: 300 }, (_, i) => i * 2));
    expect([0, 0.001, 0.002].every(pacer(undefined))).toBe(true);
  });

  test("the sound of a part comes and goes, however it is divided", () => {
    const whole = new Float32Array(200).fill(1);
    fade(whole, 2, 0, 100, 10);
    const [a, b] = [new Float32Array(90).fill(1), new Float32Array(110).fill(1)];
    fade(a, 2, 0, 100, 10);
    fade(b, 2, 45, 100, 10);
    expect([...a, ...b]).toEqual([...whole]);
    expect(whole[0]).toBeCloseTo(0.05);
    expect(whole[1]).toBe(whole[0]);
    expect(whole[40]).toBe(1);
    expect(whole[199]).toBeCloseTo(0.05);
  });

  const writer = (name: string, times: number[], log: string[]): { run: Writer; close: () => void } => ({
    run: (async function* () {
      try {
        for (const time of times) {
          log.push(`${name}${time}`);
          yield time;
        }
      } finally {
        log.push(`${name} ends`);
      }
    })(),
    close: () => log.push(`${name} closed`),
  });

  test("writes what is furthest behind, and goes on with one when the other is done", async () => {
    const log: string[] = [];
    await together([writer("a", [1, 2, 9], log), writer("b", [3, 4], log)], new AbortController().signal, () => {});
    expect(log.join(" ")).toBe("a1 b3 a2 a9 b4 b ends b closed a ends a closed");
  });

  test("copies sound beside the pictures, and not all of it before them", async () => {
    const log: string[] = [];
    const copy = { execute: async ({ until = Infinity }: { until?: number } = {}) => void log.push(`sound to ${until}`) };
    await together([writer("picture ", [0, 4, 8, 12], log), { run: writeCopy(copy, 12), close: () => {} }], new AbortController().signal, () => {});
    expect(log.slice(0, 7)).toEqual(["picture 0", "picture 4", "sound to 5", "picture 8", "sound to 10", "picture 12", "sound to Infinity"]);
    log.length = 0;
    await together([{ run: writeCopy(copy, 3), close: () => {} }], new AbortController().signal, () => {});
    expect(log).toEqual(["sound to Infinity"]);
  });

  test("lets go of everything when it's stopped", async () => {
    const log: string[] = [];
    const controller = new AbortController();
    const all = together([writer("a", [1, 2, 3], log), writer("b", [1, 2, 3], log)], controller.signal, (time) => time >= 1 && controller.abort());
    await expect(all).rejects.toThrow();
    expect(log.filter((line) => line.endsWith("ends"))).toHaveLength(2);
    expect(log.some((line) => line.endsWith("closed"))).toBe(false);
  });
});
