import { voiceUntil } from "../pipeline/recitation.ts";
import type { Word } from "../pipeline/types.ts";
import type { Heard } from "../timing/align.ts";
import { type Chunk, nextChunk, timedBy, untimed } from "../timing/chunks.ts";
import type { TimingReply, TimingRequest } from "../timing/timing.worker.ts";
import { peaksOf } from "./cut.ts";
import type { Project } from "./library.ts";
import { versesPlaced } from "./murottal.ts";
import { currentFile, dropRepeats, isLocked, session, setTimes, soundBetween } from "./session.ts";
import { createStore, useStore } from "./store.ts";

// Verses that were put in place have the times at which their words were recognized, which is late. As their text is
// known, the sound tells when each word really starts. That happens by itself, whenever there are such verses.

interface Timing {
  /** How much of it is done (0..1), once it takes long enough to mention it. */
  progress: number | null;
  /** The model could not be loaded. */
  failed: boolean;
}

const timing = createStore<Timing>({ progress: null, failed: false });
export const useTiming = <S>(select: (state: Timing) => S) => useStore(timing, select);

const LONG = 1000;

// The worker

let worker: Worker | null = null;
let giveUp: ((error: Error) => void) | undefined;

function stopWorker() {
  worker?.terminate();
  worker = null;
  giveUp?.(new Error("Stopped."));
}

class ModelError extends Error {}

function listen(sound: Int16Array<ArrayBuffer>, said: Chunk["said"]): Promise<Heard[] | null> {
  worker ??= new Worker(new URL("../timing/timing.worker.ts", import.meta.url), { type: "module", name: "timing" });
  const asked = worker;
  return new Promise((resolve, reject) => {
    giveUp = reject;
    asked.onmessage = ({ data }: MessageEvent<TimingReply>) => ("error" in data ? reject(new ModelError(data.error)) : resolve(data.heard));
    asked.onerror = (event) => reject(new ModelError(event.message || "The verses could not be timed."));
    asked.postMessage({ sound, said } satisfies TimingRequest, [sound.buffer]);
  });
}

// Going through the verses

/** What took the place of a word, for when undoing brings that back. */
const known = new WeakMap<Word, Word>();

/** What was looked at last, unless that is still going on. There is nothing more to do for it, or it failed. */
let settled: { words?: Word[]; source?: string | null } = {};
let running: Promise<void> | undefined;

/** Times the verses in the project, some words at a time, until all are done or it is closed. */
async function run(id: string) {
  const begin = performance.now();
  let total = 0;
  for (;;) {
    const { project, source } = session.get();
    if (project?.id !== id || isLocked(project)) return;
    const { words } = project;
    const peaks = peaksOf(project);
    settled = { words, source };
    if (words.some((w) => known.has(w))) {
      setTimes(known);
      continue;
    }
    const chunk = nextChunk(words);
    if (!chunk) return dropRepeats();
    const left = untimed(words);
    total = Math.max(total, left);
    if (performance.now() - begin > LONG) timing.set({ progress: 1 - left / total });

    const sound = isOwnFile(project) ? await soundBetween(chunk.start, chunk.end) : null;
    if (!sound) throw new Error("The recording is not there.");
    if (session.get().project?.id !== id) return;
    const heard = await listen(sound, chunk.said);
    for (const [word, timed] of timedBy(words, chunk, heard, (w) => voiceUntil(peaks, w))) known.set(word, timed);
  }
}

const isDone = (words: Word[]) => !nextChunk(words) && !words.some((w) => w.again);

/** Another file may be played with a transcript, but the times are those of the one it was made from. */
const isOwnFile = ({ size }: Project) => currentFile()?.size === size;

function onChange() {
  const { project, source } = session.get();
  if (!project && worker) stopWorker();
  if (!project && timing.get().failed) timing.set({ failed: false });
  // The verses of a recitation have to be in place first.
  if (running || !project || !source || isLocked(project) || (settled.words === project.words && settled.source === source)) return;
  settled = { words: project.words, source };
  if (isDone(project.words)) return;

  const mention = setTimeout(() => timing.set({ progress: timing.get().progress ?? 0 }), LONG);
  running = Promise.resolve()
    .then(() => run(project.id))
    .then(() => timing.set({ failed: false }))
    // Without a connection, for one. The times stay as they were recognized, and the next change to the text tries again,
    // with a new worker: that loads the model again.
    .catch((error) => {
      if (session.get().project?.id === project.id) {
        console.warn("The verses keep the times at which they were recognized.", error);
        timing.set({ failed: error instanceof ModelError });
        dropRepeats();
      }
      stopWorker();
    })
    .then(() => {
      clearTimeout(mention);
      timing.set({ progress: null });
      running = undefined;
      onChange();
    });
}
session.subscribe(onChange);
onChange();

/** Waits until the verses have their times, or cannot get them. */
export async function versesTimed(): Promise<void> {
  await versesPlaced();
  settled = {};
  timing.set({ failed: false });
  onChange();
  while (running) await running;
}
