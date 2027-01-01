import { beforeEach, describe, expect, test, vi } from "vitest";
import { CUE_DEFAULTS } from "../pipeline/cues.ts";
import { PLAIN } from "../scene/background.ts";
import { LETTERING } from "../scene/lettering.ts";
import type { Layer } from "../scene/scene.ts";
import { STYLE_DEFAULTS } from "../style/style.ts";
import { files } from "./files.ts";
import { addLayer, copyLayer, moveLayer, removeLayer, replaceFile, setLayer, showBetween } from "./layers.ts";
import type { Project } from "./library.ts";
import { isBackdropHidden, isComposed, layersOf, RECORDING, ratioOf, sceneOf, shownIn } from "./scene.ts";
import { closeProject, redo, removePart, restorePart, session, setBackground, setShape, splitHere, undo } from "./session.ts";

const project = (more: Partial<Project> = {}): Project => ({
  id: "p1",
  name: "kajian",
  size: 4,
  duration: 100,
  shape: "16:9",
  created: 1,
  langs: ["id"],
  heard: 100,
  words: [{ text: "ilmu", start: 1, end: 2, lang: "id", conf: 0 }],
  peaks: new Uint8Array(0),
  cues: CUE_DEFAULTS,
  style: STYLE_DEFAULTS,
  ...more,
});
const picture = { width: 640, height: 360 };
const photo: Omit<Layer, "id" | "file"> = { kind: "image", name: "photo", width: 400, height: 300, x: 50, y: 50, scale: 0.4, opacity: 1, radius: 0 };

const now = () => session.get().project as Project;
const names = () => layersOf(now()).map(({ id, name }) => (id === RECORDING ? id : name));
const byId = (id?: string) => layersOf(now()).find((layer) => layer.id === id) as Layer;
/** There is no cache here, so files last as long as the page. That is said, and the layer is there all the same. */
const add = async (name: string, more: Partial<Layer> = {}) => {
  const added = addLayer({ ...photo, ...more, name }, new Blob([name]));
  await expect(added?.kept).rejects.toThrow();
  return byId(added?.id);
};

beforeEach(() => {
  closeProject();
  session.set({ project: project({ picture }) });
});

describe("layers", () => {
  test("are in front of the recording, which is always there", async () => {
    expect(names()).toEqual([RECORDING]);
    const a = await add("a");
    await add("b");
    expect(names()).toEqual([RECORDING, "a", "b"]);
    moveLayer(a.id, 2);
    expect(names()).toEqual([RECORDING, "b", "a"]);
    moveLayer(RECORDING, 1);
    expect(names()).toEqual(["b", RECORDING, "a"]);
    removeLayer(RECORDING);
    removeLayer(a.id);
    expect(names()).toEqual(["b", RECORDING]);
    session.set({ project: project({ layers: now().layers?.filter(({ id }) => id !== RECORDING) }) });
    expect(names()).toEqual(["b"]);
  });

  test("go behind a shade that is in front of all, which is there for the subtitles", async () => {
    const shade: Omit<Layer, "id" | "file"> = { ...photo, kind: "shade", name: "shade", shade: { from: "bottom", color: "#000000", reach: 0.6 } };
    await add("a");
    const bottom = addLayer(shade);
    await expect(bottom?.kept).resolves.toBeUndefined();
    expect(byId(bottom?.id).file).toBeUndefined();
    addLayer({ ...shade, name: "another" });
    await add("b");
    expect(names()).toEqual([RECORDING, "a", "b", "shade", "another"]);
    // Somebody put it there.
    moveLayer(bottom?.id as string, 1);
    await add("c");
    expect(names()).toEqual([RECORDING, "shade", "a", "b", "c", "another"]);
  });

  test("go behind texts, which are there to be read, and so does a shade", async () => {
    const text: Omit<Layer, "id" | "file"> = { ...photo, kind: "text", name: "title", text: { ...LETTERING, content: "Adab" } };
    addLayer(text);
    await add("a");
    addLayer({ ...photo, kind: "shade", name: "shade", shade: { from: "bottom", color: "#000000", reach: 0.6 } });
    addLayer({ ...text, name: "another" });
    await add("b");
    expect(names()).toEqual([RECORDING, "a", "b", "shade", "title", "another"]);
  });

  test("are copied right in front of themselves, and the copy has the same file", async () => {
    const a = await add("a");
    await add("b");
    const copy = byId(copyLayer(a.id, { x: 20 }));
    expect(names()).toEqual([RECORDING, "a", "a", "b"]);
    expect(layersOf(now())[2]).toBe(copy);
    expect(copy).toEqual({ ...a, x: 20, id: copy.id });
    setLayer(copy.id, { y: 10 });
    expect(byId(a.id).y).toBe(50);
    expect(copyLayer(RECORDING, {})).toBeUndefined();
    undo();
    undo();
    expect(names()).toEqual([RECORDING, "a", "b"]);
  });

  test("come back with every step that is undone", async () => {
    const a = await add("a");
    setLayer(a.id, { x: 20 });
    removeLayer(a.id);
    undo();
    expect(layersOf(now())[1]).toMatchObject({ name: "a", x: 20 });
    undo();
    undo();
    expect(names()).toEqual([RECORDING]);
    redo();
    expect(layersOf(now())[1]).toMatchObject({ name: "a", x: 50 });
    // Its file is still there.
    expect(files.get().loaded[a.file as string]?.blob.size).toBe(1);
  });

  test("are moved by one step, however many changes that makes", async () => {
    const a = await add("a");
    for (const x of [51, 52, 53]) setLayer(a.id, { x }, "drag 1", Infinity);
    for (const x of [60, 70]) setLayer(a.id, { x }, "drag 2", Infinity);
    undo();
    expect(layersOf(now())[1].x).toBe(53);
    undo();
    expect(layersOf(now())[1].x).toBe(50);
    // What was undone isn't gone on with.
    setLayer(a.id, { x: 10 }, "drag 2", Infinity);
    undo();
    expect(layersOf(now())[1].x).toBe(50);
  });

  test("go on with a change only for a while", async () => {
    vi.useFakeTimers();
    const a = await add("a");
    setLayer(a.id, { opacity: 0.9 }, "opacity");
    vi.advanceTimersByTime(500);
    setLayer(a.id, { opacity: 0.8 }, "opacity");
    vi.advanceTimersByTime(1500);
    setLayer(a.id, { opacity: 0.7 }, "opacity");
    undo();
    expect(layersOf(now())[1].opacity).toBe(0.8);
    undo();
    expect(layersOf(now())[1].opacity).toBe(1);
    vi.useRealTimers();
  });

  test("get another file in the same place", async () => {
    const a = await add("a", { x: 20 });
    await expect(replaceFile(a.id, { name: "b", width: 10, height: 10, duration: undefined, volume: undefined }, new Blob(["bb"]))).rejects.toThrow();
    const [, b] = layersOf(now());
    expect(b).toMatchObject({ id: a.id, name: "b", x: 20, width: 10 });
    expect(files.get().loaded[b.file as string]?.blob.size).toBe(2);
  });
});

describe("when a layer is seen", () => {
  test("is said in times of what comes out, and stays with what is said there", async () => {
    splitHere(50);
    splitHere(20);
    removePart(1);
    const a = await add("a");
    showBetween(a.id, { start: 25, end: 40 });
    expect(layersOf(now())[1]).toMatchObject({ start: 55, end: 70 });
    expect(shownIn(now(), layersOf(now())[1])).toEqual({ start: 25, end: 40 });
    restorePart();
    expect(shownIn(now(), layersOf(now())[1])).toEqual({ start: 55, end: 70 });
    showBetween(a.id, null);
    expect(shownIn(now(), layersOf(now())[1])).toEqual({ start: 0, end: Infinity });
  });
});

describe("the frame", () => {
  test("has the shape of the recording's picture until another is chosen", () => {
    expect(ratioOf(now())).toBeCloseTo(16 / 9);
    setShape("9:16");
    expect(ratioOf(now())).toBe(9 / 16);
    setShape(null);
    expect(ratioOf(now())).toBeCloseTo(16 / 9);
    undo();
    expect(ratioOf(now())).toBe(9 / 16);
  });

  test("shows nothing of the background behind a recording that fills it", async () => {
    expect([isBackdropHidden(now()), isComposed(now())]).toEqual([true, false]);
    // So a background alone changes nothing there, and the video is saved as before.
    setBackground({ color: "#123456" });
    expect([isBackdropHidden(now()), isComposed(now())]).toEqual([true, false]);
    setLayer(RECORDING, { scale: 0.8 });
    expect([isBackdropHidden(now()), isComposed(now())]).toEqual([false, true]);
    undo();
    setShape("1:1");
    expect([isBackdropHidden(now()), isComposed(now())]).toEqual([false, true]);
    setLayer(RECORDING, { fill: true });
    expect([isBackdropHidden(now()), isComposed(now())]).toEqual([true, true]);
  });

  test("has something to show for sound alone once there is a background or a layer", async () => {
    session.set({ project: project() });
    expect([names(), isComposed(now())]).toEqual([[], false]);
    setBackground({ kind: "linear" });
    expect(isComposed(now())).toBe(true);
    setBackground({ kind: "solid", color: PLAIN.color });
    expect(isComposed(now())).toBe(false);
    const a = await add("a");
    expect(isComposed(now())).toBe(true);
    setLayer(a.id, { hidden: true });
    expect(isComposed(now())).toBe(false);
  });

  test("is saved with what is seen, and without what has lost its file", async () => {
    const a = await add("a");
    const b = await add("b");
    setLayer(a.id, { hidden: true });
    expect(sceneOf(now())?.layers.map(({ id }) => id)).toEqual([RECORDING, b.id]);
    files.set({ loaded: { [b.file as string]: null } });
    expect(sceneOf(now())?.layers.map(({ id }) => id)).toEqual([RECORDING]);
    setLayer(b.id, { hidden: true });
    expect(sceneOf(now())).toBeUndefined();
    // A shade has no file to lose.
    addLayer({ ...photo, kind: "shade", shade: { from: "bottom", color: "#000000", reach: 0.6 } });
    expect(sceneOf(now())?.layers.map(({ kind }) => kind)).toEqual(["recording", "shade"]);
    // Neither has a text, but one that says nothing isn't seen.
    const text = addLayer({ ...photo, kind: "text", name: "", text: { ...LETTERING, content: " \n" } });
    expect(sceneOf(now())?.layers.map(({ kind }) => kind)).toEqual(["recording", "shade"]);
    setLayer(text?.id as string, { text: { ...LETTERING, content: "Adab" } });
    expect(sceneOf(now())?.layers.map(({ kind }) => kind)).toEqual(["recording", "shade", "text"]);
  });

  test("is put together picture by picture if subtitles come and go slowly", () => {
    expect(sceneOf(now())).toBeUndefined();
    session.set({ project: project({ picture, style: { ...STYLE_DEFAULTS, fadeOut: 0.3 } }) });
    expect(isComposed(now())).toBe(false);
    expect(sceneOf(now())?.layers.map(({ id }) => id)).toEqual([RECORDING]);
  });
});
