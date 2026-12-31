import { afterEach, expect, test, vi } from "vitest";
import { downloadModels } from "./models.ts";

afterEach(() => vi.unstubAllGlobals());

const page = () => new Response("<!doctype html>", { headers: { "content-type": "text/html; charset=utf-8" } });
const model = () => new Response("weights", { headers: { "content-type": "application/octet-stream" } });

/** A browser with an empty cache, and a server that gives these answers in turn. */
function browser(answers: Response[]) {
  const put = vi.fn(async (_url: string, response: Response) => void (await response.text()));
  const fetch = vi.fn(async (_url: string, _options?: RequestInit) => answers.shift() as Response);
  vi.stubGlobal("location", { href: "https://app.test/" });
  vi.stubGlobal("caches", { open: async () => ({ keys: async () => [], match: async () => undefined, put }) });
  vi.stubGlobal("fetch", fetch);
  return { put, fetch };
}

test("a page in place of a model is asked for again, past the browser's cache", async () => {
  const { put, fetch } = browser([page(), model()]);
  await downloadModels(["aligner"]);
  expect(fetch.mock.calls.map(([, options]) => options?.cache)).toEqual([undefined, "reload"]);
  expect(put).toHaveBeenCalledTimes(1);
  expect(put.mock.calls[0][1].headers.get("content-type")).toBe("application/octet-stream");
});

test("a page is never kept in place of a model", async () => {
  const { put } = browser([page(), page()]);
  await expect(downloadModels(["aligner"])).rejects.toThrow("not on this server");
  expect(put).not.toHaveBeenCalled();
});
