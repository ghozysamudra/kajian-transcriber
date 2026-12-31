import { buildCues, type Cue, CUE_DEFAULTS, type CueOptions } from "../pipeline/cues.ts";
import type { Word } from "../pipeline/types.ts";
import type { Project, TrackId } from "./library.ts";
import { useSession } from "./session.ts";

/** Subtitles only make sense with the words they were made from, so the two stay together. */
export interface Subtitles {
  words: Word[];
  options: CueOptions;
  cues: Cue[];
}

const NONE: Word[] = [];
let last: Subtitles = { words: NONE, options: CUE_DEFAULTS, cues: [] };

/** Resolves the active track, falling back to `"original"` if that translation does not exist. */
export function activeTrackOf(project: Project | null): TrackId {
  const track = project?.activeTrack;
  if (!track || track === "original") return "original";
  return project.translations?.[track] ? track : "original";
}

/** The words currently shown in transcript, subtitles, preview, and export. */
export function activeWordsOf(project: Project | null): Word[] {
  if (!project) return NONE;
  const track = activeTrackOf(project);
  if (track === "original") return project.words;
  return project.translations?.[track]?.words ?? project.words;
}

/** The subtitles of a transcript; built once however many components ask for them. */
export function subtitlesOf(words: Word[], options: CueOptions): Subtitles {
  if (last.words !== words || last.options !== options) last = { words, options, cues: buildCues(words, options) };
  return last;
}

export const useActiveTrack = (): TrackId => useSession((s) => activeTrackOf(s.project));
export const useOriginalWords = () => useSession((s) => s.project?.words ?? NONE);
export const useWords = () => useSession((s) => activeWordsOf(s.project));
export const useCueOptions = () => useSession((s) => s.project?.cues ?? CUE_DEFAULTS);
export const useSubtitles = () => subtitlesOf(useWords(), useCueOptions());
