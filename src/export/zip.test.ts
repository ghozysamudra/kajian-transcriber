import { crc32 as checksum, inflateRawSync } from "node:zlib";
import { afterEach, describe, expect, test, vi } from "vitest";
import { crc32, unzip, zip } from "./zip.ts";

/** Reads an archive by its directory, as programs that open it do. */
async function opened(blob: Blob): Promise<Record<string, { text: string; packed: number; method: number }>> {
  const bytes = Buffer.from(await blob.arrayBuffer());
  const end = bytes.length - 22;
  expect(bytes.readUInt32LE(end)).toBe(0x06054b50);
  const [count, size, start] = [bytes.readUInt16LE(end + 10), bytes.readUInt32LE(end + 12), bytes.readUInt32LE(end + 16)];
  expect(start + size).toBe(end);
  const files: Awaited<ReturnType<typeof opened>> = {};
  let at = start;
  for (let i = 0; i < count; i++) {
    expect(bytes.readUInt32LE(at)).toBe(0x02014b50);
    const [method, crc, packed, length, name] = [bytes.readUInt16LE(at + 10), bytes.readUInt32LE(at + 16), bytes.readUInt32LE(at + 20), bytes.readUInt32LE(at + 24), bytes.readUInt16LE(at + 28)];
    const local = bytes.readUInt32LE(at + 42);
    const path = bytes.toString("utf8", at + 46, at + 46 + name);
    expect(bytes.readUInt32LE(local)).toBe(0x04034b50);
    // What is said next to the file is what the directory says.
    expect(bytes.subarray(local + 4, local + 30)).toEqual(bytes.subarray(at + 6, at + 32));
    expect(bytes.toString("utf8", local + 30, local + 30 + name)).toBe(path);
    const data = bytes.subarray(local + 30 + name, local + 30 + name + packed);
    const text = method === 8 ? inflateRawSync(data) : data;
    expect([text.length, checksum(text)]).toEqual([length, crc]);
    files[path] = { text: text.toString("utf8"), packed, method };
    at += 46 + name;
  }
  expect(at).toBe(end);
  return files;
}

describe("an archive", () => {
  const files = { "[Content_Types].xml": "<a/>", "word/document.xml": "ilmu العلم ".repeat(500), "empty.txt": "" };
  afterEach(() => void vi.unstubAllGlobals());

  test("has all files as they were, in their order, and smaller", async () => {
    const blob = await zip(files, "text/x-test");
    expect(blob.type).toBe("text/x-test");
    const found = await opened(blob);
    expect(Object.keys(found)).toEqual(Object.keys(files));
    for (const [path, text] of Object.entries(files)) expect(found[path].text).toBe(text);
    expect(found["word/document.xml"].packed).toBeLessThan(200);
  });

  test("can also be made where the browser can't make them smaller", async () => {
    vi.stubGlobal("CompressionStream", undefined);
    const found = await opened(await zip(files, ""));
    expect(Object.values(found).map(({ text, method }) => [text, method])).toEqual(Object.values(files).map((text) => [text, 0]));
  });

  test("has the checksums that are used everywhere", () => {
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array(0))).toBe(0);
    const [first, rest] = ["1234", "56789"].map((text) => new TextEncoder().encode(text));
    expect(crc32(rest, crc32(first))).toBe(0xcbf43926);
  });

  test("keeps what isn't a text as it is", async () => {
    const found = await opened(await zip({ "a.txt": "a", "files/video": new Blob(["not any smaller"]) }, ""));
    expect(found["files/video"]).toEqual({ text: "not any smaller", packed: 15, method: 0 });
  });
});

describe("reading an archive", () => {
  const files = { "a.json": "ilmu العلم ".repeat(500), "files/b": new Blob(["any bytes"]), empty: "" };
  const bytesOf = async () => new Uint8Array(await (await zip(files, "")).arrayBuffer());
  const textOf = async (archive: Blob, name: string) => (await (await unzip(archive)).get(name)?.())?.text();

  test("gives back what was packed", async () => {
    const archive = await zip(files, "");
    expect([...(await unzip(archive)).keys()]).toEqual(Object.keys(files));
    expect(await textOf(archive, "a.json")).toBe(files["a.json"]);
    expect(await textOf(archive, "files/b")).toBe("any bytes");
    expect(await textOf(archive, "empty")).toBe("");
    expect(await textOf(archive, "other")).toBeUndefined();
  });

  test("fails when it isn't one, or not all of it", async () => {
    const bytes = await bytesOf();
    await expect(unzip(new Blob([]))).rejects.toThrow();
    await expect(unzip(new Blob(["Something else altogether, and long enough to be one."]))).rejects.toThrow();
    await expect(unzip(new Blob([bytes.slice(0, -10)]))).rejects.toThrow();
    await expect(unzip(new Blob([bytes.slice(200)]))).rejects.toThrow();
  });

  test("fails for a file that was changed on the way", async () => {
    const bytes = await bytesOf();
    const at = Buffer.from(bytes).indexOf("any bytes");
    bytes[at] ^= 1;
    const found = await unzip(new Blob([bytes]));
    await expect(found.get("files/b")?.()).rejects.toThrow();
    await expect(found.get("a.json")?.()).resolves.toBeInstanceOf(Blob);
  });
});
