import { describe, expect, it } from "vitest";
import { nearest, readNumber, type Scale, scrubbed, stepOf, stepped } from "./numbers.ts";

const SIZE: Scale = { min: 20, max: 160, step: 1 };
const SHARE: Scale = { min: 0.1, max: 1, step: 0.05, fine: 0.01 };
const SPACING: Scale = { min: -10, max: 100, step: 1 };

describe("readNumber", () => {
  it("reads a number with a comma or a point, and with its unit", () => {
    expect(readNumber("58")).toBe(58);
    expect(readNumber(" 0,25 dtk ")).toBe(0.25);
    expect(readNumber("0.25s")).toBe(0.25);
    expect(readNumber("84%")).toBe(84);
    expect(readNumber("−2 %")).toBe(-2);
    expect(readNumber("45°")).toBe(45);
    expect(readNumber(".5")).toBe(0.5);
    expect(readNumber("58 px")).toBe(58);
  });

  it("works out a sum, products first", () => {
    expect(readNumber("58+6")).toBe(64);
    expect(readNumber("1080/4")).toBe(270);
    expect(readNumber("2 + 3 * 4 - 1")).toBe(13);
    expect(readNumber("24 x 2")).toBe(48);
    expect(readNumber("2x3x4")).toBe(24);
    expect(readNumber("24 × 1,5")).toBe(36);
    expect(readNumber("24 px / 2 + 1 px")).toBe(13);
    expect(readNumber("3 - 5")).toBe(-2);
    expect(readNumber("10 * -2")).toBe(-20);
  });

  it("leaves alone what isn't a number", () => {
    for (const text of ["", " ", "abc", "-", "5+", "5--3", "1.2.3", "5/0", "(5)", "%", "24 2", "24px x 2"]) expect(readNumber(text)).toBeNull();
  });
});

describe("nearest", () => {
  it("stays within the limits and on a multiple", () => {
    expect(nearest(58.32, SIZE)).toBe(58);
    expect(nearest(500, SIZE)).toBe(160);
    expect(nearest(-5, SIZE)).toBe(20);
    expect(nearest(0.537, SHARE)).toBe(0.54);
  });
});

describe("stepped", () => {
  it("goes to the next multiple, without what is left over from reckoning", () => {
    expect(stepped(58, 1, 1, SIZE)).toBe(59);
    expect(stepped(0.84, 1, 0.05, SHARE)).toBe(0.85);
    expect(stepped(0.85, 1, 0.05, SHARE)).toBe(0.9);
    expect(stepped(0.84, -1, 0.05, SHARE)).toBe(0.8);
    expect(stepped(0.3, -1, 0.05, SHARE)).toBe(0.25);
    expect(stepped(0, -1, 1, SPACING)).toBe(-1);
  });

  it("goes through all of a scale one way and the other", () => {
    const up = [0.1];
    while (up.at(-1)! < 1) up.push(stepped(up.at(-1)!, 1, 0.05, SHARE));
    expect(up).toHaveLength(19);
    const down = [1];
    while (down.at(-1)! > 0.1) down.push(stepped(down.at(-1)!, -1, 0.05, SHARE));
    expect(down.reverse()).toEqual(up);
  });

  it("stops at the ends", () => {
    expect(stepped(160, 1, 1, SIZE)).toBe(160);
    expect(stepped(155, 1, 10, SIZE)).toBe(160);
    expect(stepped(0.1, -1, 0.05, SHARE)).toBe(0.1);
  });
});

describe("stepOf", () => {
  it("is larger with Shift and as small as it can be with Alt", () => {
    expect(stepOf(SHARE)).toBe(0.05);
    expect(stepOf(SHARE, { shiftKey: true })).toBe(0.1);
    expect(stepOf(SHARE, { altKey: true })).toBe(0.01);
    expect(stepOf(SIZE, { shiftKey: true })).toBe(10);
    expect(stepOf(SIZE, { altKey: true })).toBe(1);
  });
});

describe("scrubbed", () => {
  it("goes from one end to the other in the same length, whatever the scale", () => {
    expect(scrubbed(20, 240, SIZE)).toBe(160);
    expect(scrubbed(0.1, 240, SHARE)).toBe(1);
    expect(scrubbed(1, 240, { min: 1, max: 16, step: 1 })).toBe(16);
    expect(scrubbed(0.5, 0, SHARE)).toBe(0.5);
  });

  it("is never finer than what the pointer can do", () => {
    expect(scrubbed(0, 100, { min: 0, max: 1000, step: 1 })).toBe(100);
  });
});
