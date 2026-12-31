import { buildCues, type Cue, CUE_DEFAULTS, type CueOptions } from "../pipeline/cues.ts";
import type { Word } from "../pipeline/types.ts";
import { useSession } from "./session.ts";

/** Subtitles only make sense with the words they were made from, so the two stay together. */
export interface Subtitles {
  words: Word[];
  options: CueOptions;
  cues: Cue[];
}

const NONE: Word[] = [];
let last: Subtitles = { words: NONE, options: CUE_DEFAULTS, cues: [] };

/** The subtitles of a transcript; built once however many components ask for them. */
export function subtitlesOf(words: Word[], options: CueOptions): Subtitles {
  if (last.words !== words || last.options !== options) last = { words, options, cues: buildCues(words, options) };
  return last;
}

export const useWords = () => useSession((s) => s.project?.words ?? NONE);
export const useCueOptions = () => useSession((s) => s.project?.cues ?? CUE_DEFAULTS);
export const useSubtitles = () => subtitlesOf(useWords(), useCueOptions());
