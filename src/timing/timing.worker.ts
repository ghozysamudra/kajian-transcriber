import { downloadModels, loadModel } from "../models/models.ts";
import { align, type Heard } from "./align.ts";
import type { Chunk } from "./chunks.ts";
import { featuresOf } from "./features.ts";
import { readModel } from "./model.ts";

// Finds when the words of verses are said, apart from the page, so that it stays responsive.

export interface TimingRequest {
  /** 16 kHz mono. */
  sound: Int16Array<ArrayBuffer>;
  said: Chunk["said"];
}

/** Null: the words were not found in the sound. */
export type TimingReply = { heard: Heard[] | null } | { error: string };

/** Kept in the browser like the speech models, but only loaded when there are verses. */
const model = downloadModels(["aligner"])
  .then(() => loadModel("aligner"))
  .then(readModel);
// Whoever asks is told.
model.catch(() => {});

onmessage = async ({ data }: MessageEvent<TimingRequest>) => {
  let reply: TimingReply;
  try {
    const known = await model;
    const said = data.said.map(({ text, ...word }) => ({ ...word, ways: known.waysOf(text) }));
    reply = { heard: align(known, featuresOf(known, data.sound), said) };
  } catch (error) {
    reply = { error: error instanceof Error ? error.message : String(error) };
  }
  postMessage(reply);
};
