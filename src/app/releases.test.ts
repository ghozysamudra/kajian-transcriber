import { existsSync } from "node:fs";
import { expect, test } from "vitest";
import { RELEASES } from "./releases.ts";
import { VERSION } from "./version.ts";

test("the changelog starts with the current version", () => {
  expect(RELEASES[0]?.version).toBe(VERSION);
});

test("every version is described in both languages", () => {
  for (const { changes } of RELEASES) expect(changes.en).toHaveLength(changes.id.length);
});

test("every major version has a picture in both languages", () => {
  for (const { version, picture } of RELEASES) {
    expect(picture !== undefined, version).toBe(/^\d+\.\d+$/.test(version));
    if (!picture) continue;
    for (const locale of ["id", "en"] as const) {
      expect(picture[locale], version).toHaveLength(5);
      expect(existsSync(new URL(`./pictures/v${version}-${locale}.webp`, import.meta.url)), version).toBe(true);
    }
  }
});
