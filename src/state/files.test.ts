import { beforeEach, describe, expect, test, vi } from "vitest";
import { clearFiles, closeFiles, files, keepFile, openFiles, sweepFiles } from "./files.ts";

vi.mock("./library.ts", () => ({ projectIds: async () => new Set(["p1", "p2"]) }));

/** As much of the browser's cache storage as is used. */
const stored = new Map<string, Response>();
const urlOf = (request: string | Request) => new URL(typeof request === "string" ? request : request.url, "https://kajian.test").href;
const cache = {
  keys: async () => [...stored.keys()].map((url) => ({ url })),
  match: async (request: string | Request) => stored.get(urlOf(request))?.clone(),
  put: async (request: string, response: Response) => void stored.set(urlOf(request), response),
  delete: async (request: string | Request) => stored.delete(urlOf(request)),
};
const names = () => [...stored.keys()].map((url) => url.split("/added/")[1]).sort();
const keepThen = async (days: number, project: string, id: string) => {
  vi.setSystemTime(Date.UTC(2027, 0, 1) - days * 86_400_000);
  await keepFile(project, id, new Blob([id], { type: "image/png" }));
  vi.setSystemTime(Date.UTC(2027, 0, 1));
};
/** Like the page being closed: nothing is cleaned up. */
const leave = () => files.set({ loaded: {} });
const always = () => true;

beforeEach(() => {
  stored.clear();
  leave();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.stubGlobal("caches", { open: async () => cache });
  return () => vi.useRealTimers();
});

describe("files that were added to a recording", () => {
  test("are there again when it's opened", async () => {
    await keepThen(0, "p1", "a");
    await keepThen(0, "p2", "b");
    leave();
    await openFiles("p1", ["a", "b"], always);
    const { a, b } = files.get().loaded;
    expect([await a?.blob.text(), a?.blob.type]).toEqual(["a", "image/png"]);
    expect(b).toBeNull();
  });

  test("are not used when another was opened in the meantime", async () => {
    await keepThen(0, "p1", "a");
    leave();
    await openFiles("p1", ["a"], () => false);
    expect(files.get().loaded).toEqual({});
  });

  test("are deleted when it's closed without them, but not those that another page added", async () => {
    await keepThen(0, "p1", "used");
    await keepThen(0, "p1", "removed");
    const { loaded } = files.get();
    await keepThen(0, "p1", "elsewhere");
    files.set({ loaded });
    await closeFiles("p1", ["used"]);
    expect(names()).toEqual(["p1/elsewhere", "p1/used"]);
    expect(files.get().loaded).toEqual({});
  });

  test("that were left behind are deleted when it's opened, after a day", async () => {
    await keepThen(2, "p1", "used");
    await keepThen(2, "p1", "old");
    await keepThen(0.5, "p1", "new");
    await keepThen(2, "p2", "other");
    leave();
    await openFiles("p1", ["used"], always);
    expect(names()).toEqual(["p1/new", "p1/used", "p2/other"]);
  });

  test("go with the transcript, and those of none go after a day", async () => {
    await keepThen(2, "p1", "a");
    await keepThen(0, "p2", "b");
    await keepThen(2, "p2", "c");
    await keepThen(2, "lost", "d");
    await keepThen(0, "new", "e");
    await sweepFiles();
    expect(names()).toEqual(["new/e", "p1/a", "p2/b", "p2/c"]);
    await clearFiles("p2");
    expect(names()).toEqual(["new/e", "p1/a"]);
  });

  test("last as long as the page where the browser keeps nothing", async () => {
    vi.stubGlobal("caches", undefined);
    await expect(keepFile("p1", "a", new Blob(["a"]))).rejects.toThrow();
    expect(files.get().loaded.a?.blob.size).toBe(1);
    await openFiles("p1", ["a", "b"], always);
    expect(files.get().loaded).toMatchObject({ a: { blob: expect.any(Blob) }, b: null });
  });
});
