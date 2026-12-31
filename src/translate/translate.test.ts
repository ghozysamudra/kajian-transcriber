import { describe, expect, it, vi } from "vitest";
import type { Lang, Word } from "../pipeline/types.ts";
import { buildSystemInstruction, GeminiError, testGeminiKey, translateBatch } from "./gemini.ts";
import { assembleTrackWords, batchSegments, projectTranslatedWords, segmentForTranslation } from "./segment.ts";
import { previewTranslationWork, translateWords } from "./translate.ts";

function makeWords(items: [string, Lang, number?, number?, boolean?][]): Word[] {
  let cursor = 0;
  return items.map(([text, lang, start, end, para]) => {
    const s = start ?? cursor;
    const e = end ?? s + 0.4;
    cursor = e + 0.05;
    return { text, lang, start: s, end: e, conf: -0.1, ...(para ? { para: true } : undefined) };
  });
}

describe("segmentForTranslation", () => {
  it("groups Arabic words into sentence segments and splits on sentence endings and long pauses", () => {
    const words = makeWords([
      ["بسم", "ar", 0, 0.4, true],
      ["الله", "ar", 0.45, 0.8],
      ["الرحمن", "ar", 0.85, 1.3],
      ["الرحيم.", "ar", 1.35, 1.9],
      ["الحمد", "ar", 2.0, 2.4],
      ["لله", "ar", 2.45, 2.8],
      ["رب", "ar", 4.5, 4.9], // 1.7 s pause -> new segment
      ["العالمين", "ar", 4.95, 5.5],
    ]);

    const segs = segmentForTranslation(words, "id");
    expect(segs).toHaveLength(3);
    expect(segs[0].text).toBe("بسم الله الرحمن الرحيم.");
    expect(segs[0].para).toBe(true);
    expect(segs[0].passthrough).toBe(false);
    expect(segs[1].text).toBe("الحمد لله");
    expect(segs[2].text).toBe("رب العالمين");
  });

  it("marks pure Indonesian segments as passthrough and isolates Arabic quotes when translating to Indonesian", () => {
    const words = makeWords([
      ["Segala", "id", 0, 0.3],
      ["puji", "id", 0.35, 0.6],
      ["bagi", "id", 0.65, 0.9],
      ["Allah.", "id", 0.95, 1.3],
      ["من", "ar", 1.5, 1.8],
      ["خرج", "ar", 1.85, 2.2],
      ["في", "ar", 2.25, 2.5],
      ["طلب", "ar", 2.55, 2.9],
      ["العلم", "ar", 2.95, 3.4],
      ["artinya", "id", 3.6, 4.0],
      ["menuntut", "id", 4.05, 4.5],
      ["ilmu.", "id", 4.55, 5.0],
    ]);

    const segs = segmentForTranslation(words, "id");
    expect(segs.map((s) => ({ text: s.text, passthrough: s.passthrough }))).toEqual([
      { text: "Segala puji bagi Allah.", passthrough: true },
      { text: "من خرج في طلب العلم", passthrough: false },
      { text: "artinya menuntut ilmu.", passthrough: true },
    ]);
  });

  it("splits long unpunctuated or long-duration Arabic stretches near pauses or clause marks", () => {
    const items: [string, Lang, number, number][] = [];
    let t = 0;
    for (let i = 0; i < 60; i++) {
      const gap = i === 15 ? 0.55 : 0.05;
      t += gap;
      items.push([i === 14 ? "كلمة،" : `كلمة${i}`, "ar", t, t + 0.3]);
      t += 0.3;
    }
    const segs = segmentForTranslation(makeWords(items), "id", { maxWords: 20, maxDuration: 10 });
    expect(segs.length).toBeGreaterThan(2);
    expect(segs[0].to).toBe(15);
    expect(segs.every((s) => s.end - s.start <= 10.5)).toBe(true);
  });
});

describe("projectTranslatedWords & assembleTrackWords", () => {
  it("distributes timestamps proportionally across the segment span and preserves paragraph starts", () => {
    const words = makeWords([
      ["من", "ar", 10, 10.5, true],
      ["صبر", "ar", 10.6, 11.2],
      ["ظفر", "ar", 11.3, 12.0],
    ]);
    const [seg] = segmentForTranslation(words, "id");
    const projected = projectTranslatedWords(seg, "Siapa bersabar pasti beruntung.", "id", words);

    expect(projected.map((w) => w.text)).toEqual(["Siapa", "bersabar", "pasti", "beruntung."]);
    expect(projected[0].para).toBe(true);
    expect(projected[0].start).toBeCloseTo(10, 4);
    expect(projected.at(-1)?.end).toBeCloseTo(12, 4);
    expect(projected.every((w) => w.lang === "id" && w.conf === 0)).toBe(true);
    for (let i = 1; i < projected.length; i++) {
      expect(projected[i].start).toBeCloseTo(projected[i - 1].end, 5);
    }
  });

  it("keeps passthrough Indonesian timestamps untouched while replacing Arabic segments", () => {
    const words = makeWords([
      ["Pembuka.", "id", 0, 0.9],
      ["بسم", "ar", 1.2, 1.6],
      ["الله", "ar", 1.7, 2.2],
      ["الرحيم", "ar", 2.3, 3.0],
    ]);
    const segs = segmentForTranslation(words, "id");
    const map = new Map<number, string>([[1, "Dengan nama Allah Yang Maha Penyayang"]]);
    const assembled = assembleTrackWords(words, segs, map, "id");

    expect(assembled[0]).toEqual(words[0]);
    expect(assembled.slice(1).map((w) => w.text).join(" ")).toBe("Dengan nama Allah Yang Maha Penyayang");
    expect(assembled[1].start).toBeCloseTo(1.2, 4);
    expect(assembled.at(-1)?.end).toBeCloseTo(3.0, 4);
  });
});

describe("batchSegments", () => {
  it("packs multiple segments into few batches and attaches previous context", () => {
    const words = makeWords([
      ["أولا.", "ar", 0, 0.5],
      ["ثانيا.", "ar", 0.6, 1.1],
      ["ثالثا.", "ar", 1.2, 1.7],
      ["رابعا.", "ar", 1.8, 2.3],
    ]);
    const segs = segmentForTranslation(words, "id");
    const batches = batchSegments(segs, [0, 1, 2, 3], new Map(), { maxItems: 2 });
    expect(batches).toHaveLength(2);
    expect(batches[0].items.map((s) => s.id)).toEqual([0, 1]);
    expect(batches[0].context).toEqual([]);
    expect(batches[1].items.map((s) => s.id)).toEqual([2, 3]);
    expect(batches[1].context).toHaveLength(2);
  });
});

describe("Gemini client & translateWords", () => {
  it("sends x-goog-api-key header, structured schema, and no deprecated sampling params", async () => {
    const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [{ text: JSON.stringify({ translations: [{ id: 0, text: "Dengan nama Allah." }] }) }],
              },
            },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      ),
    );

    const words = makeWords([
      ["بسم", "ar", 0, 0.5],
      ["الله.", "ar", 0.55, 1.0],
    ]);
    const segs = segmentForTranslation(words, "id");
    const result = await translateBatch(
      { items: segs, context: [] },
      { apiKey: "AIza-test-key", model: "gemini-3.5-flash-lite", targetLang: "id", fetchImpl: mockFetch },
    );

    expect(result.get(0)).toBe("Dengan nama Allah.");
    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [url, init] = mockFetch.mock.calls[0];
    expect(String(url)).toBe("https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent");
    expect((init?.headers as Record<string, string>)["x-goog-api-key"]).toBe("AIza-test-key");
    const body = JSON.parse(String(init?.body));
    expect(body.generationConfig.responseMimeType).toBe("application/json");
    expect(body.generationConfig.responseSchema).toBeTruthy();
    expect(body.generationConfig.temperature).toBeUndefined();
    expect(body.generationConfig.topP).toBeUndefined();
    expect(body.generationConfig.topK).toBeUndefined();
  });

  it("classifies 403/400 API key errors cleanly", async () => {
    const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ error: { code: 400, message: "API key not valid. Please pass a valid API key." } }), {
        status: 400,
      }),
    );

    await expect(testGeminiKey("bad-key", "gemini-3.5-flash-lite", undefined, mockFetch)).rejects.toMatchObject({
      name: "GeminiError",
      code: "invalid_key",
    });
  });

  it("reuses cached translations incrementally and only translates changed segments", async () => {
    const words1 = makeWords([
      ["السلام", "ar", 0, 0.5],
      ["عليكم.", "ar", 0.55, 1.0],
      ["كيف", "ar", 1.2, 1.6],
      ["حالكم.", "ar", 1.65, 2.1],
    ]);

    const mockFetch = vi.fn<typeof fetch>().mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  {
                    text: JSON.stringify({
                      translations: [
                        { id: 0, text: "Semoga keselamatan atas kalian." },
                        { id: 1, text: "Bagaimana kabar kalian?" },
                      ],
                    }),
                  },
                ],
              },
            },
          ],
        }),
        { status: 200 },
      ),
    );

    const first = await translateWords(words1, {
      targetLang: "id",
      apiKey: "AIza-test",
      model: "gemini-3.5-flash-lite",
      fetchImpl: mockFetch,
    });
    expect(first.translatedCount).toBe(2);
    expect(first.cachedCount).toBe(0);

    // Edit only the second sentence; first should be served from cache.
    const words2 = [...words1.slice(0, 2), { ...words1[2], text: "أهلا" }, { ...words1[3], text: "بكم." }];
    const preview = previewTranslationWork(words2, "id", first.cache);
    expect(preview).toEqual({ total: 2, pending: 1, cached: 1, passthrough: 0 });

    mockFetch.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [{ text: JSON.stringify({ translations: [{ id: 1, text: "Selamat datang." }] }) }],
              },
            },
          ],
        }),
        { status: 200 },
      ),
    );

    const second = await translateWords(words2, {
      targetLang: "id",
      apiKey: "AIza-test",
      model: "gemini-3.5-flash-lite",
      cache: first.cache,
      fetchImpl: mockFetch,
    });
    expect(second.cachedCount).toBe(1);
    expect(second.translatedCount).toBe(1);
    expect(second.words.map((w) => w.text).join(" ")).toBe("Semoga keselamatan atas kalian. Selamat datang.");
  });

  it("retries on 429 rate limits and reports wait seconds", async () => {
    const waited: number[] = [];
    const mockFetch = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ error: { code: 429, message: "Resource exhausted" } }), {
          status: 429,
          headers: { "retry-after": "0.01" },
        }),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: JSON.stringify({ translations: [{ id: 0, text: "Halo." }] }) }] } }],
          }),
          { status: 200 },
        ),
      );

    // Override retry-after with integer 1? Use 0.01 via RetryInfo to keep the test instant.
    mockFetch.mockReset();
    mockFetch
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: {
              code: 429,
              message: "Quota exceeded",
              details: [{ "@type": "type.googleapis.com/google.rpc.RetryInfo", retryDelay: "0.01s" }],
            },
          }),
          { status: 429 },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: JSON.stringify({ translations: [{ id: 0, text: "Halo." }] }) }] } }],
          }),
          { status: 200 },
        ),
      );

    // Use AbortController to verify wait callback runs; wait will be ceil(0.01) = 1s — let's use fake timers!
    vi.useFakeTimers();
    try {
      const words = makeWords([["مرحبا.", "ar", 0, 0.5]]);
      const segs = segmentForTranslation(words, "id");
      const promise = translateBatch(
        { items: segs, context: [] },
        {
          apiKey: "AIza-test",
          model: "gemini-3.5-flash-lite",
          targetLang: "id",
          onRateLimitWait: (sec) => waited.push(sec),
          fetchImpl: mockFetch,
        },
      );
      await vi.advanceTimersByTimeAsync(1100);
      const map = await promise;
      expect(waited).toEqual([1]);
      expect(map.get(0)).toBe("Halo.");
    } finally {
      vi.useRealTimers();
    }
  });

  it("includes user glossary in system instruction when provided", () => {
    const prompt = buildSystemInstruction("id", "Keep istilah fikih as-is");
    expect(prompt).toContain("Bahasa Indonesia");
    expect(prompt).toContain("Keep istilah fikih as-is");
    expect(new GeminiError("network", "offline").code).toBe("network");
  });
});
