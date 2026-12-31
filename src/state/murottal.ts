import type { Word } from "../pipeline/types.ts";
import type { Project } from "./library.ts";
import { ask } from "./quran.ts";
import { putVerses, putVersesAgain, session, showVerses, unplacedIn } from "./session.ts";
import { createStore } from "./store.ts";

// In a recording that is a recitation, the verses take the place of what was heard by themselves. While it is being heard,
// they are followed again and again, as what comes later may tell which surah it is. The last time is a step to undo.

/** Told once the verses are in place: the words that are there now, or why there are none. */
type Outcome = { words: Word[] } | { error: Error };
export const placement = createStore<{ latest: Outcome | null }>({ latest: null });

/** While a recording is being heard, following the verses takes at most this part of the time. */
const SHARE = 0.1;
const LAG = 600;

/** What was followed last: for this part of the project, and so many of the words that were heard. */
let followed: { since?: object; count: number; words: Word[] } = { count: 0, words: [] };
let timer: ReturnType<typeof setTimeout> | undefined;
let running: Promise<void> | undefined;
let took = 0;

async function follow({ id, murottal }: Project & { murottal: NonNullable<Project["murottal"]> }, unplaced: Word[]) {
  const { surah, heard, since } = murottal;
  const begin = performance.now();
  const reply = await ask({ recited: unplaced, surah, from: since?.words });
  took = performance.now() - begin;
  const now = session.get().project;
  if (now?.id !== id || now.murottal?.since !== since || !("words" in reply)) return;
  followed = { since, count: heard.length, words: reply.words };
  showVerses(reply.words, heard.length);
}

function onChange() {
  const { project, progress } = session.get();
  const since = project?.murottal?.since;
  if (!project?.murottal || !since) {
    clearTimeout(timer);
    timer = undefined;
    return;
  }
  if (running) return;
  const { heard } = project.murottal;
  const isUpToDate = followed.since === since && followed.count === heard.length;
  const over = progress === null;
  if (over && (isUpToDate || heard.length === since.heard)) {
    const words = isUpToDate ? followed.words : [];
    putVerses(words);
    if (heard.length > since.heard) placement.set({ latest: { words: session.get().project?.words ?? [] } });
    return;
  }
  if (isUpToDate || heard.length === since.heard || (timer !== undefined && !over)) return;
  const start = () => {
    clearTimeout(timer);
    timer = undefined;
    const { project } = session.get();
    if (running || !project?.murottal?.since) return;
    const { id, murottal } = project;
    running = follow({ ...project, murottal }, unplacedIn(project))
      .catch((error) => {
        const now = session.get();
        // The next words try again; without any, what was heard stays.
        if (now.project?.id !== id || now.progress !== null) return;
        putVerses(null);
        placement.set({ latest: { error: error instanceof Error ? error : new Error(String(error)) } });
      })
      .then(() => {
        running = undefined;
        onChange();
      });
  };
  if (over) start();
  else timer = setTimeout(start, Math.max(LAG, took / SHARE));
}
session.subscribe(onChange);
onChange();

/** Waits until the verses are in place, unless the recording is still being heard. */
export async function versesPlaced(): Promise<void> {
  onChange();
  while (running && session.get().progress === null) await running;
}

/** Follows the whole recitation again: one surah, or whatever is found. Takes the place of all that was changed by hand. */
export async function placeAgain(surah: number | undefined): Promise<void> {
  const { project } = session.get();
  if (!project?.murottal) return;
  const { heard } = project.murottal;
  const reply = await ask({ recited: heard, surah });
  const now = session.get().project;
  if (now?.id !== project.id || now.murottal?.heard !== heard || !("words" in reply)) return;
  putVersesAgain(reply.words, surah);
  placement.set({ latest: { words: reply.words } });
}

/** The words of a verse, as "2:183", or of the basmalah in front of a surah, "2:0". */
export async function textsOf(refs: string[]): Promise<string[][]> {
  const reply = await ask({ texts: refs });
  return "texts" in reply ? reply.texts : [];
}
