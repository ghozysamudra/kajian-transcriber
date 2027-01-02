import { unzip, zip } from "../export/zip.ts";
import { EFFECT_KINDS, type Effect } from "../media/effect.ts";
import { CUE_DEFAULTS, type CueOptions } from "../pipeline/cues.ts";
import { type Lang, LANGS, type Stretch, type Word } from "../pipeline/types.ts";
import { QURAN_TEXTS } from "../quran/writing.ts";
import type { Background } from "../scene/background.ts";
import { LETTERING, type Lettering } from "../scene/lettering.ts";
import type { Layer } from "../scene/scene.ts";
import { SHADE_SIDES, type Shade } from "../scene/shade.ts";
import { type Place, STYLE_DEFAULTS, type SubtitleStyle } from "../style/style.ts";
import { addedFiles } from "./files.ts";
import type { CutAway, Murottal, Project, TranslationTrack } from "./library.ts";

// A transcript as a file, to be kept elsewhere or opened on another device. It has all that the browser keeps of it, with the
// images and videos that were added, but not the recording: that is large, and whoever made the transcript has it. It is a ZIP
// archive, whose videos are never held in memory.
//
// Such a file can come from anywhere. So everything that is read from it is looked at first: what the app wouldn't have
// written there makes the whole file unusable, and what it doesn't know is left out.

const APP = "kajian-transcriber";
/** One more, once an earlier version of the app would read a backup in the wrong way. */
const FORMAT = 1;
const [MAIN, PEAKS, ADDED] = ["transcript.json", "peaks", "files/"];

/** What files with a backup end in. */
export const BACKUP = ".kajian";

/** `foreign`: it isn't a backup at all. `newer`: an earlier version of the app can't read it. */
export type BackupProblem = "foreign" | "newer" | "damaged";

export class BackupError extends Error {
  reason: BackupProblem;
  constructor(reason: BackupProblem) {
    super(`The backup is ${reason}.`);
    this.reason = reason;
  }
}

/** What a backup has in it: a transcript, and the files on its picture by their names. */
export interface Backup {
  project: Project;
  files: Map<string, Blob>;
}

// What is in a transcript. Each of these gives a value back as far as it is known, or fails.

type Check<T> = (value: unknown) => T;

const damaged = (): never => {
  throw new BackupError("damaged");
};
const entriesOf = (value: unknown) => (typeof value === "object" && value !== null && !Array.isArray(value) ? Object.entries(value) : damaged());

const number: Check<number> = (value) => (typeof value === "number" && Number.isFinite(value) ? value : damaged());
const flag: Check<boolean> = (value) => (typeof value === "boolean" ? value : damaged());
const text: Check<string> = (value) => (typeof value === "string" ? value : damaged());
const like =
  (pattern: RegExp): Check<string> =>
  (value) =>
    pattern.test(text(value)) ? text(value) : damaged();
const either =
  <const T>(...known: readonly T[]): Check<T> =>
  (value) =>
    known.find((one) => one === value) ?? damaged();
const maybe =
  <T>(check: Check<T>): Check<T | undefined> =>
  (value) =>
    value === undefined ? undefined : check(value);
const orNull =
  <T>(check: Check<T>): Check<T | null> =>
  (value) =>
    value === null ? null : check(value);
const list =
  <T>(check: Check<T>): Check<T[]> =>
  (value) =>
    Array.isArray(value) ? value.map(check) : damaged();
/** With `defaults` for what a transcript of an earlier version doesn't have. */
const object =
  <T extends object>(fields: { [K in keyof T]-?: Check<T[K]> }, defaults?: T): Check<T> =>
  (value) => {
    const all: Record<string, unknown> = { ...defaults, ...Object.fromEntries(entriesOf(value)) };
    const known = Object.entries<Check<unknown>>(fields).map(([key, check]) => [key, check(all[key])] as const);
    return Object.fromEntries(known.filter(([, part]) => part !== undefined)) as T;
  };
/** What there is for each of the languages, if there is something. */
const perLang = <T extends object>(check: Check<T>) => object<Partial<Record<Lang, T>>>({ id: maybe(check), ar: maybe(check), en: maybe(check) });

/** Also part of an address, so it can't have a slash, nor only dots. */
const id = like(/^\w[\w.-]{0,63}$/);
const color = like(/^#[\da-f]{3,8}$/i);
const lang = either(...LANGS);
const stretch = object<Stretch>({ start: number, end: number });

const words = list(
  object<Word>({
    text,
    start: number,
    end: number,
    lang,
    // Nothing depends on it, and it isn't a number that can be written when it's infinite.
    conf: (value) => (typeof value === "number" ? value : 0),
    para: maybe(flag),
    cue: maybe(either("new", "same")),
    quran: maybe(like(/^\d{1,3}:\d{1,3}$/)),
    again: maybe(flag),
    repeats: maybe(list(stretch)),
    at: maybe(number),
    written: () => undefined,
    timed: maybe(either<boolean | "hand">(true, false, "hand")),
    guessed: maybe(flag),
  }),
);

const place = {
  align: either("left", "center", "right"),
  x: number,
  y: number,
  width: number,
  isFixed: maybe(flag),
  isAnchored: maybe(flag),
} as const satisfies Record<keyof Place, unknown>;

const style = object<SubtitleStyle>(
  {
    ...place,
    font: text,
    weight: number,
    size: number,
    uppercase: flag,
    color,
    lineHeight: maybe(number),
    letterSpacing: maybe(number),
    arabicFont: text,
    arabicScale: number,
    arabicColor: orNull(color),
    belowScale: number,
    belowColor: orNull(color),
    belowGap: orNull(number),
    secondBelowScale: number,
    secondBelowColor: orNull(color),
    secondBelowItalic: flag,
    secondBelowGap: orNull(number),
    highlight: either("none", "color", "box"),
    highlightColor: color,
    outline: number,
    outlineColor: color,
    shadow: number,
    box: flag,
    boxColor: color,
    boxOpacity: number,
    boxRadius: number,
    boxPadX: number,
    boxPadY: number,
    versePlace: orNull(object<Place>(place)),
    referencePlace: orNull(object<Place>(place)),
    fadeIn: number,
    fadeOut: number,
  },
  STYLE_DEFAULTS,
);

const cues = object<CueOptions>(
  {
    limit: either("words", "characters"),
    maxWords: number,
    maxCharacters: number,
    lines: either(1, 2),
    sentences: flag,
    arabic: flag,
    pause: number,
    minDuration: number,
    ayahs: flag,
    numbers: flag,
    meaning: either("auto", "none", "id", "en", "id+en", "en+id"),
    references: flag,
    quranText: either(...QURAN_TEXTS),
    pauseMarks: flag,
  },
  CUE_DEFAULTS,
);

const lettering = object<Lettering>(
  {
    content: text,
    font: text,
    weight: number,
    size: number,
    uppercase: flag,
    color,
    arabicFont: text,
    arabicScale: number,
    align: place.align,
    lineHeight: number,
    letterSpacing: number,
    outline: number,
    outlineColor: color,
    shadow: number,
    box: flag,
    boxColor: color,
    boxOpacity: number,
    boxRadius: number,
    boxPadX: number,
    boxPadY: number,
    width: orNull(number),
  },
  LETTERING,
);

const layer = object<Layer>({
  id,
  kind: either("recording", "image", "video", "shade", "text"),
  name: text,
  file: maybe(id),
  shade: maybe(object<Shade>({ from: either(...SHADE_SIDES), color, reach: number })),
  text: maybe(lettering),
  width: number,
  height: number,
  x: number,
  y: number,
  scale: number,
  fill: maybe(flag),
  opacity: number,
  radius: number,
  hidden: maybe(flag),
  track: maybe(id),
  start: maybe(number),
  end: maybe(number),
  duration: maybe(number),
  loop: maybe(flag),
  volume: maybe(number),
  from: maybe(number),
});

const track = object<TranslationTrack>({
  lang,
  words,
  cache: (value) => Object.fromEntries(entriesOf(value).map(([segment, translated]) => [segment, text(translated)])),
  model: text,
  updated: number,
});

/** All that is written down of a transcript. Its loudness is a file of its own, and a link to a recording only works where it was made. */
type Written = Omit<Project, "peaks" | "link">;

const written = object<Written>({
  id,
  name: text,
  size: number,
  duration: number,
  clips: maybe(list(stretch)),
  cutAway: maybe(object<CutAway>({ words, heard: maybe(words), translations: maybe(perLang(words)) })),
  picture: maybe(object<{ width: number; height: number }>({ width: number, height: number })),
  shape: either("16:9", "9:16", "1:1"),
  framed: maybe(flag),
  background: maybe(object<Background>({ kind: either("solid", "linear", "radial"), color, middle: orNull(color), end: color, angle: number })),
  layers: maybe(list(layer)),
  effect: maybe(object<Effect>({ kind: either(...EFFECT_KINDS), amount: number })),
  created: number,
  langs: list(lang),
  heard: number,
  words,
  murottal: maybe(object<Murottal>({ surah: maybe(number), heard: words, since: maybe(object<{ words: number; heard: number }>({ words: number, heard: number })) })),
  translations: maybe(perLang(track)),
  activeTrack: maybe(either("original", ...LANGS)),
  second: maybe(either("original", ...LANGS)),
  leftAsHeard: maybe(list((value) => (Array.isArray(value) && value.length === 2 ? [number(value[0]), number(value[1])] : damaged()))),
  cues,
  style,
});

/** Packs a transcript as it is now. Fails rather than to make a backup that couldn't be opened again. */
export async function toBackup(project: Project): Promise<Blob> {
  const { peaks, link: _, ...rest } = project;
  // A recording doesn't always say how long it is before it is over, and a number that isn't one can't be written.
  const duration = Number.isFinite(project.duration) ? project.duration : Math.max(project.heard, project.words.at(-1)?.end ?? 0);
  const added = await addedFiles(project);
  const types = Object.fromEntries([...added].map(([name, { type }]) => [name, type]));
  const main = JSON.stringify({ app: APP, format: FORMAT, files: types, project: { ...rest, duration } });
  written(JSON.parse(main).project);
  const files = Object.fromEntries([...added].map(([name, blob]) => [ADDED + name, blob]));
  // As what it is, browsers would call it .zip, and unpack it.
  return zip({ [MAIN]: main, [PEAKS]: new Blob([peaks.slice()]), ...files }, "application/octet-stream");
}

/** Whether a file is to be opened as a backup: no recording is a ZIP archive, and names can change on the way. */
export async function isBackup(file: File): Promise<boolean> {
  if (file.name.toLowerCase().endsWith(BACKUP)) return true;
  const start = await file.slice(0, 4).text().catch(() => "");
  return start === "PK\x03\x04";
}

/** Reads a backup. Fails with a `BackupError` when there is something wrong with it. */
export async function fromBackup(file: Blob): Promise<Backup> {
  const entries = await unzip(file).catch(damaged);
  const read = async (name: string) => entries.get(name)?.().catch(damaged);
  const main = await read(MAIN);
  if (!main) throw new BackupError("foreign");
  let found: Record<string, unknown>;
  try {
    found = Object.fromEntries(entriesOf(JSON.parse(await main.text())));
  } catch {
    return damaged();
  }
  if (found.app !== APP) throw new BackupError("foreign");
  if (number(found.format) > FORMAT) throw new BackupError("newer");

  const project = written(found.project);
  const peaks = new Uint8Array((await (await read(PEAKS))?.arrayBuffer()) ?? new ArrayBuffer(0));
  const files = new Map<string, Blob>();
  for (const [name, type] of entriesOf(found.files ?? {})) {
    const blob = await read(ADDED + id(name));
    // Nothing but what can be put on a picture.
    if (blob) files.set(name, blob.slice(0, blob.size, /^(image|video)\/[\w.+-]+$/.test(text(type)) ? text(type) : ""));
  }
  return { project: { ...project, peaks }, files };
}
