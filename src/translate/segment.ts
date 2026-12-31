import { endsClause, endsSentence, isArabic } from "../pipeline/text.ts";
import type { Lang, Word } from "../pipeline/types.ts";

/** One natural utterance/sentence to translate as a whole so word order stays grammatical. */
export interface TranslationSegment {
  id: number;
  from: number;
  to: number;
  start: number;
  end: number;
  lang: Lang;
  text: string;
  para?: boolean;
  /** True when every word is already in `targetLang` and needs no translation call. */
  passthrough: boolean;
  /** Stable cache key combining source text, target language, and glossary. */
  hash: string;
}

export interface SegmentOptions {
  /** Silence gap (seconds) that always starts a new translation segment. */
  pause?: number;
  /** Soft cap on words per segment so translated subtitles stay tightly synced to audio. */
  maxWords?: number;
  /** Soft cap on duration (seconds) per segment to prevent subtitle timing drift on long sentences. */
  maxDuration?: number;
  /** Optional glossary text folded into the cache hash so glossary edits invalidate cache. */
  glossary?: string;
}

const DEFAULT_PAUSE = 0.8;
const DEFAULT_MAX_WORDS = 20;
const DEFAULT_MAX_DURATION = 10;
/** Minimum run length before breaking a segment at a clean language switch into/out of targetLang. */
const LANG_SWITCH_MIN = 3;

/** Fast, deterministic 32-bit FNV-1a hash encoded in base36 for cache keys. */
export function hashText(input: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(36);
}

/** Whether a single word is already in `targetLang` (checking script as well as tag). */
function isInTarget(word: Word, targetLang: Lang): boolean {
  if (!/\p{L}/u.test(word.text)) return true;
  if (targetLang === "ar") return isArabic(word.text);
  if (isArabic(word.text)) return false;
  return word.lang === targetLang;
}

/** Dominant language of `words[from..to)`. */
function dominantLang(words: readonly Word[], from: number, to: number): Lang {
  const counts: Record<Lang, number> = { id: 0, ar: 0, en: 0 };
  for (let i = from; i < to; i++) {
    const w = words[i];
    counts[isArabic(w.text) ? "ar" : w.lang] += w.text.length;
  }
  if (counts.ar >= counts.id && counts.ar >= counts.en) return "ar";
  if (counts.en > counts.id) return "en";
  return "id";
}

/** Finds the best split point inside an overly long or long-duration range `words[from..to)`. */
function splitPoint(words: readonly Word[], from: number, to: number, maxWords: number, maxDuration: number): number {
  let limit = Math.min(to, from + maxWords);
  const start = words[from].start;
  while (limit > from + 4 && words[limit - 1].end - start > maxDuration) limit--;
  const earliest = Math.min(limit - 1, from + Math.max(3, Math.floor((limit - from) * 0.45)));
  let best = limit;
  let bestScore = -Infinity;
  for (let i = earliest; i < limit; i++) {
    // Avoid leaving a 1-2 word orphan at the end of the range.
    if (to - i < 3) continue;
    const prev = words[i - 1];
    const curr = words[i];
    let score = Math.min(1.5, Math.max(0, curr.start - prev.end)) * 2.5;
    if (endsClause(prev.text)) score += 1.6;
    if (prev.lang !== curr.lang) score += 0.8;
    score += ((i - earliest) / Math.max(1, limit - earliest)) * 0.2;
    if (score > bestScore) {
      bestScore = score;
      best = i;
    }
  }
  return best;
}

/**
 * Groups transcript words into clause/sentence segments suitable for high-accuracy LLM translation
 * while keeping each segment short enough (~3–10 s) that projected subtitle timestamps stay in sync with audio.
 * Pure `targetLang` segments are marked `passthrough: true` so mixed-language kajian skip unnecessary API calls.
 */
export function segmentForTranslation(
  words: readonly Word[],
  targetLang: Lang,
  options: SegmentOptions = {},
): TranslationSegment[] {
  if (!words.length) return [];
  const pause = options.pause ?? DEFAULT_PAUSE;
  const maxWords = options.maxWords ?? DEFAULT_MAX_WORDS;
  const maxDuration = options.maxDuration ?? DEFAULT_MAX_DURATION;
  const glossaryHash = options.glossary?.trim() ? hashText(options.glossary.trim()) : "";

  const cuts = new Set<number>([0, words.length]);

  // Mark hard natural boundaries: paragraphs, sentences, and clear silences.
  for (let i = 1; i < words.length; i++) {
    const prev = words[i - 1];
    const curr = words[i];
    if (curr.para || endsSentence(prev.text) || curr.start - prev.end >= pause) {
      cuts.add(i);
    }
  }

  // Also isolate substantial runs of non-target text inside target-language speech (e.g., Arabic quotes in Indonesian kajian)
  // so surrounding target-language prose stays passthrough while quotes get translated cleanly.
  let runStart = 0;
  let runTarget = isInTarget(words[0], targetLang);
  for (let i = 1; i <= words.length; i++) {
    const same = i < words.length && isInTarget(words[i], targetLang) === runTarget;
    if (same) continue;
    if (!runTarget && i - runStart >= LANG_SWITCH_MIN) {
      cuts.add(runStart);
      cuts.add(i);
    }
    if (i < words.length) {
      runStart = i;
      runTarget = isInTarget(words[i], targetLang);
    }
  }

  const sorted = [...cuts].sort((a, b) => a - b);
  const ranges: [number, number][] = [];
  for (let k = 0; k < sorted.length - 1; k++) {
    let from = sorted[k];
    const to = sorted[k + 1];

    // First break long sentences at natural clause commas / breath pauses so translated subtitles never drift.
    for (let i = from + 1; i < to; i++) {
      const count = i - from;
      const elapsed = words[i - 1].end - words[from].start;
      const remaining = to - i;
      const gap = words[i].start - words[i - 1].end;
      const softBoundary = endsClause(words[i - 1].text) || gap >= 0.45;
      if (softBoundary && remaining >= 3 && (count >= 8 || elapsed >= 5)) {
        ranges.push([from, i]);
        from = i;
      }
    }

    // Safety cap for unpunctuated stretches that still exceed maxWords or maxDuration.
    while (to - from > maxWords || (to - from > 4 && words[to - 1].end - words[from].start > maxDuration)) {
      const mid = splitPoint(words, from, to, maxWords, maxDuration);
      if (mid <= from || mid >= to) break;
      ranges.push([from, mid]);
      from = mid;
    }
    if (from < to) ranges.push([from, to]);
  }

  return ranges.map(([from, to], id) => {
    const slice = words.slice(from, to);
    const text = slice.map((w) => w.text).join(" ");
    const passthrough = slice.every((w) => isInTarget(w, targetLang));
    const lang = dominantLang(words, from, to);
    const hash = hashText(`${targetLang}|${glossaryHash}|${text}`);
    return {
      id,
      from,
      to,
      start: slice[0].start,
      end: slice[slice.length - 1].end,
      lang,
      text,
      para: slice[0].para ? true : undefined,
      passthrough,
      hash,
    };
  });
}

export interface TranslationBatch {
  /** Segments in this batch that need API translation. */
  items: TranslationSegment[];
  /** Preceding 1-2 source segments for cross-batch discourse continuity (read-only). */
  context: { text: string; translated?: string }[];
}

/**
 * Packs pending segments into API-efficient batches to minimize requests on Gemini's free-tier RPM/RPD limits.
 */
export function batchSegments(
  segments: readonly TranslationSegment[],
  pendingIndices: readonly number[],
  translatedMap: ReadonlyMap<number, string>,
  { maxItems = 32, maxChars = 4000 }: { maxItems?: number; maxChars?: number } = {},
): TranslationBatch[] {
  const batches: TranslationBatch[] = [];
  let current: TranslationSegment[] = [];
  let chars = 0;

  const flush = () => {
    if (!current.length) return;
    const firstId = current[0].id;
    const context: { text: string; translated?: string }[] = [];
    for (let i = Math.max(0, firstId - 2); i < firstId; i++) {
      const prev = segments[i];
      if (!prev) continue;
      context.push({ text: prev.text, translated: prev.passthrough ? prev.text : translatedMap.get(prev.id) });
    }
    batches.push({ items: current, context });
    current = [];
    chars = 0;
  };

  for (const idx of pendingIndices) {
    const seg = segments[idx];
    if (!seg) continue;
    const size = seg.text.length + 20;
    if (current.length > 0 && (current.length >= maxItems || chars + size > maxChars)) {
      flush();
    }
    current.push(seg);
    chars += size;
  }
  flush();
  return batches;
}

/**
 * Projects a translated sentence onto `[segment.start, segment.end]` proportionally by character length,
 * producing `Word[]` compatible with `buildCues()`, preview, and all exporters.
 */
export function projectTranslatedWords(
  segment: TranslationSegment,
  translatedText: string,
  targetLang: Lang,
  sourceWords: readonly Word[],
): Word[] {
  const tokens = translatedText.trim().split(/\s+/).filter(Boolean);
  if (!tokens.length) {
    return sourceWords.slice(segment.from, segment.to).map((w) => ({ ...w }));
  }

  const start = segment.start;
  const end = Math.max(segment.end, start + 0.1 * tokens.length);
  const total = tokens.reduce((sum, token) => sum + token.length + 1, 0);
  let cursor = start;

  return tokens.map((text, index) => {
    const duration = ((end - start) * (text.length + 1)) / total;
    const lang: Lang = isArabic(text) ? "ar" : targetLang;
    const word: Word = {
      text,
      start: cursor,
      end: cursor + duration,
      lang,
      conf: 0,
      ...(index === 0 && segment.para ? { para: true } : undefined),
    };
    cursor += duration;
    return word;
  });
}

/**
 * Builds the full translated `Word[]` track from segments + translated text map.
 * Segments without a translation yet fall back to their source words so live partial updates stay coherent.
 */
export function assembleTrackWords(
  sourceWords: readonly Word[],
  segments: readonly TranslationSegment[],
  translations: ReadonlyMap<number, string>,
  targetLang: Lang,
): Word[] {
  const result: Word[] = [];
  for (const segment of segments) {
    if (segment.passthrough) {
      for (let i = segment.from; i < segment.to; i++) {
        result.push({ ...sourceWords[i] });
      }
      continue;
    }
    const text = translations.get(segment.id);
    if (text) {
      result.push(...projectTranslatedWords(segment, text, targetLang, sourceWords));
    } else {
      for (let i = segment.from; i < segment.to; i++) {
        result.push({ ...sourceWords[i] });
      }
    }
  }
  return result;
}
