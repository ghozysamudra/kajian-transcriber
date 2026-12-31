import type { Lang } from "../pipeline/types.ts";
import type { TranslationBatch } from "./segment.ts";

const API_BASE = "https://generativelanguage.googleapis.com/v1beta/models";

const TARGET_LABEL: Record<Lang, string> = {
  id: "Indonesian (Bahasa Indonesia)",
  en: "English",
  ar: "Arabic (Modern Standard Arabic)",
};

export type GeminiErrorCode = "invalid_key" | "rate_limit" | "model_unavailable" | "blocked" | "network" | "bad_response" | "unknown";

export class GeminiError extends Error {
  readonly code: GeminiErrorCode;
  readonly status?: number;
  readonly retryAfterSeconds?: number;

  constructor(code: GeminiErrorCode, message: string, options?: { status?: number; retryAfterSeconds?: number }) {
    super(message);
    this.name = "GeminiError";
    this.code = code;
    this.status = options?.status;
    this.retryAfterSeconds = options?.retryAfterSeconds;
  }
}

interface GeminiResponse {
  candidates?: {
    finishReason?: string;
    content?: {
      parts?: { text?: string }[];
    };
  }[];
  promptFeedback?: {
    blockReason?: string;
  };
  error?: {
    code?: number;
    message?: string;
    status?: string;
    details?: { "@type"?: string; retryDelay?: string }[];
  };
}

/** Builds a kajian-aware system instruction tailored for subtitle translation accuracy. */
export function buildSystemInstruction(targetLang: Lang, glossary?: string): string {
  const rules = [
    `You are an expert subtitle translator specializing in spoken lectures, Islamic studies (kajian), and natural localization into ${TARGET_LABEL[targetLang]}.`,
    "The input segments come from automatic speech recognition (ASR). Arabic speech is unvoweled (no harakat) and may occasionally contain minor phonetic transcription errors.",
    "Use the surrounding segments and prior context to infer the speaker's exact intended meaning accurately, without inventing facts or adding commentary.",
    "Produce natural, fluent, concise translations suited for video subtitles.",
  ];

  if (targetLang === "id") {
    rules.push(
      "Use natural, respectful Bahasa Indonesia commonly used in Indonesian kajian subtitles (avoid stiff word-for-word translation).",
      "Keep widely familiar Islamic terms natural in Indonesian where appropriate (for example: Allah, Rasulullah, sunnah, tauhid, ibadah, doa, pahala, insyaAllah, Alhamdulillah, shalawat).",
      "Translate Quranic verses and hadith excerpts faithfully and respectfully in clear Indonesian.",
    );
  } else if (targetLang === "en") {
    rules.push(
      "Use clear, natural English suitable for lecture subtitles, translating Quranic and hadith quotations faithfully.",
    );
  } else if (targetLang === "ar") {
    rules.push("Use clear, accurate Modern Standard Arabic suitable for lecture subtitles.");
  }

  rules.push(
    "Adjacent segments may be consecutive clauses of a single spoken sentence — translate them so they read smoothly in sequence while keeping each segment aligned to the meaning spoken in its own time slice.",
    "For segments that mix languages, translate all non-target parts smoothly into the target language so the output reads naturally as a single sentence.",
    "Return strictly one translation item for every input segment id in the exact same order. Never merge, split, skip, or omit any id.",
  );

  const note = glossary?.trim();
  if (note) {
    rules.push(`Additional user context / glossary: ${note}`);
  }

  return rules.join("\n");
}

function buildUserPrompt(batch: TranslationBatch, targetLang: Lang): string {
  const payload: Record<string, unknown> = {
    targetLanguage: targetLang,
    segments: batch.items.map((item) => ({
      id: item.id,
      sourceLang: item.lang,
      text: item.text,
    })),
  };
  if (batch.context.length > 0) {
    payload.previousContext = batch.context.map((c) => ({
      source: c.text,
      ...(c.translated ? { translation: c.translated } : undefined),
    }));
  }
  return `Translate every item in "segments" into ${TARGET_LABEL[targetLang]}. Use "previousContext" (if present) only for continuity — do not include it in the output.\n\n${JSON.stringify(payload)}`;
}

const TRANSLATION_SCHEMA = {
  type: "OBJECT",
  properties: {
    translations: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          id: { type: "INTEGER" },
          text: { type: "STRING" },
        },
        required: ["id", "text"],
      },
    },
  },
  required: ["translations"],
};

function parseRetrySeconds(response: Response, body?: GeminiResponse): number | undefined {
  const header = response.headers.get("retry-after");
  if (header) {
    const n = Number(header);
    if (Number.isFinite(n) && n > 0) return Math.ceil(n);
  }
  const detail = body?.error?.details?.find((d) => typeof d.retryDelay === "string");
  if (detail?.retryDelay) {
    const match = /^(\d+(?:\.\d+)?)s$/i.exec(detail.retryDelay.trim());
    if (match) return Math.ceil(Number(match[1]));
  }
  return undefined;
}

function classifyHttpError(response: Response, body?: GeminiResponse): GeminiError {
  const status = response.status;
  const detail = body?.error?.message?.trim() || response.statusText || `HTTP ${status}`;
  const lower = detail.toLowerCase();

  if (status === 401 || status === 403 || (status === 400 && (lower.includes("api key") || lower.includes("api_key")))) {
    return new GeminiError("invalid_key", detail, { status });
  }
  if (status === 404 || (status === 400 && lower.includes("model"))) {
    return new GeminiError("model_unavailable", detail, { status });
  }
  if (status === 429) {
    return new GeminiError("rate_limit", detail, { status, retryAfterSeconds: parseRetrySeconds(response, body) });
  }
  return new GeminiError("unknown", detail, { status });
}

function parseJsonResponse(rawText: string): Map<number, string> {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "");
  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    throw new GeminiError("bad_response", "Gemini returned malformed JSON.");
  }

  const list =
    Array.isArray(parsed)
      ? parsed
      : typeof parsed === "object" && parsed !== null && Array.isArray((parsed as { translations?: unknown }).translations)
        ? (parsed as { translations: unknown[] }).translations
        : null;

  if (!list) {
    throw new GeminiError("bad_response", "Gemini response did not include a translations list.");
  }

  const map = new Map<number, string>();
  for (const item of list) {
    if (typeof item !== "object" || item === null) continue;
    const { id, text } = item as { id?: unknown; text?: unknown };
    const numId = typeof id === "number" ? id : typeof id === "string" ? Number(id) : NaN;
    if (Number.isInteger(numId) && typeof text === "string" && text.trim()) {
      map.set(numId, text.trim());
    }
  }
  return map;
}

/** Sleep that rejects immediately when `signal` aborts. */
function waitAbortable(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) return Promise.reject(signal.reason ?? new DOMException("Aborted", "AbortError"));
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason ?? new DOMException("Aborted", "AbortError"));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export interface TranslateBatchOptions {
  apiKey: string;
  model: string;
  targetLang: Lang;
  glossary?: string;
  signal?: AbortSignal;
  /** Called if Gemini returns HTTP 429 and we pause before retrying. */
  onRateLimitWait?: (seconds: number) => void;
  /** Injectable fetch for tests. */
  fetchImpl?: typeof fetch;
}

/**
 * Calls Gemini `generateContent` with structured JSON output to translate one batch of segments.
 * Omits deprecated sampling params (`temperature`, `topP`, `topK`) for Gemini 3.5+ compatibility.
 * Automatically retries transient 429/5xx responses with backoff.
 */
export async function translateBatch(batch: TranslationBatch, options: TranslateBatchOptions): Promise<Map<number, string>> {
  const apiKey = options.apiKey.trim();
  if (!apiKey) {
    throw new GeminiError("invalid_key", "Gemini API key is required.");
  }

  const fetchFn = options.fetchImpl ?? fetch;
  const url = `${API_BASE}/${encodeURIComponent(options.model)}:generateContent`;
  const payload = {
    systemInstruction: {
      parts: [{ text: buildSystemInstruction(options.targetLang, options.glossary) }],
    },
    contents: [
      {
        role: "user",
        parts: [{ text: buildUserPrompt(batch, options.targetLang) }],
      },
    ],
    generationConfig: {
      responseMimeType: "application/json",
      responseSchema: TRANSLATION_SCHEMA,
    },
  };

  const maxAttempts = 4;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    let response: Response;
    try {
      response = await fetchFn(url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-goog-api-key": apiKey,
        },
        body: JSON.stringify(payload),
        signal: options.signal,
      });
    } catch (error) {
      if (options.signal?.aborted) throw error;
      if (attempt < 2) {
        await waitAbortable(2000, options.signal);
        continue;
      }
      throw new GeminiError("network", error instanceof Error ? error.message : "Network request to Gemini failed.");
    }

    const body = (await response.json().catch(() => undefined)) as GeminiResponse | undefined;
    if (!response.ok) {
      const err = classifyHttpError(response, body);
      const retryable = err.code === "rate_limit" || (response.status >= 500 && response.status < 600);
      if (retryable && attempt < maxAttempts) {
        const waitSec = err.retryAfterSeconds ?? Math.min(30, 5 * 2 ** (attempt - 1));
        if (err.code === "rate_limit") options.onRateLimitWait?.(waitSec);
        await waitAbortable(waitSec * 1000, options.signal);
        continue;
      }
      throw err;
    }

    if (body?.promptFeedback?.blockReason) {
      throw new GeminiError("blocked", `Gemini blocked the request (${body.promptFeedback.blockReason}).`);
    }

    const candidate = body?.candidates?.[0];
    const text = candidate?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
    if (!text.trim()) {
      const reason = candidate?.finishReason;
      throw new GeminiError(
        reason === "SAFETY" || reason === "PROHIBITED_CONTENT" ? "blocked" : "bad_response",
        reason ? `Gemini returned no text (${reason}).` : "Gemini returned an empty response.",
      );
    }

    return parseJsonResponse(text);
  }

  throw new GeminiError("rate_limit", "Gemini rate limit persisted after retries.");
}

/**
 * Verifies both key validity AND live inference access on the selected Gemini model.
 * Uses a minimal `generateContent` call (not `models.list`, which doesn't verify inference eligibility).
 */
export async function testGeminiKey(
  apiKey: string,
  model: string,
  signal?: AbortSignal,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  const trimmed = apiKey.trim();
  if (!trimmed) {
    throw new GeminiError("invalid_key", "Gemini API key is required.");
  }

  const url = `${API_BASE}/${encodeURIComponent(model)}:generateContent`;
  let response: Response;
  try {
    response = await fetchImpl(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": trimmed,
      },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: "Reply with OK" }] }],
        generationConfig: { maxOutputTokens: 16 },
      }),
      signal,
    });
  } catch (error) {
    if (signal?.aborted) throw error;
    throw new GeminiError("network", error instanceof Error ? error.message : "Could not reach Gemini API.");
  }

  if (!response.ok) {
    const body = (await response.json().catch(() => undefined)) as GeminiResponse | undefined;
    throw classifyHttpError(response, body);
  }
}
