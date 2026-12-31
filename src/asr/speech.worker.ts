import { Engine, type RawWord, type Recognizer, SAMPLE_RATE } from "../engine/wasm.ts";
import { loadEngine, loadModel } from "../models/models.ts";
import type { Lang } from "../pipeline/types.ts";

// One speech recognizer per language, loaded when it is first needed. The app runs several of these workers.

export interface SpeechRequest {
  lang: Lang;
  pieces: Int16Array[];
  /** Hear each piece as one phrase, instead of finding the sentences in it. */
  phrase: boolean;
}

export type SpeechReply =
  /** Seconds of sound done so far. */
  | { type: "progress"; seconds: number }
  /** The words of each piece, timed from its start. */
  | { type: "words"; words: RawWord[][] }
  | { type: "error"; message: string };

const post = (reply: SpeechReply) => postMessage(reply);

const engine = Promise.all([loadEngine().then(Engine.create), loadModel("vad")]);
engine.catch(() => {});
const recognizers = new Map<Lang, Promise<Recognizer>>();

function recognizer(lang: Lang): Promise<Recognizer> {
  let r = recognizers.get(lang);
  if (!r) {
    r = Promise.all([engine, loadModel(lang)]).then(([[e, vad], model]) => e.loadRecognizer(model, vad));
    recognizers.set(lang, r);
  }
  return r;
}

const floats = (pcm: Int16Array) => Float32Array.from(pcm, (s) => s / 32768);

addEventListener("message", async ({ data: { lang, pieces, phrase } }: MessageEvent<SpeechRequest>) => {
  try {
    const r = await recognizer(lang);
    let before = 0;
    const words = pieces.map((pcm) => {
      const heard = phrase ? r.decode(floats(pcm), lang) : r.transcribe(floats(pcm), lang, { onProgress: (s) => post({ type: "progress", seconds: before + s }) });
      before += pcm.length / SAMPLE_RATE;
      return heard;
    });
    post({ type: "words", words });
  } catch (error) {
    post({ type: "error", message: error instanceof Error ? error.message : String(error) });
  }
});
