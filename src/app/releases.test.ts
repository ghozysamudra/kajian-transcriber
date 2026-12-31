import { expect, test } from "vitest";
import { RELEASES } from "./releases.ts";
import { VERSION } from "./version.ts";

test("the changelog starts with the current version", () => {
  expect(RELEASES[0]?.version).toBe(VERSION);
});

test("every version is described in both languages", () => {
  for (const { changes } of RELEASES) expect(changes.en).toHaveLength(changes.id.length);
});
