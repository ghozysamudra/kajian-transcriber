import { beforeEach, describe, expect, test, vi } from "vitest";
import { CUE_DEFAULTS } from "../pipeline/cues.ts";
import type { Word } from "../pipeline/types.ts";
import type { Project } from "../state/library.ts";
import { currentTime, seek } from "../state/playback.ts";
import { closeProject, session, splitHere, undo } from "../state/session.ts";
import { STYLE_DEFAULTS } from "../style/style.ts";
import { trimCurrent } from "./cutting.ts";

vi.mock("../asr/transcribe.ts", () => ({ transcribe: vi.fn(), listenAgain: vi.fn() }));
vi.mock("../media/read.ts", async (original) => ({ ...(await original<object>()), readMedia: vi.fn(), indexMedia: async () => ({ mode: "keep" }) }));
const undoable = vi.fn();
vi.mock("./parts.tsx", () => ({ toasts: { add: vi.fn() }, undoable: (...args: unknown[]) => undoable(...args) }));

const word = (text: string, start: number): Word => ({ text, start, end: start + 0.5, lang: "id", conf: 0 });

const project = (): Project => ({
  id: "p1",
  name: "kajian",
  size: 4,
  duration: 100,
  shape: "16:9",
  created: 1,
  langs: ["id"],
  heard: 100,
  words: Array.from({ length: 10 }, (_, i) => word(`w${i}`, 5 + 10 * i)),
  peaks: new Uint8Array(2000),
  cues: CUE_DEFAULTS,
  style: STYLE_DEFAULTS,
});

beforeEach(() => {
  closeProject();
  session.set({ project: project() });
  seek(0);
});

describe("trimCurrent", () => {
  test("trims the start of the current part to the playhead and keeps playhead at part start", () => {
    seek(12);
    expect(trimCurrent(-1)).toBe(true);
    expect(session.get().project?.clips).toEqual([{ start: 12, end: 100 }]);
    expect(currentTime()).toBe(0);
    undo();
    expect(session.get().project?.clips).toBeUndefined();
  });

  test("trims the end of the current part to the playhead in a multi-part timeline", () => {
    splitHere(40);
    seek(65);
    expect(trimCurrent(1)).toBe(true);
    expect(session.get().project?.clips).toEqual([
      { start: 0, end: 40 },
      { start: 40, end: 65 },
    ]);
    expect(currentTime()).toBe(65);
  });

  test("does nothing when the playhead is at a clip edge", () => {
    seek(0);
    expect(trimCurrent(-1)).toBe(false);
    expect(trimCurrent(1)).toBe(false);
    expect(session.get().project?.clips).toBeUndefined();
  });
});
