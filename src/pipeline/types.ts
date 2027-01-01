/** The languages the three speech models are used for. */
export type Lang = "id" | "ar" | "en";
export const LANGS: readonly Lang[] = ["id", "ar", "en"];

export const LANG_NAMES: Record<Lang, string> = { id: "Indonesian", ar: "Arabic", en: "English" };

/** A word of the finished transcript. Times in seconds from the start of the recording. */
export interface Word {
  text: string;
  start: number;
  end: number;
  lang: Lang;
  /** Mean log-probability the model gave it (0: certain). */
  conf: number;
  /** The first word of a paragraph. */
  para?: boolean;
  /** Set by hand: this word starts a new subtitle, or stays with the one before it. */
  cue?: "new" | "same";
  /** Belongs to a verse of the Qur'an, or is the reference to it: the surah and the verse, as "2:183". */
  quran?: string;
  /** Said again within a verse. It is only kept until the verse is timed, and tells what else is heard there. */
  again?: boolean;
  /** When else it is said: a reciter goes back within a verse, to take it up again after a breath. */
  repeats?: Stretch[];
  /** Its place in the verse, from 0, where some of that is said again. */
  at?: number;
  /** How a word of a verse is written where that is shown, if not as in `text`; "": the word before it says this one too. Never kept. */
  written?: string;
  /** Whether its times were found in the sound, as those of verses are; false: they couldn't be. Or they were set by hand. */
  timed?: boolean | "hand";
  /** Nobody heard it where it is: until it is timed, its times are only a guess. */
  guessed?: boolean;
}

/** What each model heard over the same audio. */
export type Hypotheses = Partial<Record<Lang, HypWord[]>>;

export interface HypWord {
  text: string;
  start: number;
  end: number;
  conf: number;
  /** Log-probability of an Arabic word after the words before it: how far it is what Arabic usually says. */
  lm?: number;
  /** Its place, from 0, in a formula that the model shortened to one word: "SAW". */
  formula?: number;
}

/** One stretch of speech in one language. */
export interface Span {
  lang: Lang;
  start: number;
  end: number;
}

export interface Stretch {
  start: number;
  end: number;
}
