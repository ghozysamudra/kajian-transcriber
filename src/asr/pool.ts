import type { RawWord } from "../engine/wasm.ts";
import type { Lang } from "../pipeline/types.ts";
import type { SpeechReply, SpeechRequest } from "./speech.worker.ts";

export interface Task {
  lang: Lang;
  /** Called when a worker takes the task, so that waiting tasks hold no copy of the sound. */
  pieces: () => Int16Array<ArrayBuffer>[];
  phrase?: boolean;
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
  langs: readonly Lang[];
  job?: Job;
}

/** How many workers this device should run for so many languages. */
function workerCount(languages: number): number {
  const cores = navigator.hardwareConcurrency || 4;
  // In gigabytes; not every browser tells.
  const { deviceMemory = 8 } = navigator as { deviceMemory?: number };
  // One core stays free for the page. A worker with its model takes about 170 MB, which is a lot for a phone.
  const most = Math.min(deviceMemory < 8 ? 3 : 6, Math.max(1, cores - 1));
  return most < languages ? most : Math.floor(most / languages) * languages;
}

/** Speech workers that share the work. Where there are enough of them, each one only ever loads one language. */
export class SpeechPool {
  private readonly slots: Slot[] = [];
  private readonly queue: Job[] = [];
  private closed = false;

  constructor(langs: readonly Lang[], size = workerCount(langs.length)) {
    for (let i = 0; i < size; i++) this.add(size >= langs.length ? [langs[i % langs.length]] : langs);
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
  }

  private enqueue(job: Job) {
    const at = this.queue.findIndex((j) => j.order > job.order);
    this.queue.splice(at < 0 ? this.queue.length : at, 0, job);
  }

  private add(langs: readonly Lang[]) {
    const worker = new Worker(new URL("./speech.worker.ts", import.meta.url), { type: "module", name: `speech ${langs.join(" ")}` });
    const slot: Slot = { worker, langs };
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
  }

  /** A worker that failed may be out of memory: start afresh, and give up on a task that fails twice. */
  private fail(slot: Slot, message: string) {
    slot.worker.terminate();
    this.slots.splice(this.slots.indexOf(slot), 1);
    const { job } = slot;
    if (this.closed) return;
    if (job && ++job.attempts > 1) return this.close(new Error(message));
    this.add(slot.langs);
    if (job) this.enqueue(job);
    this.dispatch();
  }

  private dispatch() {
    for (const slot of this.slots) {
      if (slot.job) continue;
      const at = this.queue.findIndex((j) => slot.langs.includes(j.lang));
      if (at < 0) continue;
      const [job] = this.queue.splice(at, 1);
      slot.job = job;
      const pieces = job.pieces();
      const request: SpeechRequest = { lang: job.lang, pieces, phrase: job.phrase ?? false };
      slot.worker.postMessage(
        request,
        pieces.map((p) => p.buffer),
      );
    }
  }
}
