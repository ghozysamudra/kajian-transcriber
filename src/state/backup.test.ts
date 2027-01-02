import { beforeEach, describe, expect, test, vi } from "vitest";
import { zip } from "../export/zip.ts";
import { CUE_DEFAULTS } from "../pipeline/cues.ts";
import type { Word } from "../pipeline/types.ts";
import { PLAIN } from "../scene/background.ts";
import { LETTERING } from "../scene/lettering.ts";
import type { Layer } from "../scene/scene.ts";
import { STYLE_DEFAULTS } from "../style/style.ts";
import { BackupError, fromBackup, isBackup, toBackup } from "./backup.ts";
import { files, keepFile } from "./files.ts";
import type { Project } from "./library.ts";
import { closeProject, openBackup, session } from "./session.ts";

const here = vi.hoisted(() => ({ ids: new Set<string>(), saved: [] as { id: string; name: string }[] }));
vi.mock("./library.ts", async (original) => ({
  ...(await original<typeof import("./library.ts")>()),
  projectIds: async () => here.ids,
  saveProject: async (project: Project) => void here.saved.push(project),
}));

const say = (text: string, from = 0): Word[] => text.split(" ").map((word, i) => ({ text: word, start: from + i, end: from + i + 0.8, lang: "id", conf: -0.1 }));
const layer = { name: "", width: 100, height: 50, x: 50, y: 50, scale: 1, opacity: 1, radius: 0 };
const layers: Layer[] = [
  { ...layer, id: "l1", kind: "image", name: "Poster", file: "f1" },
  { ...layer, id: "l2", kind: "text", text: { ...LETTERING, content: "Judul\nkedua", width: 40 } },
  { ...layer, id: "l3", kind: "shade", shade: { from: "bottom", color: "#000000", reach: 0.5 }, start: 1, end: 2 },
  { ...layer, id: "l4", kind: "video", name: "Klip", file: "f2", duration: 9, from: 4, volume: 0.5, track: "l1", start: 3, end: 6 },
];

/** With something in all its parts. */
const project: Project = {
  id: "4f1c-a",
  name: "Kajian: Subuh",
  size: 1234,
  duration: 60,
  clips: [{ start: 0, end: 20 }, { start: 30, end: 60 }],
  cutAway: { words: say("yang dibuang", 21), translations: { en: say("removed", 21) } },
  picture: { width: 1920, height: 1080 },
  shape: "9:16",
  framed: true,
  background: { ...PLAIN, kind: "linear", middle: "#123456" },
  layers,
  effect: { kind: "mosque", amount: 0.4 },
  created: 1_798_000_000_000,
  langs: ["id", "ar"],
  heard: 60,
  words: [
    { ...say("Bismillah")[0], para: true, cue: "new" },
    { text: "بِسْمِ", start: 2, end: 3, lang: "ar", conf: 0, quran: "1:1", timed: "hand", at: 0, repeats: [{ start: 4, end: 5 }] },
  ],
  murottal: { surah: 1, heard: say("bismi") },
  translations: { en: { lang: "en", words: say("In the name"), cache: { a1: "In the name" }, model: "gemini", updated: 5 } },
  activeTrack: "en",
  second: "original",
  leftAsHeard: [[3, 4]],
  peaks: new Uint8Array([1, 2, 250]),
  cues: { ...CUE_DEFAULTS, meaning: "id+en", lines: 2, quranText: "uthmani", pauseMarks: true },
  style: {
    ...STYLE_DEFAULTS,
    arabicColor: "#ffcc00",
    secondBelowScale: 0.7,
    secondBelowColor: "#e6be3a",
    secondBelowItalic: false,
    secondBelowGap: 15,
    versePlace: { x: 50, y: 10, align: "left", width: 80 },
    referencePlace: { x: 50, y: 8, align: "center", width: 84 },
  },
};

const problem = (blob: Blob) => fromBackup(blob).then(() => null, (error) => (error instanceof BackupError ? error.reason : error));
const packed = (main: unknown) => zip({ "transcript.json": JSON.stringify(main) }, "");
const main = { app: "kajian-transcriber", format: 1, files: {}, project: JSON.parse(JSON.stringify({ ...project, peaks: undefined })) };

beforeEach(() => {
  closeProject();
  files.set({ loaded: {} });
  here.ids.clear();
  here.saved.length = 0;
});

describe("a backup", () => {
  test("brings back all of a transcript, and the files on its picture", async () => {
    await keepFile(project.id, "f1", new Blob(["image"], { type: "image/png" })).catch(() => {});
    const { project: found, files: added } = await fromBackup(await toBackup(project));
    expect(found).toEqual(project);
    expect([...added.keys()]).toEqual(["f1"]);
    expect([added.get("f1")?.type, await added.get("f1")?.text()]).toEqual(["image/png", "image"]);
  });

  test("leaves out what only works on this device", async () => {
    const found = await fromBackup(await toBackup({ ...project, link: {} as Project["link"] }));
    expect(found.project).not.toHaveProperty("link");
    expect(found.files.size).toBe(0);
  });

  test("can be made of a recording that doesn't say how long it is", async () => {
    const found = await fromBackup(await toBackup({ ...project, duration: Number.POSITIVE_INFINITY, heard: 12 }));
    expect(found.project.duration).toBe(12);
  });

  test("gets settings that came later from the defaults", async () => {
    const { belowGap: _, referencePlace: _ref, secondBelowScale: _sbs, secondBelowColor: _sbc, secondBelowItalic: _sbi, secondBelowGap: _sbg, ...style } = project.style;
    const { references: __, quranText: ___, pauseMarks: ____, ...cues } = project.cues;
    const { project: found } = await fromBackup(await packed({ ...main, project: { ...main.project, style, cues } }));
    expect([found.style, found.cues]).toEqual([
      {
        ...project.style,
        referencePlace: null,
        secondBelowScale: STYLE_DEFAULTS.secondBelowScale,
        secondBelowColor: STYLE_DEFAULTS.secondBelowColor,
        secondBelowItalic: STYLE_DEFAULTS.secondBelowItalic,
        secondBelowGap: STYLE_DEFAULTS.secondBelowGap,
      },
      { ...project.cues, quranText: "simple", pauseMarks: false },
    ]);
  });

  test("isn't made if it couldn't be opened again", async () => {
    await expect(toBackup({ ...project, words: [{ ...project.words[0], start: Number.NaN }] })).rejects.toThrow();
  });

  test("is recognised by its name, or by what it is", async () => {
    const blob = await toBackup(project);
    expect(await isBackup(new File([blob], "Kajian.kajian"))).toBe(true);
    expect(await isBackup(new File([blob], "Kajian.kajian (1).zip"))).toBe(true);
    expect(await isBackup(new File(["ID3"], "kajian.mp3"))).toBe(false);
    expect(await isBackup(new File([], "kajian.mp3"))).toBe(false);
  });
});

describe("a file that can't be opened", () => {
  test("is said to be damaged, newer, or something else", async () => {
    const whole = await toBackup(project);
    expect(await problem(whole.slice(0, whole.size - 30))).toBe("damaged");
    expect(await problem(new Blob(["nothing"]))).toBe("damaged");
    expect(await problem(await zip({ "word/document.xml": "<a/>" }, ""))).toBe("foreign");
    expect(await problem(await packed({ ...main, app: "another" }))).toBe("foreign");
    expect(await problem(await packed({ ...main, format: 2, project: "as it will be" }))).toBe("newer");
    expect(await problem(await packed(main))).toBeNull();
  });

  test.each([
    ["a word without a time", { words: [{ text: "a", lang: "id", conf: 0 }] }],
    ["a word in another language", { words: [{ ...project.words[0], lang: "xx" }] }],
    ["no words", { words: undefined }],
    ["a name for an address", { id: "../other" }],
    ["a file somewhere else", { layers: [{ ...layers[0], file: "../../x" }] }],
    ["a color that gets something from a server", { style: { ...project.style, color: "url(https://example.com/a)" } }],
    ["a place that isn't one", { style: { ...project.style, align: "toString" } }],
  ])("has %s", async (_, part) => {
    expect(await problem(await packed({ ...main, project: { ...main.project, ...part } }))).toBe("damaged");
  });

  test("has nothing in it that isn't known", async () => {
    const { project: found } = await fromBackup(await packed({ ...main, project: { ...main.project, more: 1, words: [{ ...project.words[0], more: 1, written: "x" }] } }));
    expect(found).not.toHaveProperty("more");
    expect(found.words).toEqual([project.words[0]]);
  });

  test("has no file that isn't an image or a video", async () => {
    const files = { "transcript.json": JSON.stringify({ ...main, files: { f1: "text/html" } }), "files/f1": "<script></script>" };
    expect((await fromBackup(await zip(files, ""))).files.get("f1")?.type).toBe("");
  });
});

describe("opening a backup", () => {
  const nameCopy = (name: string) => `${name} (copy)`;

  test("keeps it in this browser, as what it was", async () => {
    const { isCopy, kept } = await openBackup(await fromBackup(await toBackup(project)), nameCopy);
    await kept;
    expect(isCopy).toBe(false);
    expect(session.get().project).toEqual(project);
    expect(here.saved.map(({ id }) => id)).toEqual([project.id]);
  });

  test("leaves the transcript that is here as it is", async () => {
    here.ids.add(project.id);
    const { isCopy } = await openBackup({ project, files: new Map([["f1", new Blob(["image"])]]) }, nameCopy).then((opened) => (opened.kept.catch(() => {}), opened));
    const copy = session.get().project;
    expect(isCopy).toBe(true);
    expect(copy?.id).not.toBe(project.id);
    expect(copy?.name).toBe("Kajian: Subuh (copy)");
    expect(here.saved.every(({ id }) => id === copy?.id)).toBe(true);
    expect(files.get().loaded.f1?.blob.size).toBe(5);
  });
});
