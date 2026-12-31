import type { RawWord } from "../engine/wasm.ts";
import { type MediaInfo, readMedia, Recording } from "../media/read.ts";
import { downloadModels, missingBytes } from "../models/models.ts";
import { combine } from "../pipeline/combine.ts";
import type { Lexicon } from "../pipeline/lexicon.ts";
import { markParagraphs, polish } from "../pipeline/polish.ts";
import { SPEECH_STEP } from "../pipeline/second-look.ts";
import type { Hypotheses, HypWord, Lang, Word } from "../pipeline/types.ts";
import { blockEnd, hasSpeech } from "./blocks.ts";
import { SpeechPool } from "./pool.ts";

export type Progress =
  | { phase: "download"; done: number; total: number }
  /** The first words are on their way: the engine starts and the file is opened. */
  | { phase: "start" }
  /** `done`: how far it is, from 0 to 1; `heard`: seconds that are finished without a gap; `left`: estimated seconds to go. */
  | { phase: "listen"; done: number; heard: number; left?: number };

export interface TranscribeOptions {
  langs: readonly Lang[];
  /** To go on with a transcript: what there is of it, and the time it reaches to. */
  after?: { words: Word[]; heard: number };
  signal: AbortSignal;
  onProgress: (progress: Progress) => void;
  onInfo: (info: Partial<MediaInfo>) => void;
  /** Loudness of the next piece of sound, one value (0–255) for every 50 ms. */
  onSound: (peaks: Uint8Array<ArrayBuffer>) => void;
  /** Called as soon as the sound of the whole file has been decoded, while recognition may still be running. */
  onDecoded?: (recording: Recording) => void;
  /** The next words of the transcript. */
  onWords: (words: Word[]) => void;
}

let lexicon: Promise<Lexicon> | undefined;

function loadLexicon(): Promise<Lexicon> {
  lexicon ??= Promise.all([import("../pipeline/lexicon.ts"), import("../pipeline/words.id.txt?raw"), import("../pipeline/words.en.txt?raw")]).then(
    ([{ Lexicon }, id, en]) => new Lexicon(id.default, en.default),
  );
  return lexicon;
}

/** The peak of every 50 ms, on a scale that leaves quiet speech visible. */
function loudness(pcm: Int16Array): Uint8Array<ArrayBuffer> {
  const step = 800;
  return Uint8Array.from({ length: Math.ceil(pcm.length / step) }, (_, i) => {
    let peak = 0;
    for (let k = i * step; k < Math.min(pcm.length, (i + 1) * step); k++) peak = Math.max(peak, Math.abs(pcm[k]));
    return Math.round(Math.sqrt(peak / 32768) * 255);
  });
}

const shift = (words: RawWord[], by: number): HypWord[] =>
  words.map(({ text, start, end, conf }) => ({ text, start: start + by, end: end + by, conf }));

/** Transcribes a file to its end. Resolves with its sound once every word is there. */
export async function transcribe(file: Blob, options: TranscribeOptions): Promise<Recording> {
  const { langs, signal, onProgress } = options;
  const missing = await missingBytes([...langs, "vad"]);
  if (missing > 0) {
    let done = 0;
    onProgress({ phase: "download", done, total: missing });
    await downloadModels([...langs, "vad"], (n) => onProgress({ phase: "download", done: (done += n), total: missing }), signal);
  }
  signal.throwIfAborted();
  onProgress({ phase: "start" });

  const pool = new SpeechPool(langs);
  const stop = () => pool.close(signal.reason);
  signal.addEventListener("abort", stop, { once: true });
  try {
    return await run(file, pool, options);
  } finally {
    signal.removeEventListener("abort", stop);
    pool.close();
  }
}

async function run(file: Blob, pool: SpeechPool, { langs, after, signal, onProgress, onInfo, onSound, onDecoded, onWords }: TranscribeOptions): Promise<Recording> {
  const words = await loadLexicon();
  let recording = new Recording();
  let duration = 0;
  const speech: number[] = [];

  // Finished blocks are handed on in order, whichever is done first.
  const finished: (Word[] | undefined)[] = [];
  const ends: number[] = [];
  let next = 0;
  let last = after?.words.slice(-200) ?? [];
  const flush = () => {
    for (let block = finished[next]; block; block = finished[++next]) {
      const marked = markParagraphs(last, block);
      if (block.length) {
        onWords(marked);
        last = [...last.slice(-200), ...marked];
      }
    }
  };

  // The models run side by side, some faster than others, so the slowest one tells how far it is.
  const before = after?.heard ?? 0;
  /** Seconds of sound that each model has heard, block by block. */
  const heardBy = new Map(langs.map((lang) => [lang, new Map<number, number>()]));
  let started = 0;
  const report = () => {
    started ||= performance.now();
    const total = Math.max(duration, recording.seconds, 0.1);
    const work = Math.min(...[...heardBy.values()].map((blocks) => [...blocks.values()].reduce((a, b) => a + b, 0)));
    const spent = (performance.now() - started) / 1000;
    // The first seconds say little about how long the rest will take.
    const left = spent > 6 && work > 0.01 * total ? (spent / work) * Math.max(0, total - before - work) : undefined;
    onProgress({ phase: "listen", done: Math.min(1, (before + work) / total), heard: ends[next - 1] ?? before, left });
  };

  const transcribeBlock = async (index: number, from: number, to: number) => {
    const [start, end] = [from * SPEECH_STEP, to * SPEECH_STEP];
    const hypotheses: Hypotheses = {};
    await Promise.all(
      langs.map(async (lang) => {
        const onSeconds = (seconds: number) => {
          heardBy.get(lang)?.set(index, seconds);
          report();
        };
        const [heard] = await pool.run({ lang, order: index, pieces: () => [recording.slice(start, end)], onProgress: onSeconds });
        hypotheses[lang] = shift(heard, start);
        onSeconds(end - start);
      }),
    );
    return combine(hypotheses, { start, end, speech: Float32Array.from(speech.slice(from, to)) }, words, async (lang, stretches) => {
      // before any new block: this one is almost there
      const heard = await pool.run({ lang, order: -1, phrase: true, pieces: () => stretches.map((s) => recording.slice(s.start, s.end)) });
      return heard.map((again, i) => shift(again, stretches[i].start));
    });
  };

  const blocks: Promise<void>[] = [];
  let failed: unknown;
  let from = Math.round((after?.heard ?? 0) / SPEECH_STEP);
  const plan = (final: boolean) => {
    for (;;) {
      const to = blockEnd(speech, from, speech.length, final);
      if (to === null || to <= from) return;
      const [index, start] = [blocks.length, from];
      ends[index] = to * SPEECH_STEP;
      const silent = !hasSpeech(speech, start, to);
      if (silent) for (const heard of heardBy.values()) heard.set(index, (to - start) * SPEECH_STEP);
      blocks.push(
        (silent ? Promise.resolve([]) : transcribeBlock(index, start, to)).then(
          (result) => {
            finished[index] = result;
            flush();
            report();
          },
          (error) => {
            failed ??= error;
          },
        ),
      );
      from = to;
    }
  };

  await readMedia(file, {
    signal,
    onInfo: (info) => {
      duration = info.duration;
      if (Number.isFinite(duration) && recording.length === 0) recording = new Recording(duration);
      onInfo(info);
    },
    onAudio: (pcm, probabilities) => {
      recording.push(pcm);
      onSound(loudness(pcm));
      for (const p of probabilities) speech.push(p);
      plan(false);
    },
  });
  duration = recording.seconds;
  onInfo({ duration });
  onDecoded?.(recording);
  plan(true);
  await Promise.all(blocks);
  signal.throwIfAborted();
  if (failed) throw failed;
  return recording;
}

/** Hears one part of a recording again, in the language the user says it is. */
export async function listenAgain(sound: Int16Array<ArrayBuffer>, start: number, lang: Lang): Promise<Word[]> {
  const [words] = await Promise.all([loadLexicon(), downloadModels([lang, "vad"], () => {})]);
  const pool = new SpeechPool([lang], 1);
  try {
    const seconds = sound.length / 16_000;
    const [heard] = await pool.run({ lang, order: 0, phrase: seconds < 25, pieces: () => [sound] });
    return polish(
      shift(heard, start).map((w) => ({ ...w, lang })),
      words,
    );
  } finally {
    pool.close();
  }
}
