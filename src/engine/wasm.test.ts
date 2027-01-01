import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { describe, expect, test } from "vitest";
import manifest from "../models/manifest.json" with { type: "json" };
import { Engine } from "./wasm.ts";

const open = (file: string) => new URL(`../../public/${file}`, import.meta.url);

const { file, size, sha256 } = manifest.own.phrases;
const packed = readFileSync(open(file));
const phrases = new Uint8Array(gunzipSync(packed));

/** The parts of a speech model. They are not in the repository: npm run models puts them there. */
const partsOf = (name: "ar" | "vad") =>
  Array.from({ length: Math.ceil(manifest.files[name].size / manifest.partSize) }, (_, i) => open(`models/${name}.${i}.bin`));
const unpack = (parts: URL[]) => new Uint8Array(gunzipSync(Buffer.concat(parts.map((part) => readFileSync(part)))));
const fetched = [...partsOf("ar"), ...partsOf("vad")].every((part) => existsSync(part));

describe("the model of Arabic phrases", () => {
  test("is the file that the app asks for", () => {
    expect(packed.length).toBe(size);
    expect(createHash("sha256").update(packed).digest("hex")).toBe(sha256);
  });

  describe.each(["relaxed", "simd"])("in the %s engine", (build) => {
    const module = WebAssembly.compile(readFileSync(open(`engine/kajian-engine.${build}.wasm`)));

    test("has a place", async () => {
      // An engine without it is used as it is, so nothing else would tell that an old one was left there.
      expect(WebAssembly.Module.exports(await module).map(({ name }) => name)).toContain("kt_phrases");
    });

    test.skipIf(!fetched)("is understood, and nothing else in its place", async () => {
      const engine = await Engine.create(await module);
      const [model, vad] = [unpack(partsOf("ar")), unpack(partsOf("vad"))];
      const recognizer = engine.loadRecognizer(model, vad, phrases);
      expect(recognizer.decode(new Float32Array(16_000), "ar")).toEqual([]);
      recognizer.free();
      expect(() => engine.loadRecognizer(model, vad, phrases.subarray(0, -1))).toThrow("Arabic phrases");
    });
  });
});
