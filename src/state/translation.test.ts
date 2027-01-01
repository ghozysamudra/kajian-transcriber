import { beforeEach, describe, expect, it } from "vitest";
import { toSrt } from "../export/plain.ts";
import { buildCues, CUE_DEFAULTS } from "../pipeline/cues.ts";
import type { Word } from "../pipeline/types.ts";
import { STYLE_DEFAULTS } from "../style/style.ts";
import { activeTrackOf, activeWordsOf, secondTrackOf } from "./cues.ts";
import type { Project } from "./library.ts";
import {
  closeProject,
  deleteTranslation,
  editText,
  redo,
  replaceAll,
  session,
  setActiveTrack,
  setBilingual,
  setSecondTrack,
  undo,
} from "./session.ts";

function sampleProject(): Project {
  const arabic: Word[] = [
    { text: "السلام", start: 0, end: 0.5, lang: "ar", conf: -0.1, para: true },
    { text: "عليكم.", start: 0.55, end: 1.1, lang: "ar", conf: -0.1 },
    { text: "مرحبا", start: 1.5, end: 2.0, lang: "ar", conf: -0.1 },
    { text: "بكم.", start: 2.05, end: 2.6, lang: "ar", conf: -0.1 },
  ];
  const indonesian: Word[] = [
    { text: "Semoga", start: 0, end: 0.35, lang: "id", conf: 0, para: true },
    { text: "keselamatan", start: 0.35, end: 0.75, lang: "id", conf: 0 },
    { text: "atas", start: 0.75, end: 0.9, lang: "id", conf: 0 },
    { text: "kalian.", start: 0.9, end: 1.1, lang: "id", conf: 0 },
    { text: "Selamat", start: 1.5, end: 2.05, lang: "id", conf: 0 },
    { text: "datang.", start: 2.05, end: 2.6, lang: "id", conf: 0 },
  ];
  return {
    id: "p1",
    name: "arab-to-id",
    size: 1234,
    duration: 3,
    shape: "9:16",
    created: 1,
    langs: ["ar"],
    heard: 3,
    words: arabic,
    translations: {
      id: {
        lang: "id",
        words: indonesian,
        cache: { h1: "Semoga keselamatan atas kalian." },
        model: "gemini-3.5-flash-lite",
        updated: 2,
      },
    },
    activeTrack: "id",
    peaks: new Uint8Array(60),
    cues: CUE_DEFAULTS,
    style: STYLE_DEFAULTS,
  };
}

describe("translation tracks in session state", () => {
  beforeEach(() => {
    closeProject();
    session.set({ project: sampleProject() });
  });

  it("resolves activeTrack and activeWords between original and translated tracks", () => {
    const p = session.get().project;
    expect(activeTrackOf(p)).toBe("id");
    expect(activeWordsOf(p).map((w) => w.text)).toContain("Selamat");

    setActiveTrack("original");
    const after = session.get().project;
    expect(activeTrackOf(after)).toBe("original");
    expect(activeWordsOf(after)[0].text).toBe("السلام");
  });

  it("edits, replaces, and undoes/redoes on translated tracks without touching original Arabic words", () => {
    editText(4, 6, "Selamat datang semuanya.");
    expect(activeWordsOf(session.get().project).map((w) => w.text).slice(4)).toEqual(["Selamat", "datang", "semuanya."]);
    // Original Arabic words stay intact.
    expect(session.get().project?.words.map((w) => w.text)).toEqual(["السلام", "عليكم.", "مرحبا", "بكم."]);

    replaceAll([{ from: 0, to: 1, text: "Salam" }]);
    expect(activeWordsOf(session.get().project)[0].text).toBe("Salam");

    undo();
    expect(activeWordsOf(session.get().project)[0].text).toBe("Semoga");

    undo();
    expect(activeWordsOf(session.get().project).map((w) => w.text).slice(4)).toEqual(["Selamat", "datang."]);

    redo();
    expect(activeWordsOf(session.get().project).map((w) => w.text).slice(4)).toEqual(["Selamat", "datang", "semuanya."]);
  });

  it("generates Indonesian SRT from the translated track and falls back to original on deleteTranslation", () => {
    const words = activeWordsOf(session.get().project);
    const cues = buildCues(words, CUE_DEFAULTS);
    const srt = toSrt(words, cues);
    expect(srt).toContain("Semoga keselamatan atas kalian.");
    expect(srt).toContain("Selamat datang.");

    deleteTranslation("id");
    expect(activeTrackOf(session.get().project)).toBe("original");
    expect(session.get().project?.translations).toBeUndefined();
  });
});

describe("two languages together", () => {
  const shown = () => [activeTrackOf(session.get().project), secondTrackOf(session.get().project)];
  const indonesian = () => session.get().project?.translations?.id?.words.map((w) => w.text).join(" ");

  beforeEach(() => {
    closeProject();
    session.set({ project: sampleProject() });
  });

  it("puts the translation below what was said, and takes it away again", () => {
    expect(shown()).toEqual(["id", null]);
    setBilingual(true);
    expect(shown()).toEqual(["original", "id"]);
    setBilingual(false);
    expect(shown()).toEqual(["original", null]);
    // Also from the original, which has the latest translation below it then.
    setBilingual(true);
    expect(shown()).toEqual(["original", "id"]);
    undo();
    undo();
    undo();
    expect(shown()).toEqual(["id", null]);
  });

  it("changes their places when the one below is chosen", () => {
    setBilingual(true);
    setActiveTrack("id");
    expect(shown()).toEqual(["id", "original"]);
    setActiveTrack("original");
    expect(shown()).toEqual(["original", "id"]);
  });

  it("never shows the same one twice, and nothing where there is no other", () => {
    setSecondTrack("id");
    expect(shown()).toEqual(["id", "original"]);
    setSecondTrack("en");
    expect(shown()).toEqual(["id", "original"]);
    session.set({ project: { ...sampleProject(), translations: undefined, activeTrack: "original" } });
    setBilingual(true);
    expect(shown()).toEqual(["original", null]);
  });

  it("corrects the text below where it is, and what is above stays above", () => {
    setBilingual(true);
    editText(4, 6, "Selamat datang semuanya.", undefined, "id");
    expect(indonesian()).toBe("Semoga keselamatan atas kalian. Selamat datang semuanya.");
    expect(session.get().project?.words.map((w) => w.text)).toEqual(["السلام", "عليكم.", "مرحبا", "بكم."]);
    undo();
    expect(indonesian()).toBe("Semoga keselamatan atas kalian. Selamat datang.");
    expect(shown()).toEqual(["original", "id"]);
  });

  it("ends when the translation is deleted, whichever place it has", () => {
    setBilingual(true);
    deleteTranslation("id");
    expect(shown()).toEqual(["original", null]);
    undo();
    expect(shown()).toEqual(["original", "id"]);
    setActiveTrack("id");
    deleteTranslation("id");
    expect(shown()).toEqual(["original", null]);
    expect(session.get().project?.second).toBeUndefined();
  });
});
