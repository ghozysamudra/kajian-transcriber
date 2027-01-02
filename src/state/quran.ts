import { useMemo } from "react";
import { onLocale, t } from "../app/i18n.ts";
import { isArabic, isReference } from "../pipeline/text.ts";
import type { Word } from "../pipeline/types.ts";
import type { Verse } from "../quran/find.ts";
import type { QuranReply, QuranRequest, Request } from "../quran/quran.worker.ts";
import { writingOf } from "../quran/writing.ts";
import { commentaryOf } from "./cues.ts";
import type { Project } from "./library.ts";
import { facts } from "./facts.ts";
import { session, useSession } from "./session.ts";
import { createStore, useStore } from "./store.ts";

// Quotations from the Qur'an in the original transcript. They are looked for again whenever it changes, and only ever
// suggested: nothing is replaced until somebody has looked at it.

/** A quotation, with the words it was heard as: these find it again after something else in the text was changed. */
interface Quotation extends Omit<Verse, "from" | "to"> {
  heard: Word[];
}

interface Quotations {
  /** Found by looking through the transcript. */
  found: Quotation[];
  /** Found in words that were selected. */
  picked: Quotation[];
}

const EMPTY: Quotations = { found: [], picked: [] };
const quotations = createStore<Quotations>(EMPTY);

const quotation = (words: Word[], { from, to, ...rest }: Verse): Quotation => ({ ...rest, heard: words.slice(from, to) });

// The worker

let worker: Worker | null = null;
let count = 0;
const waiting = new Map<number, { resolve: (reply: QuranReply) => void; reject: (error: Error) => void }>();

function stopWorker(error: Error) {
  worker?.terminate();
  worker = null;
  for (const { reject } of waiting.values()) reject(error);
  waiting.clear();
}

export function ask(request: Request): Promise<QuranReply> {
  if (!worker) {
    worker = new Worker(new URL("../quran/quran.worker.ts", import.meta.url), { type: "module", name: "quran" });
    worker.onmessage = ({ data }: MessageEvent<QuranReply>) => {
      const asked = waiting.get(data.id);
      waiting.delete(data.id);
      if (!("error" in data)) return asked?.resolve(data);
      asked?.reject(new Error(data.error));
      // Some browsers don't try again to load a module that failed, such as a translation while offline. A new worker does.
      if (waiting.size === 0) stopWorker(new Error(data.error));
    };
    worker.onerror = (event) => stopWorker(new Error(event.message || "The text of the Qur’an could not be loaded."));
  }
  const id = ++count;
  return new Promise((resolve, reject) => {
    waiting.set(id, { resolve, reject });
    (worker as Worker).postMessage({ id, ...request } satisfies QuranRequest);
  });
}

async function find(words: Word[], within?: [from: number, to: number]): Promise<Verse[]> {
  const reply = await ask({ words, within });
  return "verses" in reply ? reply.verses : [];
}

// Looking through the transcript

/** While a transcript is growing, looking through it takes at most this part of the time. */
const SHARE = 0.1;
const LAG = 600;

let open: string | undefined;
let latest: Word[] | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;
let looking = false;
let took = 0;

const mayQuote = (words: Word[]) => words.some((w) => !w.quran && isArabic(w.text));

function lookSoon() {
  if (looking || timer !== undefined) return;
  timer = setTimeout(() => void look(), Math.max(LAG, took / SHARE));
}

async function look() {
  timer = undefined;
  const [id, words] = [open, latest];
  if (!words) return;
  looking = true;
  const begin = performance.now();
  try {
    const verses = mayQuote(words) ? await find(words) : [];
    if (open === id) quotations.set({ found: verses.map((verse) => quotation(words, verse)) });
  } catch {
    // Suggestions are an extra: the next change to the text tries again.
  }
  looking = false;
  took = performance.now() - begin;
  if (latest !== words) lookSoon();
}

function onChange() {
  const { project } = session.get();
  if (project?.words === latest && project?.id === open) return;
  if (project?.id !== open) {
    open = project?.id;
    quotations.set(EMPTY);
    clearTimeout(timer);
    [timer, took] = [undefined, 0];
    if (!project) stopWorker(new Error("The transcript was closed."));
  }
  latest = project?.words;
  // In a recitation, the verses take their place by themselves.
  if (latest?.length && !project?.murottal) lookSoon();
}
session.subscribe(onChange);
onChange();

// What the verses mean

let looked: { words?: Word[]; cues?: Project["cues"]; langs?: string; loading: Promise<void> } = { loading: Promise.resolve() };

/** Looks up the verses in the transcript, and what they mean and how else they are written if that is wanted, unless it is known. */
function lookUp(project: Project): Promise<void> {
  const { words, cues } = project;
  const { lang, secondLang, translated, facts: known } = commentaryOf(project);
  const langs: ("id" | "en")[] = translated ? (secondLang ? [lang, secondLang] : [lang]) : [];
  const key = langs.join("+");
  if (looked.words === words && looked.cues === cues && looked.langs === key) return looked.loading;
  const writing = writingOf(cues);
  const isKnown = (ref: string) => {
    const found = known.get(ref);
    return found !== undefined && langs.every((l) => found.meaning[l] !== undefined) && (writing === null || found.written?.[writing] !== undefined);
  };
  const refs = [...new Set(words.flatMap((w) => (w.quran && !isKnown(w.quran) ? [w.quran] : [])))];
  const load = async () => {
    const reply = await ask({ refs, langs, writing: cues });
    if (!("facts" in reply)) return;
    const next = new Map(facts.get().ayahs);
    for (const [ref, found] of reply.facts) {
      const old = next.get(ref);
      next.set(ref, { ...found, meaning: { ...old?.meaning, ...found.meaning }, written: { ...old?.written, ...found.written } });
    }
    facts.set({ ayahs: next });
  };
  const loading = refs.length ? load() : Promise.resolve();
  looked = { words, cues, langs: key, loading };
  // The next change to the text tries again, and so does an export.
  loading.catch(() => {
    if (looked.loading === loading) looked = { loading: Promise.resolve() };
  });
  return loading;
}

/** Waits until the subtitles are complete; fails when the translation of the verses in them, or the text they are to be written in, cannot be loaded. */
export async function subtitlesReady(): Promise<void> {
  const { project } = session.get();
  if (!project) return;
  try {
    await lookUp(project);
  } catch {
    throw new Error(writingOf(project.cues) === null ? t().meaningFailed : t().versesFailed);
  }
}

function onProject() {
  const { project } = session.get();
  if (project) lookUp(project).catch(() => {});
}
session.subscribe(onProject);
onLocale(onProject);
onProject();

/** Looks for quotations in words[from..to) of the original, and says how many there are. */
export async function pickVerses(from: number, to: number): Promise<number> {
  const { project } = session.get();
  if (!project) return 0;
  const { words } = project;
  const verses = await find(words, [from, to]);
  if (session.get().project?.id !== project.id) return 0;
  quotations.set({
    // The reference after a verse is replaced together with it.
    picked: verses.map((verse) => quotation(words, words[verse.to] && isReference(words[verse.to]) ? { ...verse, to: verse.to + 1 } : verse)),
  });
  return verses.length;
}

// What is still to be decided

/** Where the quotations stand in the words as they are now; those whose own words were changed are left out. */
function locate(words: Word[], list: Quotation[]): Verse[] {
  if (list.length === 0) return [];
  const starts = new Set(list.map(({ heard }) => heard[0]));
  const at = new Map<Word, number>();
  words.forEach((w, i) => starts.has(w) && at.set(w, i));
  return list.flatMap(({ heard, ...rest }) => {
    const from = at.get(heard[0]);
    if (from === undefined || !heard.every((w, i) => words[from + i] === w)) return [];
    return [{ ...rest, from, to: from + heard.length }];
  });
}

/** Whether somebody has decided to leave this part of the recording as it was heard. */
function isLeft(words: Word[], { from, to }: Verse, left: Project["leftAsHeard"]): boolean {
  const [start, end] = [words[from].start, words[to - 1].end];
  return left?.some(([a, b]) => Math.min(b, end) - Math.max(a, start) > (end - start) / 2) ?? false;
}

const NONE: Verse[] = [];

/** The quotations that nobody has decided about yet, or those in the words that were selected. */
export function useVerses(which: keyof Quotations): Verse[] {
  const list = useStore(quotations, (s) => s[which]);
  const words = useSession((s) => s.project?.words);
  const left = useSession((s) => s.project?.leftAsHeard);
  return useMemo(() => {
    if (!words || list.length === 0) return NONE;
    const verses = locate(words, list);
    return which === "picked" ? verses : verses.filter((verse) => !isLeft(words, verse, left));
  }, [words, list, left, which]);
}
