import type { Lang, Word } from "../pipeline/types.ts";
import { translateBatch } from "./gemini.ts";
import { assembleTrackWords, batchSegments, segmentForTranslation, type TranslationSegment } from "./segment.ts";

export interface TranslationProgress {
  targetLang: Lang;
  /** Completed segments out of total segments needing translation (0..1). */
  done: number;
  batch: number;
  totalBatches: number;
  /** Set when paused waiting for Gemini's free-tier RPM cooldown (seconds). */
  waitingSeconds?: number;
}

export interface TranslateWordsOptions {
  targetLang: Lang;
  apiKey: string;
  model: string;
  glossary?: string;
  /** Existing cache (`hash -> translatedText`) for incremental updates. */
  cache?: Readonly<Record<string, string>>;
  /** Ignore `cache` and re-translate every non-passthrough segment. */
  force?: boolean;
  signal?: AbortSignal;
  onProgress?: (progress: TranslationProgress) => void;
  /** Called after every batch so UI can stream translated words into preview & subtitle list live. */
  onUpdate?: (result: TranslationResult) => void;
  /** Injectable fetch for tests. */
  fetchImpl?: typeof fetch;
}

export interface TranslationResult {
  words: Word[];
  cache: Record<string, string>;
  translatedCount: number;
  cachedCount: number;
  passthroughCount: number;
}

/** Summarizes how many segments would be newly translated vs. cached/passthrough before starting. */
export function previewTranslationWork(
  words: readonly Word[],
  targetLang: Lang,
  cache?: Readonly<Record<string, string>>,
  glossary?: string,
): { total: number; pending: number; cached: number; passthrough: number } {
  const segments = segmentForTranslation(words, targetLang, { glossary });
  let pending = 0;
  let cached = 0;
  let passthrough = 0;
  for (const seg of segments) {
    if (seg.passthrough) passthrough++;
    else if (cache && cache[seg.hash]) cached++;
    else pending++;
  }
  return { total: segments.length, pending, cached, passthrough };
}

/**
 * Translates `words` into `targetLang` via Gemini, batching segments for free-tier efficiency,
 * skipping segments already in `targetLang`, and reusing cached translations when unchanged.
 */
export async function translateWords(
  sourceWords: readonly Word[],
  options: TranslateWordsOptions,
): Promise<TranslationResult> {
  const { targetLang, apiKey, model, glossary, force = false, signal, onProgress, onUpdate, fetchImpl } = options;
  const segments: TranslationSegment[] = segmentForTranslation(sourceWords, targetLang, { glossary });

  const nextCache: Record<string, string> = {};
  const translations = new Map<number, string>();
  const pendingIndices: number[] = [];
  let cachedCount = 0;
  let passthroughCount = 0;

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i];
    if (seg.passthrough) {
      passthroughCount++;
      continue;
    }
    const existing = !force ? options.cache?.[seg.hash] : undefined;
    if (existing) {
      translations.set(seg.id, existing);
      nextCache[seg.hash] = existing;
      cachedCount++;
    } else {
      pendingIndices.push(i);
    }
  }

  const buildResult = (translatedCount: number): TranslationResult => ({
    words: assembleTrackWords(sourceWords, segments, translations, targetLang),
    cache: { ...nextCache },
    translatedCount,
    cachedCount,
    passthroughCount,
  });

  if (pendingIndices.length === 0) {
    const final = buildResult(0);
    onUpdate?.(final);
    return final;
  }

  const batches = batchSegments(segments, pendingIndices, translations);
  let translatedCount = 0;

  for (let b = 0; b < batches.length; b++) {
    signal?.throwIfAborted();
    const batch = batches[b];
    // Refresh context with freshly translated previous segments before each batch call.
    const firstId = batch.items[0].id;
    batch.context = [];
    for (let i = Math.max(0, firstId - 2); i < firstId; i++) {
      const prev = segments[i];
      if (!prev) continue;
      batch.context.push({ text: prev.text, translated: prev.passthrough ? prev.text : translations.get(prev.id) });
    }

    onProgress?.({
      targetLang,
      done: translatedCount / pendingIndices.length,
      batch: b + 1,
      totalBatches: batches.length,
    });

    const returned = await translateBatch(batch, {
      apiKey,
      model,
      targetLang,
      glossary,
      signal,
      fetchImpl,
      onRateLimitWait: (waitingSeconds) => {
        onProgress?.({
          targetLang,
          done: translatedCount / pendingIndices.length,
          batch: b + 1,
          totalBatches: batches.length,
          waitingSeconds,
        });
      },
    });

    // Retry any dropped segment IDs once inside a targeted follow-up call if the model skipped any.
    const missing = batch.items.filter((item) => !returned.has(item.id));
    if (missing.length > 0 && missing.length < batch.items.length) {
      const retry = await translateBatch(
        { items: missing, context: batch.context },
        { apiKey, model, targetLang, glossary, signal, fetchImpl },
      );
      for (const [id, text] of retry) returned.set(id, text);
    }

    for (const item of batch.items) {
      const text = returned.get(item.id);
      if (text) {
        translations.set(item.id, text);
        nextCache[item.hash] = text;
      }
      translatedCount++;
    }

    onProgress?.({
      targetLang,
      done: translatedCount / pendingIndices.length,
      batch: b + 1,
      totalBatches: batches.length,
    });
    onUpdate?.(buildResult(translatedCount));
  }

  return buildResult(translatedCount);
}
