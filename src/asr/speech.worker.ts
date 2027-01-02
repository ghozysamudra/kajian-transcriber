import { Engine, type RawWord, type Recognizer, SAMPLE_RATE } from "../engine/wasm.ts";
import { loadEngine, loadModel } from "../models/models.ts";
import type { Lang } from "../pipeline/types.ts";
import { conditionAudio } from "./audio.ts";

// One active speech recognizer per worker, loaded lazily or pre-warmed via `init`. When switching languages (e.g.
// work-stealing at the tail of a recording), the previous recognizer is freed so WASM linear memory is reused.

export type SpeechRequest =
  | {
      type: "init";
      wasm?: WebAssembly.Module;
      vad?: Uint8Array;
      /** Optional initial language + unpacked bytes to pre-warm immediately before audio arrives. */
      model?: { lang: Lang; bytes: Uint8Array };
    }
  | {
      type: "run";
      lang: Lang;
      pieces: Int16Array[];
      /** Hear each piece as one phrase, instead of finding the sentences in it. */
      phrase: boolean;
      beam?: number;
      /** Optional pre-unpacked model bytes if switching to a new language. */
      modelBytes?: Uint8Array;
    };

export type SpeechReply =
  /** Seconds of sound done so far. */
  | { type: "progress"; seconds: number }
  /** The words of each piece, timed from its start. */
  | { type: "words"; words: RawWord[][] }
  | { type: "error"; message: string };

const post = (reply: SpeechReply) => postMessage(reply);

let enginePromise: Promise<Engine> | undefined;
let vadPromise: Promise<Uint8Array> | undefined;
let active: { lang: Lang; recognizer: Recognizer } | null = null;
let loading: Promise<Recognizer> = Promise.resolve(null as unknown as Recognizer);
let pcmFloat = new Float32Array(0);

function getEngine(wasm?: WebAssembly.Module): Promise<Engine> {
  enginePromise ??= (wasm ? Engine.create(wasm) : loadEngine().then(Engine.create)).catch((error) => {
    enginePromise = undefined;
    throw error;
  });
  return enginePromise;
}

function getVad(vad?: Uint8Array): Promise<Uint8Array> {
  vadPromise ??= (vad ? Promise.resolve(vad) : loadModel("vad")).catch((error) => {
    vadPromise = undefined;
    throw error;
  });
  return vadPromise;
}

/** Ensures `lang` is the single loaded recognizer in this worker, freeing any previous language first. */
function ensureRecognizer(lang: Lang, preloaded?: Uint8Array): Promise<Recognizer> {
  const next = loading
    .catch(() => {})
    .then(async () => {
      if (active?.lang === lang) return active.recognizer;
      const [engine, vad, model, phrases] = await Promise.all([
        getEngine(),
        getVad(),
        preloaded ? Promise.resolve(preloaded) : loadModel(lang),
        lang === "ar" ? loadModel("phrases") : undefined,
      ]);
      if (active) {
        active.recognizer.free();
        active = null;
      }
      const recognizer = engine.loadRecognizer(model, vad, phrases);
      active = { lang, recognizer };
      return recognizer;
    });
  loading = next;
  return next;
}

/** Fast Int16 -> Float32 conversion with DC removal and quiet-audio gain boost, reusing a worker-local scratch buffer. */
function toFloats(pcm: Int16Array): Float32Array {
  if (pcmFloat.length < pcm.length) pcmFloat = new Float32Array(pcm.length);
  return conditionAudio(pcm, pcmFloat);
}

addEventListener("message", async ({ data }: MessageEvent<SpeechRequest>) => {
  if (data.type === "init") {
    if (data.wasm) void getEngine(data.wasm).catch(() => {});
    if (data.vad) void getVad(data.vad).catch(() => {});
    if (data.model) void ensureRecognizer(data.model.lang, data.model.bytes).catch(() => {});
    return;
  }

  const { lang, pieces, phrase, beam, modelBytes } = data;
  try {
    const r = await ensureRecognizer(lang, modelBytes);
    let before = 0;
    const words = pieces.map((pcm) => {
      const f = toFloats(pcm);
      const heard = phrase
        ? r.decode(f, lang, beam)
        : r.transcribe(f, lang, { beam, onProgress: (s) => post({ type: "progress", seconds: before + s }) });
      before += pcm.length / SAMPLE_RATE;
      if (phrase && pieces.length > 1) post({ type: "progress", seconds: before });
      return heard;
    });
    post({ type: "words", words });
  } catch (error) {
    post({ type: "error", message: error instanceof Error ? error.message : String(error) });
  }
});
