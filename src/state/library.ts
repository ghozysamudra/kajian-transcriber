import type { Effect } from "../media/effect.ts";
import type { Clip } from "../pipeline/clips.ts";
import { CUE_DEFAULTS, type CueOptions } from "../pipeline/cues.ts";
import type { Lang, Word } from "../pipeline/types.ts";
import type { Background } from "../scene/background.ts";
import type { Layer } from "../scene/scene.ts";
import { PRESETS, STYLE_DEFAULTS, type SubtitleStyle, upToDate } from "../style/style.ts";
import { heardOf, lengthOf } from "./cut.ts";
import type { FileLink } from "./link.ts";

// Transcripts are kept in the browser's database, so nothing is lost when the page is closed. The recording itself is
// not copied; where the browser allows it, a link to the file is kept, otherwise it has to be chosen again to be played.

export type FrameShape = "16:9" | "9:16" | "1:1";

export type TrackId = "original" | Lang;

export interface TranslationTrack {
  lang: Lang;
  words: Word[];
  /** Source segment hash -> translated text, used to skip unchanged segments on re-translate. */
  cache: Record<string, string>;
  model: string;
  updated: number;
}

/** What is transcribed: a talk in up to three languages, or a recitation of the Qur'an, whose text is known. */
export type Mode = "kajian" | "murottal";

/** What there is to know about a recitation besides its words. */
export interface Murottal {
  /** The surah, if somebody said which one it is. */
  surah?: number;
  /** All that was heard, before the verses took its place. */
  heard: Word[];
  /** Set until the verses are in place: how many words were there before, and how much of `heard` belongs to these. */
  since?: { words: number; heard: number };
}

/** Words in the parts of a recording that were cut away, with the times of the file. */
export interface CutAway {
  words: Word[];
  /** Those of a recitation, before the verses took their place. */
  heard?: Word[];
  translations?: Partial<Record<Lang, Word[]>>;
}

export interface Project {
  id: string;
  name: string;
  /** Size of the file in bytes, to recognise it when it is chosen again. */
  size: number;
  /** Where the file is, in browsers that can keep that. */
  link?: FileLink;
  /** How long the file is (s). */
  duration: number;
  /** The parts of the file that are kept; none: all of it. Words have the times of what comes out, see cut.ts. */
  clips?: Clip[];
  cutAway?: CutAway;
  /** Size of the picture; none: only sound, shown in a frame of this shape. */
  picture?: { width: number; height: number };
  shape: FrameShape;
  /** The picture too is shown in a frame of this shape, not in one of its own. */
  framed?: boolean;
  /** What is behind the picture and around it. */
  background?: Background;
  /** Images and videos on it, from the back to the front; also the picture itself, once it isn't just at the back. */
  layers?: Layer[];
  /** What is done to the sound of a recitation. */
  effect?: Effect;
  created: number;
  langs: Lang[];
  /** Seconds of the file that are transcribed. */
  heard: number;
  words: Word[];
  /** Set in a recitation. */
  murottal?: Murottal;
  /** Translated tracks keyed by target language. */
  translations?: Partial<Record<Lang, TranslationTrack>>;
  /** Which track is shown in text, subtitles, preview, and export. */
  activeTrack?: TrackId;
  /** Which one stands below it in subtitles and files, if two languages are wanted; see `secondTrackOf`. */
  second?: TrackId;
  /** Quotations from the Qur'an that were found and are to be left as they were heard: when they start and end. */
  leftAsHeard?: [start: number, end: number][];
  /** Loudness of the file, twenty values a second. */
  peaks: Uint8Array<ArrayBuffer>;
  cues: CueOptions;
  style: SubtitleStyle;
}

/** How long a recording is and how much of that is transcribed, both without what was cut away. */
export type Summary = Pick<Project, "id" | "name" | "duration" | "created" | "heard"> & { words: number; mode?: Mode };

const open = (() => {
  let db: Promise<IDBDatabase> | undefined;
  return () => {
    db ??= new Promise((resolve, reject) => {
      const request = indexedDB.open("kajian", 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore("projects", { keyPath: "id" });
        request.result.createObjectStore("summaries", { keyPath: "id" });
      };
      request.onsuccess = () => {
        // The browser closes it when the user clears the data of the page.
        request.result.onclose = () => (db = undefined);
        resolve(request.result);
      };
      request.onerror = () => reject(request.error);
    });
    return db;
  };
})();

async function transact<T>(mode: IDBTransactionMode, use: (projects: IDBObjectStore, summaries: IDBObjectStore) => IDBRequest<T> | undefined): Promise<T | undefined> {
  const transaction = (await open()).transaction(["projects", "summaries"], mode);
  const request = use(transaction.objectStore("projects"), transaction.objectStore("summaries"));
  await new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = transaction.onerror = () => reject(transaction.error);
  });
  return request?.result;
}

export async function saveProject(project: Project): Promise<void> {
  const { id, name, created, words, murottal } = project;
  const summary: Summary = { id, name, duration: lengthOf(project), created, heard: heardOf(project), words: words.length, mode: murottal ? "murottal" : "kajian" };
  await transact("readwrite", (projects, summaries) => {
    projects.put(project);
    summaries.put(summary);
    return undefined;
  });
}

/** Which transcripts there are; unlike the list, this fails when they can't be read. */
export const projectIds = async () => new Set(await transact("readonly", (_, summaries) => summaries.getAllKeys()));

export async function listProjects(): Promise<Summary[]> {
  const list = await transact<Summary[]>("readonly", (_, summaries) => summaries.getAll()).catch(() => []);
  return (list ?? []).sort((a, b) => b.created - a.created);
}

export async function openProject(id: string): Promise<Project | undefined> {
  const project = await transact<Project>("readonly", (projects) => projects.get(id));
  // Settings that are newer than the saved transcript get their defaults.
  return project && { ...project, cues: { ...CUE_DEFAULTS, ...project.cues }, style: { ...STYLE_DEFAULTS, ...project.style } };
}

export async function deleteProject(id: string): Promise<void> {
  await transact("readwrite", (projects, summaries) => {
    projects.delete(id);
    summaries.delete(id);
    return undefined;
  });
}

// What was chosen last is a good start for the next recording.

const KEY = "kajian-settings";

/** How subtitles are made, how they look, and how what is said sounds. */
export interface Appearance {
  cues: CueOptions;
  style: SubtitleStyle;
  /** What is behind them where there is no picture. */
  background?: Background;
  /** Only recitations have one. */
  effect?: Effect;
}

export interface Settings extends Appearance {
  mode: Mode;
  langs: Lang[];
  fast: boolean;
  shape: FrameShape;
  /** Those of recitations look different. */
  murottal: Appearance;
  /** Verses of the Qur'an get their reference after them. */
  cite: boolean;
}

/** Changes when what was saved before has to be read in another way. */
const FORMAT = 3;

const RECITATION = { ...STYLE_DEFAULTS, ...PRESETS.find(({ name }) => name === "Recitation")?.look };

export function loadSettings(): Settings {
  let saved: Partial<Omit<Settings, "murottal"> & { murottal: Partial<Appearance>; format: number }> = {};
  try {
    saved = JSON.parse(localStorage.getItem(KEY) ?? "{}") as typeof saved;
  } catch {
    // unreadable or blocked: the defaults will do
  }
  if (saved.style) saved.style = upToDate(saved.style, saved.format);
  if (saved.murottal?.style) saved.murottal.style = upToDate(saved.murottal.style, saved.format);
  return {
    mode: saved.mode === "murottal" ? "murottal" : "kajian",
    langs: saved.langs?.length ? saved.langs : ["id", "ar", "en"],
    fast: saved.fast === true,
    shape: saved.shape ?? "16:9",
    cues: { ...CUE_DEFAULTS, ...saved.cues },
    style: { ...STYLE_DEFAULTS, ...saved.style },
    background: saved.background,
    murottal: {
      cues: { ...CUE_DEFAULTS, ...saved.murottal?.cues },
      style: { ...RECITATION, ...saved.murottal?.style },
      background: saved.murottal?.background,
      effect: saved.murottal?.effect,
    },
    cite: saved.cite !== false,
  };
}

export function saveSettings(change: Partial<Settings>) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...loadSettings(), ...change, format: FORMAT }));
  } catch {
    // private windows may refuse; then the settings last as long as the page
  }
}
