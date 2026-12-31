import { buildCues, type Cue, CUE_DEFAULTS, type CueOptions } from "../pipeline/cues.ts";
import { findRecitation, NO_RECITATION, type Recitation } from "../pipeline/recitation.ts";
import type { Stretch, Word } from "../pipeline/types.ts";
import type { Project, TrackId } from "./library.ts";
import { useSession } from "./session.ts";

/** Subtitles only make sense with the words they were made from, so the two stay together. */
export interface Subtitles {
  words: Word[];
  options: CueOptions;
  cues: Cue[];
}

const NONE: Word[] = [];
let last: Subtitles & { recitation: Recitation } = { words: NONE, options: CUE_DEFAULTS, recitation: NO_RECITATION, cues: [] };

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

let heard: { words?: Word[]; peaks?: Uint8Array; recitation: Recitation } = { recitation: NO_RECITATION };
const alike = (a: Stretch[], b: Stretch[]) => a.length === b.length && a.every(({ start, end }, i) => start === b[i].start && end === b[i].end);

/** The recitation in the recording. It stays the same object while more of the file is read, so the subtitles do too. */
function recitationOf({ words, peaks }: Project): Recitation {
  if (heard.words !== words || heard.peaks !== peaks) {
    const [old, next] = [heard.recitation, findRecitation(words, peaks)];
    heard = { words, peaks, recitation: alike(old.held, next.held) && alike(old.verses, next.verses) ? old : next };
  }
  return heard.recitation;
}

/** The subtitles of the track that is shown; built once however many components ask for them. */
export function subtitlesOf(project: Project | null): Subtitles {
  const words = activeWordsOf(project);
  const options = project?.cues ?? CUE_DEFAULTS;
  const recitation = project ? recitationOf(project) : NO_RECITATION;
  if (last.words !== words || last.options !== options || last.recitation !== recitation) {
    last = { words, options, recitation, cues: buildCues(words, options, recitation) };
  }
  return last;
}

export const useActiveTrack = (): TrackId => useSession((s) => activeTrackOf(s.project));
export const useOriginalWords = () => useSession((s) => s.project?.words ?? NONE);
export const useWords = () => useSession((s) => activeWordsOf(s.project));
export const useCueOptions = () => useSession((s) => s.project?.cues ?? CUE_DEFAULTS);
export const useSubtitles = (): Subtitles => useSession((s) => subtitlesOf(s.project));
