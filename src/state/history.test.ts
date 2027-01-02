import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { CUE_DEFAULTS } from "../pipeline/cues.ts";
import type { Word } from "../pipeline/types.ts";
import { PRESETS, referenceApart, STYLE_DEFAULTS, takenApart } from "../style/style.ts";
import { activeWordsOf, commentaryOf } from "./cues.ts";
import { loadSettings, type Project, saveSettings } from "./library.ts";
import {
  canGoTo,
  closeProject,
  deleteTranslation,
  editText,
  leaveAsHeard,
  putVersesAgain,
  redo,
  rename,
  session,
  setBackground,
  setCueOptions,
  setEffect,
  setPlace,
  setShape,
  setStyle,
  startTranslation,
  undo,
  undoFrom,
} from "./session.ts";

const word = (text: string, start: number, lang: Word["lang"] = "id"): Word => ({ text, start, end: start + 0.5, lang, conf: 0 });

const project = (more: Partial<Project> = {}): Project => ({
  id: "p1",
  name: "kajian",
  size: 4,
  duration: 100,
  shape: "16:9",
  created: 1,
  langs: ["id"],
  heard: 100,
  words: [word("ilmu", 1), word("dan", 2), word("amal", 3)],
  peaks: new Uint8Array(0),
  cues: CUE_DEFAULTS,
  style: STYLE_DEFAULTS,
  ...more,
});

const now = () => session.get().project as Project;
const text = () => activeWordsOf(now()).map((w) => w.text).join(" ");
const steps = () => session.get().past.length;

/** What the browser keeps of the settings. */
let kept: Map<string, string>;

beforeEach(() => {
  vi.useFakeTimers();
  kept = new Map();
  vi.stubGlobal("localStorage", { getItem: (key: string) => kept.get(key) ?? null, setItem: (key: string, value: string) => kept.set(key, value) });
  closeProject();
  session.set({ project: project() });
});

afterEach(() => {
  closeProject();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("undoing", () => {
  test("takes back every kind of change, one after the other", () => {
    const changes: [change: () => void, value: () => unknown][] = [
      [() => editText(0, 1, "Ilmu"), text],
      [() => setStyle({ font: "Poppins" }), () => now().style.font],
      [() => setStyle(PRESETS[3].look), () => now().style],
      [() => setStyle({ belowGap: 80 }), () => now().style.belowGap],
      [() => setStyle({ secondBelowScale: 0.65 }), () => now().style.secondBelowScale],
      [() => setStyle({ secondBelowItalic: false }), () => now().style.secondBelowItalic],
      [() => setStyle({ secondBelowColor: "#ffaa00" }), () => now().style.secondBelowColor],
      [() => setStyle({ secondBelowGap: 20 }), () => now().style.secondBelowGap],
      [() => setCueOptions({ meaning: "id+en" }), () => now().cues.meaning],
      [() => setCueOptions({ meaning: "en+id" }), () => now().cues.meaning],
      [() => setStyle(takenApart(now().style)), () => now().style.versePlace],
      [() => setPlace("verse", { y: 20 }), () => now().style.versePlace?.y],
      [() => setStyle(referenceApart(now().style)), () => now().style.referencePlace],
      [() => setPlace("reference", { y: 12 }), () => now().style.referencePlace?.y],
      [() => setPlace("rest", { align: "left", x: 0 }), () => now().style.align],
      [() => setCueOptions({ limit: "characters" }), () => now().cues.limit],
      [() => setShape("9:16"), () => now().shape],
      [() => setBackground({ kind: "linear" }), () => now().background?.kind],
      [() => setEffect({ kind: "studio" }), () => now().effect],
      [() => rename("Kajian Subuh"), () => now().name],
      [() => leaveAsHeard(1, 3), () => now().leftAsHeard],
    ];
    const before = changes.map(([change, value]) => {
      const was = value();
      change();
      expect(value()).not.toEqual(was);
      return was;
    });
    const last = now();
    expect(steps()).toBe(changes.length);
    for (let i = changes.length - 1; i >= 0; i--) {
      undo();
      expect(changes[i][1]()).toEqual(before[i]);
    }
    expect(now()).toEqual({ ...project(), activeTrack: "original", leftAsHeard: undefined, background: undefined, effect: undefined, framed: undefined });
    for (const _ of changes) redo();
    expect(now()).toEqual({ ...last, activeTrack: "original" });
    expect(session.get().future).toEqual([]);
  });

  test("leaves alone what was chosen after the words were edited", () => {
    editText(0, 1, "Ilmu");
    setStyle({ size: 8 });
    undo();
    expect([text(), now().style.size]).toEqual(["Ilmu dan amal", STYLE_DEFAULTS.size]);
    undo();
    redo();
    redo();
    expect([text(), now().style.size]).toEqual(["Ilmu dan amal", 8]);
  });

  test("goes back as far as a button says, whatever was done since", () => {
    setStyle({ font: "Poppins" });
    rename("Kajian Subuh");
    const step = session.get().past.at(-1);
    editText(0, 1, "Ilmu");
    setShape("1:1");
    undoFrom(step);
    expect([now().name, now().style.font, text(), now().shape]).toEqual(["kajian", "Poppins", "ilmu dan amal", "16:9"]);
    // It was undone already.
    undoFrom(step);
    expect(now().style.font).toBe("Poppins");
  });

  test("goes back to the right step also when the first ones are forgotten, and never in another recording", () => {
    const fonts = ["Poppins", "Inter"];
    for (let i = 0; i < 300; i++) setStyle({ font: fonts[i % 2] });
    const most = steps();
    rename("Kajian Subuh");
    const step = session.get().past.at(-1);
    setShape("1:1");
    setShape("9:16");
    expect(steps()).toBe(most);
    undoFrom(step);
    expect([now().name, now().shape, now().style.font, steps()]).toEqual(["kajian", "16:9", "Inter", most - 3]);

    rename("Kajian Subuh");
    const older = session.get().past.at(-1);
    closeProject();
    session.set({ project: project() });
    rename("Kajian Maghrib");
    undoFrom(older);
    expect(now().name).toBe("Kajian Maghrib");
  });
});

describe("one step", () => {
  test("is a slider that is moved, until it rests", () => {
    for (const size of [5.5, 6, 7]) setStyle({ size });
    expect(steps()).toBe(1);
    setStyle({ outline: 3 });
    vi.advanceTimersByTime(900);
    setStyle({ outline: 4 });
    expect(steps()).toBe(2);
    vi.advanceTimersByTime(1100);
    setStyle({ outline: 5 });
    expect(steps()).toBe(3);
    undo();
    expect(now().style.outline).toBe(4);
    undo();
    expect([now().style.outline, now().style.size]).toEqual([STYLE_DEFAULTS.outline, 7]);
    undo();
    expect(now().style).toEqual(STYLE_DEFAULTS);
  });

  test("is every color that is tried out in one go, and a name while it is written", () => {
    for (const color of ["#ff0000", "#ff8800", "#ffff00"]) setStyle({ color });
    for (const name of ["K", "Ka", "Kaj"]) rename(name);
    for (const maxWords of [3, 5]) setCueOptions({ maxWords });
    expect(steps()).toBe(3);
  });

  test("is every choice from a list and every switch, however fast", () => {
    for (const font of ["Poppins", "Inter", "Lora"]) setStyle({ font });
    setStyle({ box: true });
    setStyle({ box: false });
    for (const shape of ["9:16", "1:1"] as const) setShape(shape);
    expect(steps()).toBe(7);
  });

  test("is a subtitle that is dragged, however long that takes", () => {
    setStyle(takenApart(now().style));
    for (const y of [45, 40, 30]) {
      setPlace("verse", { x: 50, y }, "drag 1", Infinity);
      vi.advanceTimersByTime(5000);
    }
    setPlace("verse", { x: 50, y: 10 }, "drag 2", Infinity);
    undo();
    expect(now().style.versePlace?.y).toBe(30);
    undo();
    expect(now().style.versePlace?.y).toBe(50);

    setStyle(referenceApart(now().style));
    for (const y of [12, 16, 20]) {
      setPlace("reference", { x: 50, y }, "drag ref", Infinity);
      vi.advanceTimersByTime(5000);
    }
    undo();
    expect(now().style.referencePlace?.y).toBe(8);
  });

  test("isn't made where nothing is different in the end", () => {
    setStyle({ size: STYLE_DEFAULTS.size });
    setStyle(PRESETS[0].look);
    setShape("16:9");
    rename("kajian");
    expect(steps()).toBe(0);
    for (const size of [6, 7, 6, STYLE_DEFAULTS.size]) setStyle({ size });
    expect(steps()).toBe(0);
  });

  test("doesn't go on with one that was undone", () => {
    setStyle({ size: 6 });
    undo();
    setStyle({ size: 7 });
    expect(steps()).toBe(1);
    undo();
    redo();
    setStyle({ size: 8 });
    undo();
    expect(now().style.size).toBe(7);
  });

  test("makes an end of those that were undone", () => {
    setStyle({ size: 6 });
    editText(0, 1, "Ilmu");
    undo();
    // Less than a second later: what would come back belongs to another size.
    setStyle({ size: 7 });
    expect(session.get().future).toEqual([]);
    undo();
    expect(now().style.size).toBe(6);
  });
});

describe("the next recording", () => {
  test("starts with what was chosen last, also if that was undone", () => {
    setStyle({ size: 8 });
    setCueOptions({ maxWords: 3 });
    setBackground({ color: "#123456" });
    setShape("9:16");
    expect(loadSettings()).toMatchObject({ style: { size: 8 }, cues: { maxWords: 3 }, background: { color: "#123456" }, shape: "9:16" });
    for (let i = 0; i < 4; i++) undo();
    expect(loadSettings()).toMatchObject({ style: { size: STYLE_DEFAULTS.size }, cues: CUE_DEFAULTS, shape: "16:9" });
    expect(loadSettings().background).toBeUndefined();
  });

  test("starts with its own look if it is a recitation", () => {
    session.set({ project: project({ murottal: { heard: [] } }) });
    setBackground({ color: "#123456" });
    setStyle({ size: 8 });
    setEffect({ kind: "mosque" });
    setEffect({ amount: 0.5 });
    const { murottal, style, background, effect } = loadSettings();
    expect([murottal.style.size, murottal.background?.color, style.size, background]).toEqual([8, "#123456", STYLE_DEFAULTS.size, undefined]);
    expect([murottal.effect, effect]).toEqual([{ kind: "mosque", amount: 0.5 }, undefined]);
  });

  test("has the font that verses have now, unless another one was chosen since", () => {
    const misbah = (arabicScale: number) => ({ arabicFont: "LPMQ Isep Misbah", arabicScale });
    const saved = { style: misbah(1.35), murottal: { style: misbah(1.75) } };
    const fonts = () => [loadSettings().style, loadSettings().murottal.style].map(({ arabicFont, arabicScale }) => [arabicFont, arabicScale]);
    localStorage.setItem("kajian-settings", JSON.stringify({ ...saved, format: 2 }));
    expect(fonts()).toEqual([["KFGQPC Uthman Taha Naskh", 1.6], ["KFGQPC Uthman Taha Naskh", 2.1]]);
    saveSettings(saved as unknown as Parameters<typeof saveSettings>[0]);
    expect(fonts()).toEqual([["LPMQ Isep Misbah", 1.35], ["LPMQ Isep Misbah", 1.75]]);
  });

  test("doesn't get what was chosen around a picture", () => {
    session.set({ project: project({ picture: { width: 640, height: 360 } }) });
    setBackground({ color: "#123456" });
    setShape("9:16");
    setStyle({ size: 8 });
    expect([loadSettings().background, loadSettings().shape, loadSettings().style.size]).toEqual([undefined, "16:9", 8]);
  });
});

describe("what was done to all the words", () => {
  const translation = { lang: "en" as const, words: [word("knowledge", 1, "en")], cache: {}, model: "m", updated: 1 };

  test("comes back with a translation that was deleted, which an earlier edit doesn't bring into the original", () => {
    session.set({ project: project({ translations: { en: translation }, activeTrack: "en" }) });
    editText(0, 1, "Knowledge");
    deleteTranslation("en");
    expect([text(), now().translations]).toEqual(["ilmu dan amal", undefined]);
    undo();
    expect(text()).toBe("Knowledge");
    undo();
    expect([text(), now().words.map((w) => w.text).join(" ")]).toEqual(["knowledge", "ilmu dan amal"]);
  });

  test("goes with a translation in one step, which waits until that is done", async () => {
    let answer = (_: Response) => {};
    vi.stubGlobal("fetch", () => new Promise<Response>((resolve) => (answer = resolve)));
    setStyle({ size: 8 });
    const translated = startTranslation({ targetLang: "en", apiKey: "k", model: "m" });
    await vi.advanceTimersByTimeAsync(10);
    expect(canGoTo({ before: { translations: undefined } })).toBe(false);
    // The look has nothing to do with it.
    expect(canGoTo(session.get().past.at(-1))).toBe(true);
    answer(Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify({ translations: [{ id: 0, text: "knowledge and deeds" }] }) }] } }] }));
    expect(await translated).not.toBeNull();
    expect([text(), now().activeTrack, steps()]).toEqual(["knowledge and deeds", "en", 2]);
    undo();
    expect([text(), now().translations, steps()]).toEqual(["ilmu dan amal", undefined, 1]);
    redo();
    expect([text(), now().activeTrack]).toEqual(["knowledge and deeds", "en"]);
  });

  test("brings back the surah that was chosen for other verses", () => {
    session.set({ project: project({ murottal: { surah: 1, heard: [] } }) });
    putVersesAgain([word("قُلْ", 1, "ar")], 112);
    expect([text(), now().murottal?.surah, steps()]).toEqual(["قُلْ", 112, 1]);
    undo();
    expect([text(), now().murottal?.surah]).toEqual(["ilmu dan amal", 1]);
    redo();
    expect([text(), now().murottal?.surah]).toEqual(["قُلْ", 112]);
  });
});

test("commentaryOf resolves both dual Quran translation orders", () => {
  expect(commentaryOf(project({ cues: { ...CUE_DEFAULTS, meaning: "id+en" } }))).toMatchObject({ lang: "id", secondLang: "en", translated: true });
  expect(commentaryOf(project({ cues: { ...CUE_DEFAULTS, meaning: "en+id" } }))).toMatchObject({ lang: "en", secondLang: "id", translated: true });
  const none = commentaryOf(project({ cues: { ...CUE_DEFAULTS, meaning: "none" } }));
  expect([none.translated, none.secondLang]).toEqual([false, undefined]);
});
