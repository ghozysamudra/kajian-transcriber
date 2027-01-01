import type { RawWord } from "../engine/wasm.ts";
import { loadEngine, loadModel } from "../models/models.ts";
import type { Lang } from "../pipeline/types.ts";
import type { SpeechReply, SpeechRequest } from "./speech.worker.ts";

export interface Task {
  lang: Lang;
  /** Called when a worker takes the task, so that waiting tasks hold no copy of the sound. */
  pieces: () => Int16Array<ArrayBuffer>[];
  phrase?: boolean;
  beam?: number;
  /** Lower goes first. */
  order: number;
  onProgress?: (seconds: number) => void;
}

interface Job extends Task {
  attempts: number;
  resolve: (words: RawWord[][]) => void;
  reject: (error: unknown) => void;
}

interface Slot {
  worker: Worker;
  /** Language currently loaded in this worker (or being pre-warmed). */
  lang: Lang;
  /** True once `init` has been posted with the shared compiled WASM + VAD. */
  initialized: boolean;
  job?: Job;
}

export interface SharedAssets {
  wasm: WebAssembly.Module;
  vad: Uint8Array<ArrayBuffer>;
}

/** How many workers this device should run, without throwing away cores on non-multiples of `languages`. */
export function workerCount(): number {
  const cores = navigator.hardwareConcurrency || 4;
  // In gigabytes; not every browser tells (and Chromium caps at 8).
  const { deviceMemory = 8 } = navigator as { deviceMemory?: number };
  // Each worker holds one recognizer (about 130 MB at work, 165 MB for Arabic) and frees it before switching languages.
  const cap = deviceMemory < 4 ? 2 : deviceMemory < 8 ? 4 : 12;
  return Math.max(1, Math.min(cap, Math.max(1, cores - 1)));
}

/**
 * Speech workers that share the work. WASM is compiled once and each model is gunzipped once on startup, then distributed
 * to workers. Workers stick to their loaded language while it has work, and steal from lagging languages when idle.
 */
export class SpeechPool {
  private readonly langs: readonly Lang[];
  private readonly slots: Slot[] = [];
  private readonly queue: Job[] = [];
  private readonly vadReady: Promise<SharedAssets>;
  private sharedWasm?: WebAssembly.Module;
  private sharedVad?: Uint8Array<ArrayBuffer>;
  private draining = false;
  private closed = false;

  constructor(langs: readonly Lang[], size = workerCount()) {
    this.langs = langs;
    for (let i = 0; i < size; i++) this.add(langs[i % langs.length]);
    this.vadReady = this.bootstrap();
  }

  /** Resolves as soon as WASM + VAD are ready (~20 ms), without waiting for the larger ASR models to gunzip. */
  get assets(): Promise<SharedAssets> {
    return this.vadReady;
  }

  get isClosed(): boolean {
    return this.closed;
  }

  /** Tells the pool no more new blocks will be added, allowing idle workers to steal any remaining tail work. */
  markDraining() {
    this.draining = true;
    this.dispatch();
  }

  run(task: Task): Promise<RawWord[][]> {
    return new Promise((resolve, reject) => {
      if (this.closed) return reject(new DOMException("Stopped", "AbortError"));
      const job: Job = { ...task, attempts: 0, resolve, reject };
      this.enqueue(job);
      this.dispatch();
    });
  }

  close(reason: unknown = new DOMException("Stopped", "AbortError")) {
    this.closed = true;
    for (const slot of this.slots) {
      slot.worker.terminate();
      slot.job?.reject(reason);
    }
    for (const job of this.queue) job.reject(reason);
    this.slots.length = 0;
    this.queue.length = 0;
    this.sharedWasm = undefined;
    this.sharedVad = undefined;
  }

  /**
   * Compiles WASM once and gunzips VAD + each initially assigned model once. Returns as soon as WASM + VAD are ready
   * so media decoding overlaps with ASR model decompression.
   */
  private bootstrap(): Promise<SharedAssets> {
    const initialLangs = [...new Set(this.slots.map((s) => s.lang))];
    const basePromise = Promise.all([loadEngine(), loadModel("vad")]).then(
      ([wasm, vad]): SharedAssets => {
        if (!this.closed) {
          this.sharedWasm = wasm;
          this.sharedVad = vad;
        }
        return { wasm, vad };
      },
      (error) => {
        this.close(error);
        throw error;
      },
    );

    // Kick off ASR model decompression in parallel and initialize each language's slots as soon as its model is unpacked.
    for (const lang of initialLangs) {
      Promise.all([basePromise, loadModel(lang)]).then(
        ([{ wasm, vad }, bytes]) => {
          if (this.closed) return;
          const targets = this.slots.filter((s) => !s.initialized && s.lang === lang);
          targets.forEach((slot, i) => {
            slot.initialized = true;
            const msg: SpeechRequest = { type: "init", wasm, vad, model: { lang, bytes } };
            const transfer: Transferable[] = i === targets.length - 1 ? [bytes.buffer] : [];
            slot.worker.postMessage(msg, transfer);
          });
        },
        (error) => {
          if (!this.closed) this.close(error);
        },
      );
    }

    return basePromise;
  }

  private enqueue(job: Job) {
    const at = this.queue.findIndex((j) => j.order > job.order);
    this.queue.splice(at < 0 ? this.queue.length : at, 0, job);
  }

  private add(lang: Lang): Slot {
    const worker = new Worker(new URL("./speech.worker.ts", import.meta.url), { type: "module", name: `speech ${lang}` });
    const slot: Slot = { worker, lang, initialized: false };
    if (this.sharedWasm && this.sharedVad) {
      slot.initialized = true;
      const msg: SpeechRequest = { type: "init", wasm: this.sharedWasm, vad: this.sharedVad };
      worker.postMessage(msg);
    }
    worker.onmessage = ({ data }: MessageEvent<SpeechReply>) => {
      const { job } = slot;
      if (data.type === "progress") return job?.onProgress?.(data.seconds);
      if (data.type === "error") return this.fail(slot, data.message);
      slot.job = undefined;
      job?.resolve(data.words);
      this.dispatch();
    };
    worker.onerror = (e) => this.fail(slot, e.message || "A speech worker stopped unexpectedly.");
    this.slots.push(slot);
    return slot;
  }

  /** A worker that failed may be out of memory: start afresh, and give up on a task that fails twice. */
  private fail(slot: Slot, message: string) {
    slot.worker.terminate();
    const idx = this.slots.indexOf(slot);
    if (idx >= 0) this.slots.splice(idx, 1);
    const { job } = slot;
    if (this.closed) return;
    if (job && ++job.attempts > 1) return this.close(new Error(message));
    this.add(slot.lang);
    if (job) this.enqueue(job);
    this.dispatch();
  }

  private pickJobFor(slot: Slot): number {
    // 1. Prefer the language already loaded in this worker (zero reload cost).
    const same = this.queue.findIndex((j) => j.lang === slot.lang);
    if (same >= 0) return same;
    if (this.queue.length === 0) return -1;

    // 2. Steal work from another language if:
    //    - we have only 1 worker or fewer workers than languages (shared workers must switch), OR
    //    - we are draining the final queue (avoid tail stragglers), OR
    //    - another language has a meaningful backlog (>= 2 queued jobs, e.g. uneven cores or slower language), OR
    //    - no worker currently owns that queued language.
    const fewWorkers = this.slots.length === 1 || this.slots.length < this.langs.length;
    const counts = new Map<Lang, number>();
    for (const j of this.queue) counts.set(j.lang, (counts.get(j.lang) ?? 0) + 1);

    let bestLang: Lang | null = null;
    let bestCount = 0;
    let orphanLang: Lang | null = null;
    for (const [lang, count] of counts) {
      if (!orphanLang && !this.slots.some((s) => s.lang === lang)) orphanLang = lang;
      if (count > bestCount) {
        bestLang = lang;
        bestCount = count;
      }
    }
    if (orphanLang) return this.queue.findIndex((j) => j.lang === orphanLang);
    if (!bestLang) return -1;
    if (!fewWorkers && !this.draining && bestCount < 2) return -1;
    return this.queue.findIndex((j) => j.lang === bestLang);
  }

  private dispatch() {
    for (const slot of this.slots) {
      if (slot.job) continue;
      const at = this.pickJobFor(slot);
      if (at < 0) continue;
      const [job] = this.queue.splice(at, 1);
      slot.job = job;
      slot.lang = job.lang;
      const pieces = job.pieces();
      const request: SpeechRequest = {
        type: "run",
        lang: job.lang,
        pieces,
        phrase: job.phrase ?? false,
        beam: job.beam,
      };
      slot.worker.postMessage(
        request,
        pieces.map((p) => p.buffer),
      );
    }
  }
}

/** Keeps a single speech worker warm for 90 s so repeated "Listen again" clicks skip WASM compile + model load. */
let warmPool: SpeechPool | null = null;
let warmTimer: ReturnType<typeof setTimeout> | undefined;
let warmInFlight = 0;

export async function runWarm(task: Task): Promise<RawWord[][]> {
  clearTimeout(warmTimer);
  if (!warmPool || warmPool.isClosed) {
    warmPool = new SpeechPool([task.lang], 1);
    warmPool.assets.catch(() => {});
  }
  warmInFlight++;
  try {
    return await warmPool.run(task);
  } finally {
    if (--warmInFlight === 0) {
      warmTimer = setTimeout(() => {
        warmPool?.close();
        warmPool = null;
      }, 90_000);
    }
  }
}
