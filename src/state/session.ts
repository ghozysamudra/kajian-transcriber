import type { Progress } from "../asr/transcribe.ts";
import { listenAgain, transcribe } from "../asr/transcribe.ts";
import { FileError, indexMedia, readMedia, Recording } from "../media/read.ts";
import type { CueOptions } from "../pipeline/cues.ts";
import { retime } from "../pipeline/retime.ts";
import { withPunctuationOf } from "../pipeline/text.ts";
import type { Lang, Word } from "../pipeline/types.ts";
import type { SubtitleStyle } from "../style/style.ts";
import { type FrameShape, loadSettings, openProject, type Project, saveProject, saveSettings } from "./library.ts";
import { linkOf, openLink } from "./link.ts";
import { clearFailed, mediaDuration, preservePlayback, resetPlayback } from "./playback.ts";
import { createStore, useStore } from "./store.ts";

/** The transcript that is open, and what is being done to it. */
export interface Session {
  project: Project | null;
  /** The file, for the player; null until the one of a saved transcript is opened again. */
  source: string | null;
  /** Its sound as the app decoded it, for when the browser cannot play it. */
  sound: string | null;
  /** The transcription that is running. */
  progress: Progress | null;
  /** Why the last one stopped; `final`: it would stop there again. */
  error: { message: string; final: boolean } | null;
  /** The browser refused to keep the transcript: it will be gone with the page. */
  unsaved: boolean;
  /** Earlier and undone versions of the words. */
  past: Word[][];
  future: Word[][];
}

const EMPTY: Session = { project: null, source: null, sound: null, progress: null, error: null, unsaved: false, past: [], future: [] };

export const session = createStore<Session>(EMPTY);
export const useSession = <S>(select: (state: Session) => S) => useStore(session, select);

let file: File | null = null;
let recording: Recording | null = null;
let running: AbortController | null = null;
let indexing: AbortController | null = null;
let wantWav = false;

export const currentFile = () => file;

export const PEAKS_PER_SECOND = 20;
const UNDO_STEPS = 100;

// Saving

let timer: ReturnType<typeof setTimeout> | undefined;

function saveNow() {
  clearTimeout(timer);
  const { project } = session.get();
  if (!project?.words.length) return;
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
  indexing?.abort();
  indexing = null;
  wantWav = false;
  saveNow();
  setSource(null);
  resetPlayback();
  file = recording = null;
  session.set(EMPTY);
}

export async function startTranscription(chosen: File, langs: Lang[], fast = loadSettings().fast) {
  closeProject();
  const settings = loadSettings();
  saveSettings({ langs, fast });
  // Asks the browser not to clear the transcripts and the models when the disk fills up.
  void navigator.storage?.persist?.().catch(() => {});
  file = chosen;
  const project: Project = {
    id: crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`,
    name: chosen.name.replace(/\.[^.]+$/, ""),
    size: chosen.size,
    link: linkOf(chosen),
    duration: 0,
    shape: settings.shape,
    created: Date.now(),
    langs,
    heard: 0,
    words: [],
    peaks: new Uint8Array(0),
    cues: settings.cues,
    style: settings.style,
  };
  session.set({ project, progress: { phase: "start" } });
  setSource(chosen);
  await run(chosen, project.id, langs, true, fast ? 2 : 4);
}

/** Whether a transcript stops before its recording does. */
export const isUnfinished = ({ heard, duration }: { heard: number; duration: number }) => heard < duration - 2;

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
  const awake = await navigator.wakeLock?.request("screen").catch(() => null);
  const initialProject = session.get().project;
  const { words = [], heard = 0 } = initialProject ?? {};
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
      beam,
      after: heard > 0 ? { words, heard } : undefined,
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
        update(info);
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
        update({ words: [...(session.get().project?.words ?? []), ...words] });
        save();
      },
    });
    update({ heard: recording.seconds });
  } catch (error) {
    if (current() && !controller.signal.aborted) {
      session.set({ error: { message: error instanceof Error ? error.message : String(error), final: error instanceof FileError } });
    }
  } finally {
    void awake?.release();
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
  if (linked && linked.size === project.size) attachFile(linked);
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

function setWords(words: Word[]) {
  const { project, past } = session.get();
  if (!project || words === project.words) return;
  session.set({ past: [...past.slice(1 - UNDO_STEPS), project.words], future: [] });
  change({ words });
}

export function undo() {
  const { project, past, future } = session.get();
  const words = past.at(-1);
  if (!project || !words) return;
  session.set({ past: past.slice(0, -1), future: [project.words, ...future] });
  change({ words });
}

export function redo() {
  const { project, past, future } = session.get();
  const [words, ...rest] = future;
  if (!project || !words) return;
  session.set({ past: [...past, project.words], future: rest });
  change({ words });
}

/** Replaces words[from..to), keeping the paragraph start where it was. */
function replaceWords(from: number, to: number, next: Word[]) {
  const { project } = session.get();
  if (!project) return;
  const { words } = project;
  const after = words.slice(to);
  // A paragraph that is emptied hands its start to what follows.
  if (next.length === 0 && words[from]?.para && after[0] && !after[0].para) after[0] = { ...after[0], para: true };
  setWords([...words.slice(0, from), ...next, ...after]);
}

/** Puts new text in the place of words[from..to). Every line of it is a paragraph; `breakAt` starts a new subtitle there. */
export function editText(from: number, to: number, text: string, breakAt?: number) {
  const { project } = session.get();
  if (!project) return;
  const old = project.words.slice(from, to);
  const next = retime(old, text);
  let at = 0;
  for (const line of text.split("\n")) {
    if (at > 0 && at < next.length && !next[at].para) next[at] = { ...next[at], para: true };
    at += line.split(/\s+/).filter(Boolean).length;
  }
  if (breakAt && next[breakAt]) next[breakAt] = { ...next[breakAt], cue: "new" };
  if (next.length === old.length && next.every((w, i) => w === old[i])) return;
  replaceWords(from, to, next);
}

/** Starts or removes a paragraph at a word. */
export function setParagraph(index: number, para: boolean) {
  const { project } = session.get();
  if (project?.words[index]) setWords(project.words.map((w, i) => (i === index ? { ...w, para: para || undefined } : w)));
}

/** Makes one subtitle of words[from..to), whatever the limits say. */
export function joinSubtitles(from: number, to: number) {
  const { project } = session.get();
  if (!project) return;
  setWords(
    project.words.map((w, i) => {
      if (i < from || i > to) return w;
      return { ...w, cue: i === from || i === to ? "new" : "same" };
    }),
  );
}

/** Forgets the subtitle breaks that were set by hand. */
export function resetBreaks() {
  const { project } = session.get();
  if (project) setWords(project.words.map((w) => (w.cue ? { ...w, cue: undefined } : w)));
}

/** Hears words[from..to) again as another language. */
export async function changeLanguage(from: number, to: number, lang: Lang) {
  const { project } = session.get();
  if (!project || !file) throw new Error("Choose the recording first.");
  const old = project.words.slice(from, to);
  const [start, end] = [Math.max(old[0].start - 0.15, project.words[from - 1]?.end ?? 0), old[old.length - 1].end + 0.1];
  let sound: Int16Array<ArrayBuffer>;
  if (recording) sound = recording.slice(start, end);
  else {
    const part = new Recording(end - start);
    await readMedia(file, { onAudio: (pcm) => part.push(pcm) }, { from: start, to: end, vad: false });
    sound = part.slice(0, part.seconds);
  }
  const heard = await listenAgain(sound, start, lang);
  if (heard.length === 0) throw new Error("Nothing was understood in that language.");
  // The transcript may have grown or been edited in the meantime.
  const { words } = session.get().project ?? { words: [] as Word[] };
  const at = words.indexOf(old[0]);
  if (at < 0 || words[at + old.length - 1] !== old[old.length - 1]) throw new Error("The text was changed in the meantime.");
  heard[0] = { ...heard[0], para: old[0].para, cue: old[0].cue };
  const last = heard[heard.length - 1];
  heard[heard.length - 1] = { ...last, text: withPunctuationOf(last.text, old[old.length - 1].text) };
  replaceWords(at, at + old.length, heard);
}

/** Replaces every occurrence, also of several words in a row. Returns how many there were. */
export function replaceAll(ranges: { from: number; to: number; text: string }[]) {
  const { project } = session.get();
  if (!project || ranges.length === 0) return;
  const words: Word[] = [];
  let at = 0;
  for (const { from, to, text } of ranges) {
    words.push(...project.words.slice(at, from), ...retime(project.words.slice(from, to), text));
    at = to;
  }
  setWords([...words, ...project.words.slice(at)]);
}

// Settings

export const rename = (name: string) => change({ name });

export function setCueOptions(part: Partial<CueOptions>) {
  const { project } = session.get();
  if (!project) return;
  const cues = { ...project.cues, ...part };
  saveSettings({ cues });
  change({ cues });
}

export function setStyle(part: Partial<SubtitleStyle>) {
  const { project } = session.get();
  if (!project) return;
  const style = { ...project.style, ...part };
  saveSettings({ style });
  change({ style });
}

export function setShape(shape: FrameShape) {
  saveSettings({ shape });
  change({ shape });
}
