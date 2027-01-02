import type { Progress } from "../asr/transcribe.ts";
import { listenAgain, transcribe } from "../asr/transcribe.ts";
import { type Effect, NO_EFFECT } from "../media/effect.ts";
import { FileError, indexMedia, readMedia, Recording } from "../media/read.ts";
import { type Clip, partsBetween, partsToHear, splitAt, trimmed, withPart } from "../pipeline/clips.ts";
import type { CueOptions } from "../pipeline/cues.ts";
import { PEAKS_PER_SECOND } from "../pipeline/recitation.ts";
import { folded, withoutRepeats } from "../pipeline/repeats.ts";
import { retime } from "../pipeline/retime.ts";
import { tokensOf, withPunctuationOf } from "../pipeline/text.ts";
import type { Lang, Stretch, Word } from "../pipeline/types.ts";
import type { Place, Verse } from "../quran/find.ts";
import { quote } from "../quran/quote.ts";
import { type Background, PLAIN } from "../scene/background.ts";
import type { Place as Spot, SubtitleStyle } from "../style/style.ts";
import { GeminiError, type GeminiErrorCode } from "../translate/gemini.ts";
import { type TranslationProgress, type TranslationResult, translateWords } from "../translate/translate.ts";
import type { Backup } from "./backup.ts";
import { activeTrackOf, activeWordsOf, secondTrackOf, wordsOf } from "./cues.ts";
import { clipsOf, cutAnew, type CutState, cutStateOf, inFile, partAt, placed, withDuration } from "./cut.ts";
import { closeFiles, keepFile, openFiles } from "./files.ts";
import { soundLike } from "./hall.ts";
import { type Appearance, type FrameShape, loadSettings, type Mode, openProject, type Project, projectIds, saveProject, saveSettings, type TrackId, type TranslationTrack } from "./library.ts";
import { linkOf, openLink } from "./link.ts";
import { clearFailed, mediaDuration, playOnly, preservePlayback, resetPlayback } from "./playback.ts";
import { createStore, useStore } from "./store.ts";

/**
 * What a step took the place of: the words of a track, with the surah that was chosen for them if that changed too; all
 * that depends on where the recording is cut; or other parts of the project, such as its look.
 */
export type UndoEntry = { track: TrackId; words: Word[]; surah?: number } | { track: TrackId; cut: CutState } | { before: Partial<Project> };

export interface TranslationErrorState {
  code: GeminiErrorCode;
  message: string;
  targetLang: Lang;
}

/** The transcript that is open, and what is being done to it. */
export interface Session {
  project: Project | null;
  /** The file, for the player; null until the one of a saved transcript is opened again. */
  source: string | null;
  /** Its sound as the app decoded it, for when the browser cannot play it. */
  sound: string | null;
  /** The transcription that is running; `again`: what is there stays until it's done. */
  progress: (Progress & { again?: boolean }) | null;
  /** Why the last one stopped; `final`: it would stop there again. */
  error: { message: string; final: boolean } | null;
  /** The Gemini translation that is running. */
  translation: TranslationProgress | null;
  /** Why the last translation stopped. */
  translationError: TranslationErrorState | null;
  /** The browser refused to keep the transcript: it will be gone with the page. */
  unsaved: boolean;
  /** The steps that can be undone, and those that were. */
  past: UndoEntry[];
  future: UndoEntry[];
}

const EMPTY: Session = {
  project: null,
  source: null,
  sound: null,
  progress: null,
  error: null,
  translation: null,
  translationError: null,
  unsaved: false,
  past: [],
  future: [],
};

export const session = createStore<Session>(EMPTY);
export const useSession = <S>(select: (state: Session) => S) => useStore(session, select);

let file: File | null = null;
let recording: Recording | null = null;
let running: AbortController | null = null;
let translating: AbortController | null = null;
let indexing: AbortController | null = null;
let wantWav = false;

export const currentFile = () => file;

session.subscribe(() => {
  const { project } = session.get();
  playOnly(project?.clips);
  soundLike(project && (project.effect ?? NO_EFFECT));
});

const UNDO_STEPS = 200;

/** One more step to undo. Those that were undone before it are gone. */
const stepped = (step: UndoEntry) => ({ past: [...session.get().past.slice(1 - UNDO_STEPS), step], future: [] });

// Saving

let timer: ReturnType<typeof setTimeout> | undefined;

/** Nothing is kept of a recording before there are words. */
const isWorthKeeping = (project: Project | null): project is Project => Boolean(project?.words.length || project?.cutAway?.words.length);

function saveNow() {
  clearTimeout(timer);
  const { project } = session.get();
  if (!isWorthKeeping(project)) return;
  const toSave =
    project.peaks.byteOffset === 0 && project.peaks.byteLength === project.peaks.buffer.byteLength
      ? project
      : { ...project, peaks: project.peaks.slice() };
  const report = (unsaved: boolean) => {
    if (session.get().unsaved !== unsaved) session.set({ unsaved });
  };
  saveProject(toSave).then(
    () => report(false),
    () => report(true),
  );
}

function save() {
  clearTimeout(timer);
  timer = setTimeout(saveNow, 800);
}

/** What something is called by the app, unlike anything else. Browsers only have a way for that on https and localhost. */
export const newId = () => crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;

const filesOf = ({ layers }: Project) => (layers ?? []).flatMap(({ file }) => file ?? []);

function change(part: Partial<Project>) {
  const { project } = session.get();
  if (!project) return;
  session.set({ project: { ...project, ...part } });
  save();
}

// Opening and transcribing

function setSource(next: Blob | null) {
  const { source, sound } = session.get();
  for (const url of [source, sound]) if (url) URL.revokeObjectURL(url);
  session.set({ source: next && URL.createObjectURL(next), sound: null });
}

/** Swaps the player's audio source to a seek-accurate version without losing position or playback state. */
function replaceSource(next: Blob) {
  const { source } = session.get();
  preservePlayback();
  if (source) URL.revokeObjectURL(source);
  session.set({ source: URL.createObjectURL(next) });
  clearFailed();
  wantWav = false;
}

/** Makes unindexed audio streams (MP3, ADTS) seek accurately on long recordings. */
async function preparePlayback(chosen: File) {
  indexing?.abort();
  const controller = new AbortController();
  indexing = controller;
  wantWav = false;
  try {
    const result = await indexMedia(chosen, controller.signal);
    if (file !== chosen || controller.signal.aborted) return;
    if (result.mode === "mp4") {
      replaceSource(result.blob);
    } else if (result.mode === "wav") {
      wantWav = true;
      if (recording) {
        replaceSource(recording.toWav());
      } else if (!running) {
        const whole = new Recording(session.get().project?.duration);
        await readMedia(chosen, { onAudio: (pcm) => whole.push(pcm), signal: controller.signal }, { vad: false });
        if (file !== chosen || controller.signal.aborted) return;
        recording = whole;
        if (wantWav) replaceSource(whole.toWav());
      }
    }
  } catch {
    // Aborted, or the file could not be indexed; the original source stays in place.
  } finally {
    if (indexing === controller) indexing = null;
  }
}

export function closeProject() {
  running?.abort();
  running = null;
  translating?.abort();
  translating = null;
  indexing?.abort();
  indexing = null;
  wantWav = false;
  saveNow();
  setSource(null);
  resetPlayback();
  file = recording = null;
  const { project } = session.get();
  session.set(EMPTY);
  // What can't be undone any more isn't needed any more.
  if (project) void closeFiles(project.id, isWorthKeeping(project) ? filesOf(project) : []).catch(() => {});
}

export interface TranscriptionOptions {
  mode: Mode;
  /** Of a talk; a recitation is in Arabic. */
  langs: Lang[];
  fast: boolean;
  /** Of a recitation, if somebody says which one it is. */
  surah?: number;
}

export async function startTranscription(chosen: File, { mode, langs: spoken, fast, surah }: TranscriptionOptions) {
  closeProject();
  const settings = loadSettings();
  const recited = mode === "murottal";
  const langs: Lang[] = recited ? ["ar"] : spoken;
  saveSettings({ mode, fast, ...(!recited && { langs }) });
  const { cues, style, background, effect } = recited ? settings.murottal : settings;
  // Asks the browser not to clear the transcripts and the models when the disk fills up.
  void navigator.storage?.persist?.().catch(() => {});
  file = chosen;
  const project: Project = {
    id: newId(),
    name: chosen.name.replace(/\.[^.]+$/, ""),
    size: chosen.size,
    link: linkOf(chosen),
    duration: 0,
    shape: settings.shape,
    created: Date.now(),
    langs,
    heard: 0,
    words: [],
    ...(recited && { murottal: { surah, heard: [] } }),
    peaks: new Uint8Array(0),
    cues,
    style,
    background,
    effect,
  };
  session.set({ project, progress: { phase: "start" } });
  setSource(chosen);
  await run(chosen, project.id, langs, true, fast ? 2 : 4);
}

/** Whether a transcript stops before its recording does. */
export const isUnfinished = ({ heard, duration }: { heard: number; duration: number }) => heard < duration - 2;

/** Keeps the screen on, where the browser can do that, until this is called. */
async function stayAwake(): Promise<() => void> {
  const lock = await navigator.wakeLock?.request("screen").catch(() => null);
  return () => void lock?.release();
}

/** Adds words that were just heard to the original, also to what undoing or redoing brings back. */
function addHeard(heard: Word[]) {
  const { project, past, future } = session.get();
  if (!project) return;
  const { murottal, cutAway } = project;
  const { words, away } = placed(project, heard);
  // Before the recording was cut in another way, the words had other times: that goes on from where it was.
  const added = (steps: UndoEntry[]) => {
    const cutAt = steps.findIndex((step) => "cut" in step);
    return steps.map((step, i) => ("words" in step && step.track === "original" && (cutAt < 0 || i < cutAt) ? { ...step, words: [...step.words, ...words] } : step));
  };
  session.set({
    project: {
      ...project,
      words: [...project.words, ...words],
      ...(murottal && { murottal: { ...murottal, heard: [...murottal.heard, ...words] } }),
      ...(away.length > 0 && { cutAway: { ...cutAway, words: [...(cutAway?.words ?? []), ...away], ...(murottal && { heard: [...(cutAway?.heard ?? []), ...away] }) } }),
    },
    past: added([...past].reverse()).reverse(),
    future: added(future),
  });
}

/** Goes on where a transcription was stopped. */
export async function continueTranscription() {
  const { project, progress } = session.get();
  if (!project || !file || progress) return;
  session.set({ progress: { phase: "start" }, error: null });
  await run(file, project.id, project.langs, false, loadSettings().fast ? 2 : 4);
}

async function run(chosen: File, id: string, langs: Lang[], indexAfterDecode: boolean, beam: number) {
  const controller = new AbortController();
  running = controller;
  const current = () => running === controller && session.get().project?.id === id;
  const update = (part: Partial<Project>) => {
    const { project } = session.get();
    if (project && current()) session.set({ project: { ...project, ...part } });
  };
  const relax = await stayAwake();
  const recited = session.get().project?.murottal;
  // Unless the verses from the last time aren't in place yet.
  if (recited && !recited.since) update({ murottal: { ...recited, since: { words: session.get().project?.words.length ?? 0, heard: recited.heard.length } } });
  const initialProject = session.get().project;
  const heard = initialProject?.heard ?? 0;
  // Grow peaks geometrically instead of reallocating and copying the whole array on every 8 s audio chunk.
  let peaksBuf = initialProject?.peaks.length ? initialProject.peaks.slice() : new Uint8Array(0);
  let peaksLen = peaksBuf.length;
  let lastPeaksUi = 0;
  let playbackPrepared = !indexAfterDecode;
  const ensurePeaksCap = (needed: number) => {
    if (needed <= peaksBuf.length) return;
    const grown = new Uint8Array(Math.max(needed, Math.ceil(peaksBuf.length * 1.5), 2048));
    if (peaksLen > 0) grown.set(peaksBuf.subarray(0, peaksLen));
    peaksBuf = grown;
  };
  const flushPeaks = (compact: boolean) => {
    if (compact) {
      peaksBuf = peaksBuf.slice(0, peaksLen);
      update({ peaks: peaksBuf });
    } else {
      update({ peaks: peaksBuf.subarray(0, peaksLen) });
    }
    lastPeaksUi = performance.now();
  };
  /** How much of the loudness has come in, this time. */
  let peaksRead = 0;
  try {
    recording = await transcribe(chosen, {
      langs,
      recited: Boolean(recited),
      beam,
      after: initialProject && heard > 0 ? { words: inFile(initialProject), heard } : undefined,
      parts: initialProject?.clips && partsToHear(initialProject.clips),
      signal: controller.signal,
      onProgress: (progress) => {
        if (!current()) return;
        session.set({ progress });
        if (progress.phase === "listen") update({ heard: progress.heard });
      },
      onInfo: (info) => {
        if (info.duration && Number.isFinite(info.duration)) {
          ensurePeaksCap(Math.ceil((info.duration + 2) * PEAKS_PER_SECOND));
        }
        const { project } = session.get();
        update({ ...info, ...(project && info.duration && withDuration(project, info.duration)) });
      },
      onSound: (peaks) => {
        const skip = Math.max(0, peaksLen - peaksRead);
        peaksRead += peaks.length;
        if (skip >= peaks.length) return;
        const fresh = skip > 0 ? peaks.subarray(skip) : peaks;
        ensurePeaksCap(peaksLen + fresh.length);
        peaksBuf.set(fresh, peaksLen);
        peaksLen += fresh.length;
        if (performance.now() - lastPeaksUi >= 350) flushPeaks(false);
      },
      onDecoded: (decoded) => {
        if (!current()) return;
        recording = decoded;
        flushPeaks(true);
        // Defer MP3/ADTS seek indexing until decoding finishes so it doesn't compete with audio decode & worker startup.
        if (!playbackPrepared) {
          playbackPrepared = true;
          void preparePlayback(chosen);
        }
        const project = session.get().project;
        const playerDur = mediaDuration();
        const drifted = !project?.picture && Number.isFinite(playerDur) && Math.abs(playerDur - decoded.seconds) > 1;
        if (wantWav || drifted) replaceSource(decoded.toWav());
      },
      onWords: (words) => {
        if (!current()) return;
        addHeard(words);
        save();
      },
    });
    update({ heard: recording.seconds });
  } catch (error) {
    if (current() && !controller.signal.aborted) {
      session.set({ error: { message: error instanceof Error ? error.message : String(error), final: error instanceof FileError } });
    }
  } finally {
    relax();
    if (current()) {
      if (peaksLen > 0) flushPeaks(true);
      if (!playbackPrepared && file === chosen) {
        playbackPrepared = true;
        void preparePlayback(chosen);
      }
      running = null;
      session.set({ progress: null });
      saveNow();
    }
  }
}

export interface AgainOptions {
  /** Of a talk; a recitation is in Arabic. */
  langs: Lang[];
  fast: boolean;
  /** Of a recitation, if somebody says which one it is. */
  surah?: number;
  /** Only the part with this number. */
  part?: number;
}

/**
 * Hears the recording again, without what was cut away, and puts what is heard in the place of the words that are there.
 * These stay until everything was heard, or if it's stopped or nobody speaks. Undoing brings them back.
 */
export async function regenerate({ langs, fast, surah, part }: AgainOptions): Promise<"done" | "stopped" | "nothing"> {
  const { project } = session.get();
  if (!project || !file || !canCut()) return "stopped";
  const [chosen, clips] = [file, clipsOf(project)];
  const controller = new AbortController();
  running = controller;
  const current = () => running === controller && session.get().project?.id === project.id;
  session.set({ progress: { phase: "start", again: true }, error: null });
  const relax = await stayAwake();
  const heard: Word[] = [];
  const loud: Uint8Array[] = [];
  try {
    const sound = await transcribe(chosen, {
      langs,
      recited: Boolean(project.murottal),
      beam: fast ? 2 : 4,
      parts: partsToHear(part === undefined ? clips : [clips[part]]),
      only: part !== undefined,
      signal: controller.signal,
      onProgress: (progress) => current() && session.set({ progress: { ...progress, again: true } }),
      onInfo: () => {},
      onSound: (peaks) => void loud.push(peaks),
      onWords: (words) => void heard.push(...words),
    });
    const { project: latest } = session.get();
    if (!current() || !latest) return "stopped";
    if (part !== undefined) return putInPart(part, heard) ? "done" : "nothing";

    const whole = { ...latest, ...withDuration(latest, sound.seconds), heard: sound.seconds };
    const { words } = placed(whole, heard);
    if (words.length === 0) return "nothing";
    recording ??= sound;
    session.set({
      project: {
        ...whole,
        words,
        langs,
        activeTrack: "original",
        peaks: joinedPeaks(loud),
        // The verses take the place of these words by themselves.
        ...(latest.murottal && { murottal: { surah, heard: words, since: { words: 0, heard: 0 } } }),
      },
      ...stepped({ track: activeTrackOf(latest), cut: cutStateOf(latest) }),
      progress: null,
    });
    return "done";
  } catch (error) {
    if (!current() || controller.signal.aborted) return "stopped";
    throw error;
  } finally {
    relax();
    if (current()) {
      running = null;
      if (session.get().progress) session.set({ progress: null });
      saveNow();
    }
  }
}

function joinedPeaks(pieces: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const all = new Uint8Array(pieces.reduce((sum, { length }) => sum + length, 0));
  let at = 0;
  for (const piece of pieces) {
    all.set(piece, at);
    at += piece.length;
  }
  return all;
}

/** Puts words that were heard again in the place of the original ones in the part with this number. False: there are none. */
function putInPart(part: number, heard: Word[]): boolean {
  const { project } = session.get();
  if (!project) return false;
  const { start, end } = partAt(project, part);
  const isBefore = (time: number) => (w: Stretch) => (w.start + w.end) / 2 < time;
  const fresh = placed(project, heard).words.filter((w) => !isBefore(start)(w) && isBefore(end)(w));
  if (fresh.length === 0) return false;
  const { words } = project;
  const firstAfter = (time: number) => {
    const at = words.findIndex((w) => !isBefore(time)(w));
    return at < 0 ? words.length : at;
  };
  const [from, to] = [firstAfter(start), firstAfter(end)];
  fresh[0] = { ...fresh[0], para: from === 0 || words[from]?.para || undefined };
  setActiveTrack("original");
  /** A verse may go on in another part, with words that are said again in this one. */
  const others = (from: number, to?: number) => withoutRepeats(words.slice(from, to), (time) => !isBefore(start)(time) && isBefore(end)(time));
  setTrackWords("original", [...others(0, from), ...fresh, ...others(to)]);
  return true;
}

// Cutting

/** While words are on their way, where the recording is cut stays as it is. */
export function canCut(state = session.get()): boolean {
  const { project, progress, translation } = state;
  return project !== null && project.duration > 0 && !progress && !translation && !isLocked(project);
}

/** Cuts the recording in another way. */
function cut(clips: Clip[]) {
  const { project } = session.get();
  if (!project || !canCut()) return;
  session.set(stepped({ track: activeTrackOf(project), cut: cutStateOf(project) }));
  change(cutAnew(project, clips));
}

/** Splits the recording in two at this time. False: a part starts or ends there already. */
export function splitHere(time: number): boolean {
  const { project } = session.get();
  const clips = project && splitAt(clipsOf(project), time);
  if (clips) cut(clips);
  return Boolean(clips);
}

/** Moves where a part of the recording starts (-1) or ends (1) by this much: what is beyond that is cut away, or comes back. */
export function trimPart(part: number, side: -1 | 1, by: number) {
  const { project } = session.get();
  const clips = project ? clipsOf(project) : [];
  if (!project || !clips[part]) return;
  const next = trimmed(clips, part, side, by, project.duration);
  if (next.start !== clips[part].start || next.end !== clips[part].end) cut(clips.map((clip, i) => (i === part ? next : clip)));
}

/** Cuts away the part with this number, unless there is no other. The file stays as it is. */
export function removePart(part: number) {
  const { project } = session.get();
  const clips = project ? clipsOf(project) : [];
  if (clips.length > 1) cut(clips.filter((_, i) => i !== part));
}

/** Brings back something that was cut away, or all of it: then the recording isn't split anywhere either. */
export function restorePart(part?: Stretch) {
  const { project } = session.get();
  if (project) cut(part ? withPart(clipsOf(project), part) : [{ start: 0, end: project.duration }]);
}

/** Stops the transcription and keeps what is there. */
export function stopTranscription() {
  running?.abort();
  running = null;
  session.set({ progress: null });
  saveNow();
}

export async function openSaved(id: string) {
  const project = await openProject(id);
  if (!project) return;
  // Moved, deleted or not permitted any more: the player then offers to open or choose it.
  const linked = project.link && (await openLink(project.link, false).catch(() => null));
  closeProject();
  session.set({ project });
  void openFiles(id, filesOf(project), () => session.get().project?.id === id);
  if (linked && linked.size === project.size) attachFile(linked);
}

/**
 * Opens a transcript from a backup, and keeps it in this browser. What is here already stays as it is: then the one from the
 * backup is another one, with a name of its own. `kept` fails when there is no room for its images and videos.
 */
export async function openBackup({ project: found, files: added }: Backup, nameCopy: (name: string) => string): Promise<{ isCopy: boolean; kept: Promise<unknown> }> {
  // A browser that can't say which ones it has can't keep this one either: it is open all the same.
  const isCopy = await projectIds().then((ids) => ids.has(found.id), () => false);
  const project = isCopy ? { ...found, id: newId(), name: nameCopy(found.name) } : found;
  closeProject();
  session.set({ project });
  saveNow();
  const kept = Promise.all([...added].map(([id, blob]) => keepFile(project.id, id, blob)));
  void openFiles(project.id, filesOf(project), () => session.get().project?.id === project.id);
  return { isCopy, kept };
}

/** Gives a saved transcript its recording back. */
export function attachFile(chosen: File) {
  indexing?.abort();
  indexing = null;
  wantWav = false;
  file = chosen;
  recording = null;
  resetPlayback();
  setSource(chosen);
  void preparePlayback(chosen);
  // Another file is played when the user wants that, but the link stays with the one that was transcribed.
  const link = linkOf(chosen);
  if (link && chosen.size === session.get().project?.size) change({ link });
}

/** Opens the recording through its link, after a click. False when the user did not permit it; throws when it is gone. */
export async function reopenFile(): Promise<boolean> {
  const { project } = session.get();
  if (!project?.link) return false;
  const linked = await openLink(project.link, true);
  if (session.get().project?.id !== project.id) return false;
  if (!linked) return false;
  if (linked.size !== project.size) throw new Error("The file was changed.");
  attachFile(linked);
  return true;
}

/** Drops a link that leads nowhere. */
export const forgetLink = () => change({ link: undefined });

/** Gets the sound the app decoded itself, for files the browser cannot play. */
export async function decodeSound() {
  if (!file || session.get().sound) return;
  const chosen = file;
  if (!recording) {
    const whole = new Recording(session.get().project?.duration);
    await readMedia(chosen, { onAudio: (pcm) => whole.push(pcm) }, { vad: false });
    if (file !== chosen) return;
    recording = whole;
  }
  session.set({ sound: URL.createObjectURL(recording.toWav()) });
}

// Editing

function writeTrackWords(project: Project, track: TrackId, words: Word[]): Partial<Project> {
  if (track === "original") return { words };
  const existing = project.translations?.[track];
  if (!existing) return { words };
  return {
    translations: {
      ...project.translations,
      [track]: { ...existing, words, updated: Date.now() },
    },
  };
}

/** While a recitation is being heard, the verses in it are still found out: until then, nothing can be edited. */
export const isLocked = (project: Project | null) => project?.murottal?.since !== undefined;

function setTrackWords(track: TrackId, words: Word[]) {
  const { project } = session.get();
  if (!project || isLocked(project)) return;
  const current = wordsOf(project, track);
  if (words === current) return;
  session.set(stepped({ track, words: current }));
  change(writeTrackWords(project, track, words));
}

/** What a project has where `part` has something else. */
const sameParts = (project: Project, part: Partial<Project>): Partial<Project> =>
  Object.fromEntries(Object.keys(part).map((key) => [key, project[key as keyof Project]]));

/** What is there now that going to this step takes the place of. */
function stateFor(project: Project, step: UndoEntry): UndoEntry {
  if ("before" in step) return { before: sameParts(project, step.before) };
  const { track } = step;
  if ("cut" in step) return { track: activeTrackOf(project), cut: cutStateOf(project) };
  return { track, words: wordsOf(project, track), ...("surah" in step && { surah: project.murottal?.surah }) };
}

/** What changes when this step is taken. */
function changesIn(project: Project, step: UndoEntry): Partial<Project> {
  if ("before" in step) return step.before;
  const { murottal } = project;
  return {
    ...("cut" in step ? step.cut : writeTrackWords(project, step.track, step.words)),
    ...("surah" in step && murottal && { murottal: { ...murottal, surah: step.surah } }),
    // What changes is to be seen.
    ...(secondTrackOf(project) !== step.track && { activeTrack: step.track }),
  };
}

/** Whether this step can be taken now. */
export function canGoTo(step: UndoEntry | undefined, state = session.get()): boolean {
  if (!step) return false;
  // A translation that is running would bring itself back.
  if ("before" in step) return !("translations" in step.before) || !state.translation;
  return !isLocked(state.project) && (!("cut" in step) || canCut(state));
}

function setActiveWords(words: Word[]) {
  const { project } = session.get();
  if (!project) return;
  setTrackWords(activeTrackOf(project), words);
}

export function undo() {
  const { project, past, future } = session.get();
  const step = past.at(-1);
  if (!project || !step || !canGoTo(step)) return;
  session.set({ past: past.slice(0, -1), future: [stateFor(project, step), ...future] });
  changeAndRemember(changesIn(project, step));
}

/** Undoes this step, if it's still there, and with it whatever was done since. */
export function undoFrom(step: UndoEntry | undefined) {
  while (step && session.get().past.includes(step) && canGoTo(session.get().past.at(-1))) undo();
}

export function redo() {
  const { project, past, future } = session.get();
  const [step, ...rest] = future;
  if (!project || !step || !canGoTo(step)) return;
  session.set({ past: [...past, stateFor(project, step)], future: rest });
  changeAndRemember(changesIn(project, step));
}

/** Replaces activeWords[from..to), keeping the paragraph start where it was. */
function replaceWords(from: number, to: number, next: Word[], track?: TrackId) {
  const { project } = session.get();
  if (!project) return;
  const target = track ?? activeTrackOf(project);
  const words = wordsOf(project, target);
  const after = words.slice(to);
  // A paragraph that is emptied hands its start to what follows.
  if (next.length === 0 && words[from]?.para && after[0] && !after[0].para) after[0] = { ...after[0], para: true };
  setTrackWords(target, [...words.slice(0, from), ...next, ...after]);
}

/** Puts new text in the place of words[from..to) of a track. Every line of it is a paragraph; `breakAt` starts a new subtitle there. */
export function editText(from: number, to: number, text: string, breakAt?: number, track = activeTrackOf(session.get().project)) {
  const { project } = session.get();
  if (!project) return;
  const words = wordsOf(project, track);
  const old = words.slice(from, to);
  const next = retime(old, text);
  let at = 0;
  for (const line of text.split("\n")) {
    if (at > 0 && at < next.length && !next[at].para) next[at] = { ...next[at], para: true };
    at += tokensOf(line).length;
  }
  if (breakAt && next[breakAt]) next[breakAt] = { ...next[breakAt], cue: "new" };
  if (next.length === old.length && next.every((w, i) => w === old[i])) return;
  replaceWords(from, to, next, track);
}

/** Starts or removes a paragraph at a word in the active track. */
export function setParagraph(index: number, para: boolean) {
  const { project } = session.get();
  if (!project) return;
  const words = activeWordsOf(project);
  if (words[index]) setActiveWords(words.map((w, i) => (i === index ? { ...w, para: para || undefined } : w)));
}

/** Makes one subtitle of activeWords[from..to), whatever the limits say. */
export function joinSubtitles(from: number, to: number) {
  const { project } = session.get();
  if (!project) return;
  const words = activeWordsOf(project);
  setActiveWords(
    words.map((w, i) => {
      if (i < from || i > to) return w;
      return { ...w, cue: i === from || i === to ? "new" : "same" };
    }),
  );
}

/** Forgets the subtitle breaks that were set by hand in the active track. */
export function resetBreaks() {
  const { project } = session.get();
  if (!project) return;
  const words = activeWordsOf(project);
  setActiveWords(words.map((w) => (w.cue ? { ...w, cue: undefined } : w)));
}

/** The sound between two times (s), at 16 kHz and without what was cut away; null without the file. */
export async function soundBetween(from: number, to: number): Promise<Int16Array<ArrayBuffer> | null> {
  const { project } = session.get();
  const [whole, chosen] = [recording, file];
  if (!project || (!whole && !chosen)) return null;
  const sound = new Recording(to - from);
  for (const part of project.clips ? partsBetween(project.clips, from, to) : [{ start: from, end: to }]) {
    if (whole) sound.push(whole.slice(part.start, part.end));
    else if (chosen) await readMedia(chosen, { onAudio: (pcm) => sound.push(pcm) }, { from: part.start, to: part.end, vad: false });
  }
  return sound.slice(0, sound.seconds);
}

/** Puts others in the place of these words of the original. That isn't a step to undo: only their times were found out. */
export function setTimes(timed: { get(word: Word): Word | undefined }) {
  const { project } = session.get();
  if (project) change({ words: project.words.map((w) => timed.get(w) ?? w) });
}

/** Writes what is said again within verses only once, when these are timed. That isn't a step to undo either. */
export function foldRepeats() {
  const { project } = session.get();
  if (project && !isLocked(project) && project.words.some((w) => w.again)) change({ words: folded(project.words) });
}

/** Hears original words[from..to) again as another language. */
export async function changeLanguage(from: number, to: number, lang: Lang) {
  const { project } = session.get();
  if (!project) return;
  if (activeTrackOf(project) !== "original") return;
  const old = project.words.slice(from, to);
  const [start, end] = [Math.max(old[0].start - 0.15, project.words[from - 1]?.end ?? 0), old[old.length - 1].end + 0.1];
  const sound = await soundBetween(start, end);
  if (!sound) throw new Error("Choose the recording first.");
  const heard = await listenAgain(sound, start, lang);
  if (heard.length === 0) throw new Error("Nothing was understood in that language.");
  // The transcript may have grown or been edited in the meantime.
  const { words } = session.get().project ?? { words: [] as Word[] };
  const at = words.indexOf(old[0]);
  if (at < 0 || words[at + old.length - 1] !== old[old.length - 1]) throw new Error("The text was changed in the meantime.");
  heard[0] = { ...heard[0], para: old[0].para, cue: old[0].cue };
  const last = heard[heard.length - 1];
  heard[heard.length - 1] = { ...last, text: withPunctuationOf(last.text, old[old.length - 1].text) };
  replaceWords(at, at + old.length, heard, "original");
}

/** Replaces every occurrence in the active track, also of several words in a row. */
export function replaceAll(ranges: { from: number; to: number; text: string }[]) {
  const { project } = session.get();
  if (!project || ranges.length === 0) return;
  const source = activeWordsOf(project);
  const words: Word[] = [];
  let at = 0;
  for (const { from, to, text } of ranges) {
    words.push(...source.slice(at, from), ...retime(source.slice(from, to), text));
    at = to;
  }
  setActiveWords([...words, ...source.slice(at)]);
}

/** Puts a verse as it is written in the place of what was heard, in the original track. */
export function placeVerse(verse: Verse, place: Place, cite: "id" | "en" | null) {
  const { project } = session.get();
  if (project) replaceWords(verse.from, verse.to, quote(project.words, verse, place, cite), "original");
}

/** Keeps a quotation as it was heard, and doesn't bring it up again. */
export function leaveAsHeard(start: number, end: number) {
  const { project } = session.get();
  if (project) revise({ leftAsHeard: [...(project.leftAsHeard ?? []), [start, end]] });
}

// Recitations

/** The words before the verses that aren't in place yet, and what was heard after them. */
export function unplacedIn({ words, murottal }: Project): Word[] {
  if (!murottal?.since) return words;
  return [...words.slice(0, murottal.since.words), ...murottal.heard.slice(murottal.since.heard)];
}

/** Shows the verses that were followed in the first `count` words that were heard, while more are on their way. */
export function showVerses(verses: Word[], count: number) {
  const { project } = session.get();
  if (!project?.murottal?.since) return;
  const { heard, since } = project.murottal;
  change({ words: [...project.words.slice(0, since.words), ...verses, ...heard.slice(count)] });
}

/** Puts verses in the place of all that was heard. Undoing this brings that back; null: it stays. */
export function putVerses(verses: Word[] | null) {
  const { project } = session.get();
  if (!project?.murottal?.since) return;
  const { since, ...murottal } = project.murottal;
  const words = unplacedIn(project);
  // All at once: whoever is told of a change must not see the verses in place and still asked for.
  session.set({
    project: { ...project, words: verses?.length ? [...words.slice(0, since.words), ...verses] : words, murottal },
    ...(verses?.length && stepped({ track: "original", words })),
  });
  save();
}

/** Puts other verses in the place of all words, after somebody said which surah is recited. */
export function putVersesAgain(verses: Word[], surah: number | undefined) {
  const { project } = session.get();
  if (!project?.murottal || isLocked(project)) return;
  session.set(stepped({ track: "original", words: project.words, surah: project.murottal.surah }));
  change({ words: verses, murottal: { ...project.murottal, surah } });
}

/** Puts other words, or none, in the place of words[from..to) of the original. */
export const replaceOriginal = (from: number, to: number, next: Word[]) => replaceWords(from, to, next, "original");

// Translation tracks

export function setActiveTrack(track: TrackId) {
  const { project } = session.get();
  if (!project) return;
  if (track !== "original" && !project.translations?.[track]) return;
  // Two that are shown together change places.
  change({ activeTrack: track, ...(secondTrackOf(project) === track && { second: activeTrackOf(project) }) });
}

/** Shows another track below the active one, or none. */
export const setSecondTrack = (track: TrackId | null) => revise({ second: track ?? undefined });

/** Shows what was said with its translation below it, or only what is above now. */
export function setBilingual(on: boolean) {
  const { project } = session.get();
  if (!project || !on) return setSecondTrack(null);
  const active = activeTrackOf(project);
  const [latest] = Object.values(project.translations ?? {}).sort((a, b) => b.updated - a.updated);
  if (active !== "original") revise({ activeTrack: "original", second: active });
  else if (latest) setSecondTrack(latest.lang);
}

export function deleteTranslation(lang: Lang) {
  const { project } = session.get();
  if (!project?.translations?.[lang]) return;
  const next = { ...project.translations };
  delete next[lang];
  const activeTrack = project.activeTrack === lang ? "original" : project.activeTrack;
  const second = project.second === lang || project.second === activeTrack ? undefined : project.second;
  revise({ translations: Object.keys(next).length ? next : undefined, activeTrack, second });
}

export function clearTranslationError() {
  if (session.get().translationError) session.set({ translationError: null });
}

export function stopTranslation() {
  translating?.abort();
  translating = null;
  session.set({ translation: null });
  saveNow();
}

export interface StartTranslationOptions {
  targetLang: Lang;
  apiKey: string;
  model: string;
  glossary?: string;
  force?: boolean;
}

/** Shows a new translation: below the original, if that has one below it now. */
function shownWith(project: Project, lang: Lang): Partial<Project> {
  const [active, second] = [activeTrackOf(project), secondTrackOf(project)];
  if (active === lang || second === lang) return {};
  return second && active === "original" ? { second: lang } : { activeTrack: lang };
}

/** Translates the project's original transcript into `targetLang` using Gemini, streaming results per batch. */
export async function startTranslation(options: StartTranslationOptions): Promise<TranslationResult | null> {
  const { project } = session.get();
  if (!project?.words.length) return null;

  translating?.abort();
  const controller = new AbortController();
  translating = controller;
  const id = project.id;
  const current = () => translating === controller && session.get().project?.id === id;

  const existing = project.translations?.[options.targetLang];
  session.set({
    translation: { targetLang: options.targetLang, done: 0, batch: 1, totalBatches: 1 },
    translationError: null,
  });

  /** However many batches it takes, this is one step to undo. */
  let isStep = false;
  const applyTrack = (result: TranslationResult) => {
    const latest = session.get().project;
    if (!latest || !current()) return;
    const track: TranslationTrack = {
      lang: options.targetLang,
      words: result.words,
      cache: result.cache,
      model: options.model,
      updated: Date.now(),
    };
    session.set({
      project: { ...latest, translations: { ...latest.translations, [options.targetLang]: track }, ...shownWith(latest, options.targetLang) },
      ...(!isStep && stepped({ before: { translations: latest.translations, activeTrack: latest.activeTrack, second: latest.second } })),
    });
    isStep = true;
    save();
  };

  try {
    const result = await translateWords(project.words, {
      targetLang: options.targetLang,
      apiKey: options.apiKey,
      model: options.model,
      glossary: options.glossary,
      cache: existing?.cache,
      force: options.force,
      signal: controller.signal,
      onProgress: (translation) => {
        if (current()) session.set({ translation });
      },
      onUpdate: applyTrack,
    });
    applyTrack(result);
    return result;
  } catch (error) {
    if (current() && !controller.signal.aborted) {
      const code = error instanceof GeminiError ? error.code : "unknown";
      const message = error instanceof Error ? error.message : String(error);
      session.set({ translationError: { code, message, targetLang: options.targetLang } });
    }
    return null;
  } finally {
    if (current()) {
      translating = null;
      session.set({ translation: null });
      saveNow();
    }
  }
}

// Settings, and what is on the picture

/** Whether two parts of a project are alike. What both share isn't looked through. */
function isAlike(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (typeof a !== "object" || typeof b !== "object" || !a || !b) return false;
  const [one, other] = [a as Record<string, unknown>, b as Record<string, unknown>];
  return [...new Set([...Object.keys(one), ...Object.keys(other)])].every((key) => isAlike(one[key], other[key]));
}

/** What was chosen last is how the next recording starts. Talks and recitations each have their own subtitles. */
function remember({ murottal, picture }: Project, part: Partial<Project>) {
  const look: Partial<Appearance> = {
    ...(part.cues && { cues: part.cues }),
    ...(part.style && { style: part.style }),
    // What is around a picture was chosen for that.
    ...(!picture && "background" in part && { background: part.background }),
    ...("effect" in part && { effect: part.effect }),
  };
  const shape = picture ? undefined : part.shape;
  if (!shape && Object.keys(look).length === 0) return;
  saveSettings({ ...(murottal ? { murottal: { ...loadSettings().murottal, ...look } } : look), ...(shape && { shape }) });
}

/** Changes the project, and with it what the next one starts with. */
function changeAndRemember(part: Partial<Project>) {
  const { project } = session.get();
  if (!project) return;
  remember(project, part);
  change(part);
}

/** Changing a number or dragging something makes many changes. They are one step to undo, unless this much time passes between two (ms). */
const PAUSE = 1000;
let going: { step: { before: Partial<Project> }; key: string; at: number } | null = null;

/**
 * Changes settings of the project, or what is on its picture. That is a step to undo, unless nothing is different. Changes
 * with the same key that come one after the other are one step.
 */
export function revise(part: Partial<Project>, key?: string, pause = PAUSE) {
  const { project, past, future } = session.get();
  if (!project || isAlike(sameParts(project, part), part)) return;
  const goesOn = key !== undefined && going?.key === key && going.step === past.at(-1) && !future.length && Date.now() - going.at < pause;
  if (!goesOn) {
    const step = { before: sameParts(project, part) };
    session.set(stepped(step));
    going = key === undefined ? null : { step, key, at: 0 };
  } else if (going && isAlike(going.step.before, part)) {
    // Back where it was.
    session.set({ past: past.slice(0, -1) });
    going = null;
  }
  if (going) going.at = Date.now();
  changeAndRemember(part);
}

/** Numbers and colors change many times until they are right. Everything else is a step of its own. */
const keyOf = (what: string, part: object): string | undefined =>
  Object.values(part).every((value) => typeof value === "number" || /^#/.test(String(value))) ? `${what} ${Object.keys(part).join()}` : undefined;

export const rename = (name: string) => revise({ name }, "name");

export function setCueOptions(part: Partial<CueOptions>) {
  const { project } = session.get();
  if (project) revise({ cues: { ...project.cues, ...part } }, keyOf("cues", part));
}

export function setStyle(part: Partial<SubtitleStyle>, key = keyOf("style", part), pause?: number) {
  const { project } = session.get();
  if (project) revise({ style: { ...project.style, ...part } }, key, pause);
}

/** Changes where subtitles are; verses and references have places of their own when taken apart. */
export function setPlace(target: "rest" | "verse" | "reference", part: Partial<Spot>, key = keyOf(target === "rest" ? "style" : target, part), pause?: number) {
  const style = session.get().project?.style;
  if (!style) return;
  if (target === "rest") setStyle(part, key, pause);
  else if (target === "verse" && style.versePlace) setStyle({ versePlace: { ...style.versePlace, ...part } }, key, pause);
  else if (target === "reference" && style.referencePlace) setStyle({ referencePlace: { ...style.referencePlace, ...part } }, key, pause);
}

/** What is behind the layers. Where there is no picture, the next recording starts with it too. */
export function setBackground(part: Partial<Background>) {
  const { project } = session.get();
  if (project) revise({ background: { ...PLAIN, ...project.background, ...part } }, keyOf("background", part));
}

/** What is done to the sound of a recitation. */
export function setEffect(part: Partial<Effect>) {
  const { project } = session.get();
  if (project) revise({ effect: { ...NO_EFFECT, ...project.effect, ...part } }, keyOf("effect", part));
}

/** The shape of the frame; null: that of the recording's own picture. */
export function setShape(shape: FrameShape | null) {
  const { project } = session.get();
  if (project) revise(shape ? { shape, framed: project.picture && true } : { framed: undefined });
}
