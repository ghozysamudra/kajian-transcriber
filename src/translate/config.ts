import type { Lang } from "../pipeline/types.ts";

export interface GeminiModelOption {
  id: string;
  label: string;
  tier: "fast" | "latest" | "accurate";
}

/**
 * Active Gemini models available on Google AI Studio (free tier supported).
 * Order puts the fastest, most generous free-tier default first.
 */
export const GEMINI_MODELS: readonly GeminiModelOption[] = [
  { id: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash-Lite", tier: "fast" },
  { id: "gemini-flash-latest", label: "Gemini Flash (Latest)", tier: "latest" },
  { id: "gemini-3.8-flash", label: "Gemini 3.8 Flash", tier: "accurate" },
];

export const DEFAULT_GEMINI_MODEL = GEMINI_MODELS[0].id;
export const AI_STUDIO_KEY_URL = "https://aistudio.google.com/apikey";

const STORAGE_KEY = "kajian-translate";

export interface TranslateConfig {
  apiKey: string;
  model: string;
  targetLang: Lang;
  /** Optional user note or glossary (e.g., speaker topic, preferred terms). */
  glossary: string;
}

const DEFAULTS: TranslateConfig = {
  apiKey: "",
  model: DEFAULT_GEMINI_MODEL,
  targetLang: "id",
  glossary: "",
};

const isLang = (v: unknown): v is Lang => v === "id" || v === "ar" || v === "en";

export function loadTranslateConfig(): TranslateConfig {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}") as Partial<TranslateConfig>;
    const model = typeof raw.model === "string" && raw.model.trim() ? raw.model.trim() : DEFAULTS.model;
    return {
      apiKey: typeof raw.apiKey === "string" ? raw.apiKey.trim() : "",
      model: GEMINI_MODELS.some((m) => m.id === model) ? model : DEFAULTS.model,
      targetLang: isLang(raw.targetLang) ? raw.targetLang : DEFAULTS.targetLang,
      glossary: typeof raw.glossary === "string" ? raw.glossary : "",
    };
  } catch {
    return { ...DEFAULTS };
  }
}

export function saveTranslateConfig(patch: Partial<TranslateConfig>): TranslateConfig {
  const next: TranslateConfig = { ...loadTranslateConfig(), ...patch };
  next.apiKey = next.apiKey.trim();
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Private windows may refuse localStorage; config still lives for this session.
  }
  return next;
}

export function clearGeminiApiKey(): void {
  saveTranslateConfig({ apiKey: "" });
}

/** Suggests a sensible default target language based on what dominates the transcript. */
export function suggestedTargetLang(words: readonly { lang: Lang }[], fallback: Lang = "id"): Lang {
  if (!words.length) return fallback;
  const counts: Record<Lang, number> = { id: 0, ar: 0, en: 0 };
  for (const w of words) counts[w.lang]++;
  // If Arabic or English is spoken, Indonesian is the primary target for kajian audiences.
  if (counts.ar > 0 && counts.ar >= counts.id * 0.25) return "id";
  if (counts.en > counts.id && counts.en >= counts.ar) return "id";
  // If the recording is predominantly Indonesian, default to English (user can still pick Arabic).
  if (counts.id >= counts.ar && counts.id >= counts.en) return fallback === "id" ? "en" : fallback;
  return fallback;
}
