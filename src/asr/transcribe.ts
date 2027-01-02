import { type RawWord, SAMPLE_RATE } from "../engine/wasm.ts";
import { type MediaInfo, readMedia, Recording } from "../media/read.ts";
import { downloadModels, missingBytes, type ModelName } from "../models/models.ts";
import { combine } from "../pipeline/combine.ts";
import type { Lexicon } from "../pipeline/lexicon.ts";
import { markParagraphs, polish } from "../pipeline/polish.ts";
import { SPEECH_STEP, withoutMadeUp } from "../pipeline/second-look.ts";
import type { Hypotheses, HypWord, Lang, Stretch, Word } from "../pipeline/types.ts";
import {
  type BlockActivity,
  BandMeter,
  blockActivity,
  DECODE_MAX,
  DECODE_MIN,
  DECODE_PAD,
  dropSeamDuplicate,
  planDecodeChunks,
  speechBandEnergy,
  stitchWords,
  unheardVoiceGaps,
} from "./audio.ts";
import { blockEnd } from "./blocks.ts";
import { runWarm, SpeechPool } from "./pool.ts";

export type Progress =
  | { phase: "download"; done: number; total: number }
  /** The first words are on their way: the engine starts and the file is opened. */
  | { phase: "start" }
  /** `done`: how far it is, from 0 to 1; `heard`: seconds that are finished without a gap; `left`: estimated seconds to go. */
  | { phase: "listen"; done: number; heard: number; left?: number };

export interface TranscribeOptions {
  langs: readonly Lang[];
  /** It is a recitation: what times the verses in it is downloaded together with the other models. */
  recited?: boolean;
  /** Beam width for first-pass ASR decoding (4: highest accuracy, 2: ~25% faster). */
  beam?: number;
  /** To go on with a transcript: what there is of it, and the time it reaches to. */
  after?: { words: Word[]; heard: number };
  /** Only these parts of the file are transcribed, in order; none: all of it. */
  parts?: Stretch[];
  /** Reads no more of the file than that, instead of all of it. */
  only?: boolean;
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

/** The words of Indonesian and English, unless there is only Arabic: then nobody asks for them. */
function loadLexicon(langs: readonly Lang[]): Promise<Lexicon> {
  if (langs.every((lang) => lang === "ar")) return import("../pipeline/lexicon.ts").then(({ Lexicon }) => new Lexicon("", ""));
  lexicon ??= Promise.all([import("../pipeline/lexicon.ts"), import("../pipeline/words.id.txt?raw"), import("../pipeline/words.en.txt?raw")]).then(
    ([{ Lexicon }, id, en]) => new Lexicon(id.default, en.default),
  );
  return lexicon;
}

/** The peak of every 50 ms, on a scale that leaves quiet speech visible. */
function loudness(pcm: Int16Array): Uint8Array<ArrayBuffer> {
  const step = 800;
  const len = pcm.length;
  const count = Math.ceil(len / step);
  const out = new Uint8Array(count);
  const inv = 1 / 32768;
  for (let i = 0; i < count; i++) {
    let peak = 0;
    const end = Math.min(len, (i + 1) * step);
    for (let k = i * step; k < end; k++) {
      const v = pcm[k] < 0 ? -pcm[k] : pcm[k];
      if (v > peak) peak = v;
    }
    out[i] = Math.round(Math.sqrt(peak * inv) * 255);
  }
  return out;
}

const shift = (words: RawWord[], by: number): HypWord[] =>
  words.map(({ text, start, end, conf, lm }) => ({ text, start: start + by, end: end + by, conf, lm }));

/** What has to be downloaded to transcribe a file. */
export const modelsFor = (langs: readonly Lang[], recited = false): ModelName[] => [
  ...langs,
  "vad",
  ...(langs.includes("ar") ? (["phrases"] as const) : []),
  ...(recited ? (["aligner"] as const) : []),
];

/** Transcribes a file to its end. Resolves with its sound, as far as it was read, once every word is there. */
export async function transcribe(file: Blob, options: TranscribeOptions): Promise<Recording> {
  const { langs, recited, signal, onProgress } = options;
  const wanted = modelsFor(langs, recited);
  const missing = await missingBytes(wanted);
  if (missing > 0) {
    let done = 0;
    onProgress({ phase: "download", done, total: missing });
    await downloadModels(wanted, (n) => onProgress({ phase: "download", done: (done += n), total: missing }), signal);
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

async function run(
  file: Blob,
  pool: SpeechPool,
  { langs, recited = false, beam = 4, after, parts = [{ start: 0, end: Infinity }], only, signal, onProgress, onInfo, onSound, onDecoded, onWords }: TranscribeOptions,
): Promise<Recording> {
  const [words, sharedAssets] = await Promise.all([loadLexicon(langs), pool.assets]);
  signal.throwIfAborted();
  let recording = new Recording();
  let duration = 0;
  /** Where the sound that is read starts in the file, and where it ends. */
  const [origin, limit] = only ? [parts[0].start, parts[parts.length - 1].end] : [0, Infinity];
  const soundOf = ({ start, end }: Stretch) => recording.slice(start - origin, end - origin);
  const speech: number[] = [];
  const energy: number[] = [];
  const meter = new BandMeter();

  // Finished blocks are handed on in order, whichever is done first.
  const finished: (Word[] | undefined)[] = [];
  const ends: number[] = [];
  let next = 0;
  let last = after?.words.slice(-200) ?? [];
  const flush = () => {
    for (let block = finished[next]; block; block = finished[++next]) {
      const deduped = dropSeamDuplicate(last, block);
      const marked = markParagraphs(last, deduped);
      if (marked.length) {
        onWords(marked);
        last = [...last.slice(-200), ...marked];
      }
    }
  };

  // The models run side by side, some faster than others, so the slowest one tells how far it is.
  const before = after?.heard ?? 0;
  /** How much there is to hear in the file, or up to a time in it. */
  const wantedUntil = (time: number) => parts.reduce((sum, { start, end }) => sum + Math.max(0, Math.min(end, time) - start), 0);
  /** Seconds of sound that each model has heard, block by block. */
  const heardBy = new Map(langs.map((lang) => [lang, new Map<number, number>()]));
  let started = 0;
  let lastReported = 0;
  const report = (force = false) => {
    const now = performance.now();
    started ||= now;
    if (!force && now - lastReported < 120) return;
    lastReported = now;
    const total = Math.max(wantedUntil(Math.max(duration, origin + recording.seconds)), 0.1);
    const done = wantedUntil(before);
    const work = Math.min(...[...heardBy.values()].map((blocks) => [...blocks.values()].reduce((a, b) => a + b, 0)));
    const spent = (now - started) / 1000;
    // The first seconds say little about how long the rest will take.
    const left = spent > 6 && work > 0.01 * total ? (spent / work) * Math.max(0, total - done - work) : undefined;
    onProgress({ phase: "listen", done: Math.min(1, (done + work) / total), heard: ends[next - 1] ?? before, left });
  };

  const transcribeBlock = async (index: number, from: number, to: number, activity: BlockActivity, padLeft: boolean, padRight: boolean) => {
    const [start, end] = [origin + from * SPEECH_STEP, origin + to * SPEECH_STEP];
    const hypotheses: Hypotheses = {};
    if (activity.direct) {
      const cuts = planDecodeChunks(energy, speech, from, to);
      const cutsSec = cuts.map((frame) => origin + frame * SPEECH_STEP);
      const windows = Array.from({ length: cuts.length - 1 }, (_, c) => ({
        start: Math.max(origin, cutsSec[c] - (c > 0 || padLeft ? DECODE_PAD : 0)),
        end: cutsSec[c + 1] + (c < cuts.length - 2 || padRight ? DECODE_PAD : 0),
      }));
      await Promise.all(
        langs.map(async (lang) => {
          const onSeconds = (seconds: number) => {
            heardBy.get(lang)?.set(index, Math.min(end - start, seconds));
            report();
          };
          const heard = await pool.run({ lang, order: index, phrase: true, beam, pieces: () => windows.map(soundOf), onProgress: onSeconds });
          hypotheses[lang] = stitchWords(
            heard.map((chunk, c) => shift(chunk, windows[c].start)),
            cutsSec,
            { clipStart: padLeft, clipEnd: padRight },
          );
          onSeconds(end - start);
        }),
      );
    } else {
      await Promise.all(
        langs.map(async (lang) => {
          const onSeconds = (seconds: number) => {
            heardBy.get(lang)?.set(index, seconds);
            report();
          };
          const [heard] = await pool.run({ lang, order: index, beam, pieces: () => [soundOf({ start, end })], onProgress: onSeconds });
          hypotheses[lang] = shift(heard, start);
          onSeconds(end - start);
        }),
      );
      if (langs.length === 1) {
        const lang = langs[0];
        const existing = hypotheses[lang] ?? [];
        const gaps = unheardVoiceGaps(existing, activity.voice, start, end);
        if (gaps.length > 0) {
          const rescued = await pool.run({ lang, order: -1, phrase: true, beam: 4, pieces: () => gaps.map(soundOf) });
          const added = rescued.flatMap((again, i) =>
            withoutMadeUp(shift(again, gaps[i].start)).filter((w) => {
              const mid = (w.start + w.end) / 2;
              return mid >= gaps[i].start && mid < gaps[i].end && !existing.some((e) => mid >= e.start - 0.15 && mid <= e.end + 0.15);
            }),
          );
          if (added.length > 0) hypotheses[lang] = [...existing, ...added].sort((a, b) => a.start - b.start);
        }
      }
    }
    const blockSpeech = Float32Array.from(speech.slice(from, to), (p, i) => (activity.voice[i] ? Math.max(p, 0.6) : p));
    return combine(hypotheses, { start, end, speech: blockSpeech }, words, async (lang, stretches) => {
      // before any new block: this one is almost there (keep full beam=4 on short doubtful phrases)
      const heard = await pool.run({ lang, order: -1, phrase: true, beam: 4, pieces: () => stretches.map(soundOf) });
      return heard.map((again, i) => shift(again, stretches[i].start));
    });
  };

  const blocks: Promise<void>[] = [];
  let failed: unknown;
  const frameAt = (time: number) => Math.round((time - origin) / SPEECH_STEP);
  let from = frameAt(Math.max(origin, before));
  const ahead = parts.map(({ start, end }) => ({ start: frameAt(start), end: frameAt(end) }));
  const plan = (final: boolean) => {
    for (;;) {
      const part = ahead[0];
      if (!part) return;
      from = Math.max(from, part.start);
      const known = Math.min(speech.length, part.end);
      const isOver = final || speech.length >= part.end;
      if (from >= known) {
        if (!isOver) return;
        ahead.shift();
        continue;
      }
      // Recitations decode in <=25 s acoustic-valley blocks so Silero VAD never drops melodic or reverberant audio;
      // talks keep 18–30 s first / 30–48 s later blocks with acoustic-valley fallback when VAD collapses.
      const firstBlock = blocks.length === 0 && before === 0;
      const to = blockEnd(
        speech,
        from,
        known,
        isOver,
        recited ? DECODE_MIN : firstBlock ? 18 : 30,
        recited ? DECODE_MAX : firstBlock ? 30 : 48,
        { energy, preferValley: recited, headroom: recited ? DECODE_PAD : 0 },
      );
      if (to === null || to <= from) return;
      const [index, start] = [blocks.length, from];
      const padLeft = start > part.start;
      const padRight = to < part.end && !(isOver && to === known);
      ends[index] = origin + to * SPEECH_STEP;
      const activity = blockActivity(speech, energy, start, to, recited);
      if (activity.skip) for (const heard of heardBy.values()) heard.set(index, (to - start) * SPEECH_STEP);
      blocks.push(
        (activity.skip ? Promise.resolve([]) : transcribeBlock(index, start, to, activity, padLeft, padRight)).then(
          (result) => {
            finished[index] = result;
            flush();
            report(true);
          },
          (error) => {
            failed ??= error;
          },
        ),
      );
      from = to;
    }
  };

  await readMedia(
    file,
    {
      signal,
      onInfo: (info) => {
        duration = info.duration;
        if (Number.isFinite(duration) && recording.length === 0) recording = new Recording(Math.min(duration, limit) - origin);
        onInfo(info);
      },
      onAudio: (pcm, probabilities) => {
        recording.push(pcm);
        onSound(loudness(pcm));
        for (const p of probabilities) speech.push(p);
        for (const e of meter.push(pcm)) energy.push(e);
        plan(false);
      },
    },
    { from: origin, to: limit, wasm: sharedAssets.wasm, vadModel: sharedAssets.vad },
  );
  if (!only) {
    duration = recording.seconds;
    onInfo({ duration });
  }
  onDecoded?.(recording);
  plan(true);
  pool.markDraining();
  await Promise.all(blocks);
  signal.throwIfAborted();
  if (failed) throw failed;
  return recording;
}

/** Hears one part of a recording again, in the language the user says it is. */
export async function listenAgain(sound: Int16Array<ArrayBuffer>, start: number, lang: Lang): Promise<Word[]> {
  const [words] = await Promise.all([loadLexicon([lang]), downloadModels(modelsFor([lang]), () => {})]);
  const seconds = sound.length / SAMPLE_RATE;
  let heard: HypWord[];
  if (seconds <= DECODE_MAX) {
    const [raw] = await runWarm({ lang, order: 0, phrase: true, beam: 4, pieces: () => [sound] });
    heard = shift(raw, start);
  } else {
    const energy = speechBandEnergy(sound);
    const cuts = planDecodeChunks(energy, new Float32Array(energy.length), 0, energy.length);
    const cutsSec = cuts.map((f) => start + f * SPEECH_STEP);
    const windows = Array.from({ length: cuts.length - 1 }, (_, c) => ({
      start: Math.max(0, cuts[c] * SPEECH_STEP - (c > 0 ? DECODE_PAD : 0)),
      end: Math.min(seconds, cuts[c + 1] * SPEECH_STEP + (c < cuts.length - 2 ? DECODE_PAD : 0)),
    }));
    const raw = await runWarm({
      lang,
      order: 0,
      phrase: true,
      beam: 4,
      pieces: () => windows.map((w) => sound.slice(Math.round(w.start * SAMPLE_RATE), Math.round(w.end * SAMPLE_RATE))),
    });
    heard = stitchWords(
      raw.map((chunk, c) => shift(chunk, start + windows[c].start)),
      cutsSec,
    );
  }
  return polish(
    heard.map((w) => ({ ...w, lang })),
    words,
  );
}
