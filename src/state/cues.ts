import { type Commentary, NO_COMMENTARY } from "../pipeline/ayahs.ts";
import { buildCues, type Cue, CUE_DEFAULTS, type CueOptions } from "../pipeline/cues.ts";
import { findRecitation, NO_RECITATION, type Recitation } from "../pipeline/recitation.ts";
import type { Stretch, Word } from "../pipeline/types.ts";
import { getLocale, useLocale } from "../app/i18n.ts";
import { citationLang } from "../quran/quote.ts";
import { facts } from "./facts.ts";
import type { Project, TrackId } from "./library.ts";
import { peaksOf } from "./cut.ts";
import { useSession } from "./session.ts";
import { useStore } from "./store.ts";

/** Subtitles only make sense with the words they were made from, so the two stay together. */
export interface Subtitles {
  words: Word[];
  options: CueOptions;
  cues: Cue[];
}

const NONE: Word[] = [];
let last: Subtitles & { recitation: Recitation; commentary: Commentary } = {
  words: NONE,
  options: CUE_DEFAULTS,
  recitation: NO_RECITATION,
  commentary: NO_COMMENTARY,
  cues: [],
};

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
function recitationOf(project: Project): Recitation {
  const { words } = project;
  const peaks = peaksOf(project);
  if (heard.words !== words || heard.peaks !== peaks) {
    const [old, next] = [heard.recitation, findRecitation(words, peaks)];
    heard = { words, peaks, recitation: alike(old.held, next.held) && alike(old.verses, next.verses) ? old : next };
  }
  return heard.recitation;
}

let spoken: { words?: Word[]; locale?: string; lang: "id" | "en" } = { lang: "id" };

/** The language that is spoken around the verses in a recording. */
function spokenLang({ words }: Project): "id" | "en" {
  const locale = getLocale();
  if (spoken.words !== words || spoken.locale !== locale) spoken = { words, locale, lang: citationLang(words, locale) };
  return spoken.lang;
}

/** The language of what stands below a verse, and what is known about the verses. */
export function commentaryOf(project: Project): Commentary {
  const { meaning } = project.cues;
  const lang = meaning === "id" || meaning === "en" ? meaning : spokenLang(project);
  return { lang, translated: meaning !== "none", facts: facts.get().ayahs };
}

/** The subtitles of the track that is shown; built once however many components ask for them. */
export function subtitlesOf(project: Project | null): Subtitles {
  const words = activeWordsOf(project);
  const options = project?.cues ?? CUE_DEFAULTS;
  const recitation = project ? recitationOf(project) : NO_RECITATION;
  const commentary = project ? commentaryOf(project) : NO_COMMENTARY;
  // Whether a translation is wanted is one of the options.
  const same = last.commentary.lang === commentary.lang && last.commentary.facts === commentary.facts;
  if (last.words !== words || last.options !== options || last.recitation !== recitation || !same) {
    last = { words, options, recitation, commentary, cues: buildCues(words, options, recitation, commentary) };
  }
  return last;
}

export const useActiveTrack = (): TrackId => useSession((s) => activeTrackOf(s.project));
export const useOriginalWords = () => useSession((s) => s.project?.words ?? NONE);
export const useWords = () => useSession((s) => activeWordsOf(s.project));
export const useCueOptions = () => useSession((s) => s.project?.cues ?? CUE_DEFAULTS);
export function useSubtitles(): Subtitles {
  // They also change when a translation has been loaded.
  useStore(facts, (s) => s.ayahs);
  useLocale();
  return useSession((s) => subtitlesOf(s.project));
}
