import type { Lang } from "../pipeline/types.ts";
import manifest from "./manifest.json" with { type: "json" };

// The speech models are served by the app itself (npm run models puts them in public/models) and kept in the browser's
// cache storage, so they are downloaded once. Everything here also works without cache storage, which browsers only
// offer on https and localhost; the models are then downloaded again on every visit. Two were made for this app, so they
// are among its own files: the one that times the verses of the Qur'an (scripts/build-aligner.mjs), and the one that knows
// what Arabic usually says (scripts/build-phrases.mjs).

export type ModelName = Lang | "vad" | "phrases" | "aligner";

const CACHE = "kajian-models";
const base = import.meta.env.BASE_URL;

interface Part {
  url: string;
  size: number;
}

function parts(name: ModelName): Part[] {
  if (name === "aligner" || name === "phrases") {
    const { file, size, sha256 } = manifest.own[name];
    return [{ url: `${base}${file}?${sha256.slice(0, 12)}`, size }];
  }
  const { size, sha256 } = manifest.files[name];
  return Array.from({ length: Math.ceil(size / manifest.partSize) }, (_, i) => ({
    url: `${base}models/${name}.${i}.bin?${sha256.slice(0, 12)}`,
    size: Math.min(manifest.partSize, size - i * manifest.partSize),
  }));
}

const openCache = () => ("caches" in globalThis ? caches.open(CACHE).catch(() => null) : Promise.resolve(null));

/** How many bytes of these models are not in this browser yet. */
export async function missingBytes(names: readonly ModelName[]): Promise<number> {
  const cache = await openCache();
  const sizes = await Promise.all(names.flatMap(parts).map(async (p) => ((await cache?.match(p.url)) ? 0 : p.size)));
  return sizes.reduce((a, b) => a + b, 0);
}

async function fetchPart(part: Part, onBytes?: (n: number) => void, signal?: AbortSignal): Promise<Response> {
  const ask = (cache?: RequestCache) =>
    fetch(part.url, { signal, cache }).catch((error) => {
      if (signal?.aborted) throw error;
      throw new Error("The speech models could not be downloaded. Check your connection and try again.");
    });
  // Servers that answer unknown paths with a page would otherwise put that page in the cache.
  const isPart = (r: Response) => r.ok && r.body !== null && !r.headers.get("content-type")?.includes("text/html");
  let response = await ask();
  // The browser may have kept a wrong answer: this asks the server itself.
  if (!isPart(response)) response = await ask("reload");
  if (!isPart(response) || !response.body) {
    throw new Error("The speech models are not on this server. Run “npm run models” in the project folder.");
  }
  if (!onBytes) return response;
  const count = new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      onBytes(chunk.length);
      controller.enqueue(chunk);
    },
  });
  return new Response(response.body.pipeThrough(count), { headers: { "content-type": "application/octet-stream" } });
}

/** Puts these models into the browser's cache, reporting the bytes that arrive. */
export async function downloadModels(names: readonly ModelName[], onBytes?: (n: number) => void, signal?: AbortSignal): Promise<void> {
  const cache = await openCache();
  if (!cache) return;
  const wanted = names.flatMap(parts);
  const current = new Set((["id", "ar", "en", "vad", "phrases", "aligner"] as const).flatMap(parts).map((p) => new URL(p.url, location.href).href));
  for (const request of await cache.keys()) if (!current.has(request.url)) await cache.delete(request);

  const queue: Part[] = [];
  for (const part of wanted) if (!(await cache.match(part.url))) queue.push(part);
  await Promise.all(
    Array.from({ length: 3 }, async () => {
      for (let part = queue.shift(); part; part = queue.shift()) await cache.put(part.url, await fetchPart(part, onBytes, signal));
    }),
  );
}

/** A model, unpacked. */
export async function loadModel(name: ModelName): Promise<Uint8Array<ArrayBuffer>> {
  const cache = await openCache();
  const list = parts(name);
  const responses = await Promise.all(list.map(async (part) => (await cache?.match(part.url)) ?? fetchPart(part)));
  const packed = new Blob(await Promise.all(responses.map((r) => r.blob())));
  try {
    const stream = packed.stream().pipeThrough(new DecompressionStream("gzip"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch {
    await Promise.all(list.map((part) => cache?.delete(part.url)));
    throw new Error("A speech model arrived damaged. Try again to download it once more.");
  }
}

let cachedEngine: Promise<WebAssembly.Module> | undefined;

/** The WebAssembly engine: the faster build where the browser can run it, compiled once per context. */
export function loadEngine(): Promise<WebAssembly.Module> {
  cachedEngine ??= compileEngine().catch((error) => {
    cachedEngine = undefined;
    throw error;
  });
  return cachedEngine;
}

async function compileEngine(): Promise<WebAssembly.Module> {
  for (const build of ["relaxed", "simd"]) {
    const url = `${base}engine/kajian-engine.${build}.wasm`;
    const response = await fetch(url);
    if (!response.ok) throw new Error("The speech engine is missing on this server.");
    if (typeof WebAssembly.compileStreaming === "function") {
      try {
        return await WebAssembly.compileStreaming(response.clone());
      } catch (error) {
        // CompileError means this browser lacks relaxed SIMD; try the plain SIMD build.
        if (error instanceof WebAssembly.CompileError) continue;
        // Other errors (e.g. missing application/wasm MIME type) fall through to arrayBuffer validation.
      }
    }
    const bytes = await response.arrayBuffer();
    if (WebAssembly.validate(bytes)) return WebAssembly.compile(bytes);
  }
  throw new Error("This browser is too old to run the speech engine. Please update it.");
}
