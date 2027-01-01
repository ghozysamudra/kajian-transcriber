// The WebAssembly engine (engine/src/lib.rs + tinyasr's C API) with plain TypeScript around it. Runs in a browser
// worker and in Node, so the tests and the accuracy benchmark exercise exactly the code the app uses.

/** A recognized word. Times in seconds; `conf`: mean log-probability of its tokens (0: certain). */
export interface RawWord {
  text: string;
  start: number;
  end: number;
  conf: number;
  /** Log-probability of its letters after the words before it, if the recognizer knows what Arabic usually says. */
  lm?: number;
  /** Written without a space before it. */
  join?: boolean;
}

export const SAMPLE_RATE = 16_000;
/** Samples the voice-activity model hears at a time (32 ms). */
export const VAD_CHUNK = 512;

type Ptr = number;
interface Exports {
  memory: WebAssembly.Memory;
  kt_alloc(n: number): Ptr;
  kt_dealloc(p: Ptr, n: number): void;
  kt_vad_new(p: Ptr, n: number): Ptr;
  kt_vad_run(v: Ptr, pcm: Ptr, n: number, out: Ptr): number;
  kt_vad_reset(v: Ptr): void;
  kt_decode(m: Ptr, lang: Ptr, pcm: Ptr, n: number, beam: number): Ptr;
  kt_string_free(p: Ptr): void;
  /** Missing in the engine of 1.3, which a browser may still have kept when this code is new. */
  kt_phrases?(m: Ptr, p: Ptr, n: number): number;
  tinyasr_load(a: Ptr, an: number, v: Ptr, vn: number, err: Ptr, en: number): Ptr;
  tinyasr_free(m: Ptr): void;
  tinyasr_file_new(m: Ptr, lang: Ptr, beam: number, err: Ptr, en: number): Ptr;
  tinyasr_file_push(f: Ptr, pcm: Ptr, n: number): void;
  tinyasr_file_finish(f: Ptr): void;
  tinyasr_file_next(f: Ptr): Ptr;
  tinyasr_file_free(f: Ptr): void;
}

const ERR = 512;
const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export class Engine {
  private readonly x: Exports;
  private scratchPtr: Ptr = 0;
  private scratchCap = 0;
  private vadOutPtr: Ptr = 0;
  private vadOutCap = 0;

  private constructor(x: Exports) {
    this.x = x;
  }

  static async create(wasm: BufferSource | WebAssembly.Module): Promise<Engine> {
    const imports = { env: { now: () => performance.now() / 1000 } };
    const module = wasm instanceof WebAssembly.Module ? wasm : await WebAssembly.compile(wasm);
    const instance = await WebAssembly.instantiate(module, imports);
    return new Engine(instance.exports as unknown as Exports);
  }

  /** Bytes of WebAssembly memory in use by this engine and everything loaded into it. */
  get memoryBytes() {
    return this.x.memory.buffer.byteLength;
  }

  private ensureScratch(bytes: number): Ptr {
    if (bytes > this.scratchCap) {
      if (this.scratchPtr) this.x.kt_dealloc(this.scratchPtr, this.scratchCap);
      const next = Math.max(bytes, this.scratchCap * 2, 16 * SAMPLE_RATE * 4);
      const p = this.x.kt_alloc(next);
      if (!p) throw new Error("Out of memory");
      this.scratchPtr = p;
      this.scratchCap = next;
    }
    return this.scratchPtr;
  }

  private ensureVadOut(bytes: number): Ptr {
    if (bytes > this.vadOutCap) {
      if (this.vadOutPtr) this.x.kt_dealloc(this.vadOutPtr, this.vadOutCap);
      const next = Math.max(bytes, this.vadOutCap * 2, 1024 * 4);
      const p = this.x.kt_alloc(next);
      if (!p) throw new Error("Out of memory");
      this.vadOutPtr = p;
      this.vadOutCap = next;
    }
    return this.vadOutPtr;
  }

  private bytes<T>(data: Uint8Array, use: (p: Ptr, n: number) => T): T {
    const p = this.x.kt_alloc(data.length);
    if (!p) throw new Error("Out of memory");
    new Uint8Array(this.x.memory.buffer, p, data.length).set(data);
    try {
      return use(p, data.length);
    } finally {
      this.x.kt_dealloc(p, data.length);
    }
  }

  private cstr<T>(s: string, use: (p: Ptr) => T): T {
    return this.bytes(textEncoder.encode(`${s}\0`), use);
  }

  private floats<T>(data: Float32Array, use: (p: Ptr, n: number) => T): T {
    const p = this.ensureScratch(data.byteLength);
    new Uint8Array(this.x.memory.buffer, p, data.byteLength).set(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
    return use(p, data.length);
  }

  private text(p: Ptr): string {
    const m = new Uint8Array(this.x.memory.buffer);
    let e = p;
    while (m[e]) e++;
    return textDecoder.decode(m.subarray(p, e));
  }

  /** Runs a call that returns null on failure and writes why into an error buffer. */
  private orThrow(what: string, call: (err: Ptr, n: number) => Ptr): Ptr {
    const err = this.x.kt_alloc(ERR);
    new Uint8Array(this.x.memory.buffer)[err] = 0;
    const r = call(err, ERR);
    const why = r ? "" : this.text(err);
    this.x.kt_dealloc(err, ERR);
    if (!r) throw new Error(why || what);
    return r;
  }

  /** `phrases`: what Arabic usually says (engine/src/phrases.rs), to correct the words of the Arabic model by. */
  loadRecognizer(model: Uint8Array, vad: Uint8Array, phrases?: Uint8Array): Recognizer {
    const m = this.bytes(model, (a, an) =>
      this.bytes(vad, (v, vn) => this.orThrow("Could not load the speech model", (e, en) => this.x.tinyasr_load(a, an, v, vn, e, en))),
    );
    if (phrases && this.x.kt_phrases) {
      const known = this.bytes(phrases, (p, n) => this.x.kt_phrases?.(m, p, n));
      if (!known) throw new Error("Could not load the model of Arabic phrases");
    }
    return {
      transcribe: (pcm, lang, options = {}) => this.transcribe(m, pcm, lang, options),
      decode: (pcm, lang, beam = 4) => {
        const p = this.cstr(lang, (l) => this.floats(pcm, (a, n) => this.x.kt_decode(m, l, a, n, beam)));
        if (!p) throw new Error(`This model has no language “${lang}”`);
        const words = JSON.parse(this.text(p)) as RawWord[];
        this.x.kt_string_free(p);
        return words;
      },
      free: () => this.x.tinyasr_free(m),
    };
  }

  private transcribe(m: Ptr, pcm: Float32Array, lang: string, { beam = 4, onProgress }: TranscribeOptions): RawWord[] {
    const f = this.cstr(lang, (l) => this.orThrow("Could not start recognition", (e, en) => this.x.tinyasr_file_new(m, l, beam, e, en)));
    try {
      const words: RawWord[] = [];
      const drain = () => {
        for (let p; (p = this.x.tinyasr_file_next(f)); ) words.push(...(JSON.parse(this.text(p)) as RawWord[]));
      };
      const step = 5 * SAMPLE_RATE;
      for (let at = 0; at < pcm.length; at += step) {
        const part = pcm.subarray(at, at + step);
        this.floats(part, (a, n) => this.x.tinyasr_file_push(f, a, n));
        drain();
        onProgress?.(Math.min(at + step, pcm.length) / SAMPLE_RATE);
      }
      this.x.tinyasr_file_finish(f);
      drain();
      return words;
    } finally {
      this.x.tinyasr_file_free(f);
    }
  }

  loadVad(onnx: Uint8Array): VoiceActivity {
    const v = this.bytes(onnx, (p, n) => this.x.kt_vad_new(p, n));
    if (!v) throw new Error("Could not load the voice activity model");
    return {
      run: (pcm) =>
        this.floats(pcm, (a, n) => {
          const out = this.ensureVadOut(Math.ceil(n / VAD_CHUNK) * 4);
          const k = this.x.kt_vad_run(v, a, n, out);
          return new Float32Array(this.x.memory.buffer, out, k).slice();
        }),
      reset: () => this.x.kt_vad_reset(v),
    };
  }
}

export interface TranscribeOptions {
  beam?: number;
  onProgress?: (seconds: number) => void;
}

export interface Recognizer {
  /** A recording of any length: sentence-sized pieces cut at pauses, with punctuation. */
  transcribe(pcm: Float32Array, lang: string, options?: TranscribeOptions): RawWord[];
  /** One span of up to ~30 s as a whole. */
  decode(pcm: Float32Array, lang: string, beam?: number): RawWord[];
  free(): void;
}

export interface VoiceActivity {
  /** P(speech) for every 32 ms. Goes on from the previous call; lengths must be multiples of VAD_CHUNK. */
  run(pcm: Float32Array): Float32Array;
  reset(): void;
}
