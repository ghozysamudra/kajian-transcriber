import { useMemo } from "react";
import { type Commentary, type Facts, NO_COMMENTARY } from "../pipeline/ayahs.ts";
import { buildCues, type Cue, CUE_DEFAULTS, type CueOptions } from "../pipeline/cues.ts";
import { findRecitation, NO_RECITATION, type Recitation } from "../pipeline/recitation.ts";
import { LANGS, type Stretch, type Word } from "../pipeline/types.ts";
import { getLocale, useLocale } from "../app/i18n.ts";
import { citationLang } from "../quran/quote.ts";
import { inWriting, writingOf } from "../quran/writing.ts";
import { ARABIC_FONTS, arabicFont, canWrite, type Font, quranFont } from "../style/fonts.ts";
import type { SubtitleStyle } from "../style/style.ts";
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
let last: Subtitles & { recitation: Recitation; commentary: Commentary; second?: Word[] } = {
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

/** The words of a track; those of the original, where there is no such translation. */
export const wordsOf = ({ words, translations }: Pick<Project, "words" | "translations">, track: TrackId): Word[] =>
  track === "original" ? words : (translations?.[track]?.words ?? words);

/** The words of the track that is shown, as they are kept: this is what can be changed and searched. */
export const activeWordsOf = (project: Project | null): Word[] => (project ? wordsOf(project, activeTrackOf(project)) : NONE);

const shown = new WeakMap<Word[], { writing: string; ayahs: ReadonlyMap<string, Facts>; words: Word[] }>();

/** Words of a transcript with its verses written in the way that was chosen; the same ones as long as nothing changes. */
function inWritingOf({ cues }: Project, words: Word[]): Word[] {
  const writing = writingOf(cues);
  if (writing === null) return words;
  const { ayahs } = facts.get();
  const last = shown.get(words);
  if (last?.writing === writing && last.ayahs === ayahs) return last.words;
  const next = inWriting(words, ayahs, writing);
  shown.set(words, { writing, ayahs, words: next });
  return next;
}

/** The words as transcript, subtitles, preview and exports show them. */
export const shownWordsOf = (project: Project | null): Word[] => (project ? inWritingOf(project, activeWordsOf(project)) : NONE);

const quoting = new WeakMap<Word[], boolean>();
/** Whether there are verses of the Qur'an in a transcript. */
function hasVerses({ words }: Project): boolean {
  const known = quoting.get(words) ?? words.some((w) => w.quran);
  quoting.set(words, known);
  return known;
}

const adapted = new WeakMap<SubtitleStyle, SubtitleStyle>();
/** The style that the subtitles are shown in. Where its font doesn't have all signs of the verses, it's one that does; the choice is kept. */
export function styleOf(project: Project, style = project.style): SubtitleStyle {
  if (canWrite(arabicFont(style.arabicFont), project.cues) || !hasVerses(project)) return style;
  const own = adapted.get(style) ?? { ...style, arabicFont: quranFont(project.cues).name };
  adapted.set(style, own);
  return own;
}

/**
 * The track that stands below the active one, or null if only one is wanted. If the one that was chosen for that is gone,
 * or is the active one now, it's the original, or what there is beside it.
 */
export function secondTrackOf(project: Project | null): TrackId | null {
  if (!project?.second) return null;
  const active = activeTrackOf(project);
  const others = [project.second, "original" as const, ...LANGS].filter((track) => track !== active);
  return others.find((track) => track === "original" || project.translations?.[track]) ?? null;
}

/** What the second track says, if there is one. */
export function secondWordsOf(project: Project | null): Word[] | undefined {
  const track = secondTrackOf(project);
  return project && track ? inWritingOf(project, wordsOf(project, track)) : undefined;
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

/** The language(s) of what stands below a verse, and what is known about the verses. By itself, it's that of what is below everything else. */
export function commentaryOf(project: Project): Commentary {
  const { meaning } = project.cues;
  const second = secondTrackOf(project);
  if (meaning === "id+en") return { lang: "id", secondLang: "en", translated: true, facts: facts.get().ayahs };
  if (meaning === "en+id") return { lang: "en", secondLang: "id", translated: true, facts: facts.get().ayahs };
  const lang = meaning === "id" || meaning === "en" ? meaning : second === "id" || second === "en" ? second : spokenLang(project);
  return { lang, translated: meaning !== "none", facts: facts.get().ayahs };
}

/** The subtitles of the track that is shown, with the second one below it; built once however many components ask for them. */
export function subtitlesOf(project: Project | null): Subtitles {
  const words = shownWordsOf(project);
  const options = project?.cues ?? CUE_DEFAULTS;
  const recitation = project ? recitationOf(project) : NO_RECITATION;
  const commentary = project ? commentaryOf(project) : NO_COMMENTARY;
  const second = secondWordsOf(project);
  // Whether a translation is wanted is one of the options.
  const same =
    last.commentary.lang === commentary.lang &&
    last.commentary.secondLang === commentary.secondLang &&
    last.commentary.facts === commentary.facts;
  if (last.words !== words || last.options !== options || last.recitation !== recitation || last.second !== second || !same) {
    last = { words, options, recitation, commentary, second, cues: buildCues(words, options, recitation, commentary, second) };
  }
  return last;
}

export const useActiveTrack = (): TrackId => useSession((s) => activeTrackOf(s.project));
export const useSecondTrack = (): TrackId | null => useSession((s) => secondTrackOf(s.project));
export const useOriginalWords = () => useSession((s) => s.project?.words ?? NONE);
export const useWords = () => useSession((s) => activeWordsOf(s.project));
export function useShownWords(): Word[] {
  // They also change when a text of the Qur'an has been loaded.
  useStore(facts, (s) => s.ayahs);
  return useSession((s) => shownWordsOf(s.project));
}
/** The fonts that have all signs which Arabic in the subtitles is written with. */
export function useArabicFonts(): readonly Font[] {
  const options = useCueOptions();
  const verses = useSession((s) => s.project !== null && hasVerses(s.project));
  return useMemo(() => (verses ? ARABIC_FONTS.filter((font) => canWrite(font, options)) : ARABIC_FONTS), [options, verses]);
}
/** The font for verses wherever the look of the subtitles doesn't matter. */
export const useQuranFont = () => useSession((s) => quranFont(s.project?.cues ?? CUE_DEFAULTS));
export const useCueOptions = () => useSession((s) => s.project?.cues ?? CUE_DEFAULTS);
export function useSubtitles(): Subtitles {
  // They also change when a translation has been loaded.
  useStore(facts, (s) => s.ayahs);
  useLocale();
  return useSession((s) => subtitlesOf(s.project));
}
