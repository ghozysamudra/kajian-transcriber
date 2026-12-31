import { readFileSync } from "node:fs";
import { expect, test, vi } from "vitest";

const source = readFileSync(new URL("../../public/sw.js", import.meta.url), "utf8");
const page = () => new Response("<!doctype html>", { headers: { "content-type": "text/html; charset=utf-8" } });
const script = () => new Response("run()", { headers: { "content-type": "application/javascript" } });
const URL_ = "https://app.test/assets/index-abc.js";

/** The service worker with a cache that holds `kept`, and a server that gives these answers in turn. */
function worker(kept: Response | undefined, answers: Response[]) {
  const listeners = new Map<string, (event: unknown) => void>();
  const cache = { match: async () => kept?.clone(), put: vi.fn(async (_: Request, response: Response) => void (kept = response)) };
  const fetch = vi.fn(async (_: Request) => answers.shift() as Response);
  const self = { addEventListener: (type: string, listener: (event: unknown) => void) => listeners.set(type, listener), location: { origin: "https://app.test" } };
  new Function("self", "caches", "fetch", source)(self, { open: async () => cache }, fetch);
  const ask = async (request = new Request(URL_)) => {
    let answer: Promise<Response> | undefined;
    listeners.get("fetch")?.({ request, respondWith: (response: Promise<Response>) => (answer = response) });
    return (await answer) as Response;
  };
  return { ask, fetch, cache };
}

test("a script is kept, and asked for only once", async () => {
  const { ask, fetch } = worker(undefined, [script()]);
  expect(await (await ask()).text()).toBe("run()");
  expect(await (await ask()).text()).toBe("run()");
  expect(fetch).toHaveBeenCalledTimes(1);
});

test("a page in place of a script is asked for again, past the browser's cache, and not kept", async () => {
  const { ask, fetch, cache } = worker(undefined, [page(), script()]);
  expect(await (await ask()).text()).toBe("run()");
  expect(fetch.mock.calls[1][0].cache).toBe("reload");
  expect(cache.put).toHaveBeenCalledTimes(1);

  const missing = worker(undefined, [page(), new Response("", { status: 404 })]);
  expect((await missing.ask()).status).toBe(404);
  expect(missing.cache.put).not.toHaveBeenCalled();
});

test("a page that an earlier version kept in place of a script is replaced", async () => {
  const { ask } = worker(page(), [script()]);
  expect(await (await ask()).text()).toBe("run()");
});
