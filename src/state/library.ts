import { CUE_DEFAULTS, type CueOptions } from "../pipeline/cues.ts";
import type { Lang, Word } from "../pipeline/types.ts";
import { STYLE_DEFAULTS, type SubtitleStyle } from "../style/style.ts";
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

export interface Project {
  id: string;
  name: string;
  /** Size of the file in bytes, to recognise it when it is chosen again. */
  size: number;
  /** Where the file is, in browsers that can keep that. */
  link?: FileLink;
  /** Seconds. */
  duration: number;
  /** Size of the picture; none: only sound, shown in a frame of this shape. */
  picture?: { width: number; height: number };
  shape: FrameShape;
  created: number;
  langs: Lang[];
  /** Seconds of the recording that are transcribed. */
  heard: number;
  words: Word[];
  /** Translated tracks keyed by target language. */
  translations?: Partial<Record<Lang, TranslationTrack>>;
  /** Which track is shown in text, subtitles, preview, and export. */
  activeTrack?: TrackId;
  /** Quotations from the Qur'an that were found and are to be left as they were heard: when they start and end. */
  leftAsHeard?: [start: number, end: number][];
  /** Loudness, twenty values a second. */
  peaks: Uint8Array<ArrayBuffer>;
  cues: CueOptions;
  style: SubtitleStyle;
}

export type Summary = Pick<Project, "id" | "name" | "duration" | "created" | "heard"> & { words: number };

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
  const { id, name, duration, created, heard, words } = project;
  const summary: Summary = { id, name, duration, created, heard, words: words.length };
  await transact("readwrite", (projects, summaries) => {
    projects.put(project);
    summaries.put(summary);
    return undefined;
  });
}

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

export interface Settings {
  langs: Lang[];
  fast: boolean;
  shape: FrameShape;
  cues: CueOptions;
  style: SubtitleStyle;
  /** Verses of the Qur'an get their reference after them. */
  cite: boolean;
}

export function loadSettings(): Settings {
  let saved: Partial<Settings> = {};
  try {
    saved = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<Settings>;
  } catch {
    // unreadable or blocked: the defaults will do
  }
  return {
    langs: saved.langs?.length ? saved.langs : ["id", "ar", "en"],
    fast: saved.fast === true,
    shape: saved.shape ?? "16:9",
    cues: { ...CUE_DEFAULTS, ...saved.cues },
    style: { ...STYLE_DEFAULTS, ...saved.style },
    cite: saved.cite !== false,
  };
}

export function saveSettings(change: Partial<Settings>) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...loadSettings(), ...change }));
  } catch {
    // private windows may refuse; then the settings last as long as the page
  }
}
