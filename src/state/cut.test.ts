import { beforeEach, describe, expect, test, vi } from "vitest";
import { type TranscribeOptions, transcribe } from "../asr/transcribe.ts";
import { Recording } from "../media/read.ts";
import { CUE_DEFAULTS } from "../pipeline/cues.ts";
import type { Word } from "../pipeline/types.ts";
import { STYLE_DEFAULTS } from "../style/style.ts";
import { subtitlesOf } from "./cues.ts";
import { heardOf, lengthOf, peaksOf, withDuration } from "./cut.ts";
import type { Project } from "./library.ts";
import { attachFile, canCut, closeProject, continueTranscription, editText, redo, regenerate, removePart, restorePart, session, soundBetween, splitHere, stopTranscription, trimPart, undo } from "./session.ts";

vi.mock("../asr/transcribe.ts", () => ({ transcribe: vi.fn(), listenAgain: vi.fn() }));
vi.mock("../media/read.ts", async (original) => ({ ...(await original<object>()), readMedia: vi.fn(), indexMedia: async () => ({ mode: "keep" }) }));

const word = (text: string, start: number, more: Partial<Word> = {}): Word => ({ text, start, end: start + 0.5, lang: "id", conf: 0, ...more });
const texts = () => session.get().project?.words.map((w) => w.text).join(" ");
const starts = () => session.get().project?.words.map((w) => +w.start.toFixed(3));

/** Ten words, one every ten seconds from 5 s on. */
const project = (more: Partial<Project> = {}): Project => ({
  id: "p1",
  name: "kajian",
  size: 4,
  duration: 100,
  shape: "16:9",
  created: 1,
  langs: ["id", "ar", "en"],
  heard: 100,
  words: Array.from({ length: 10 }, (_, i) => word(`w${i}`, 5 + 10 * i)),
  peaks: Uint8Array.from({ length: 2000 }, (_, i) => i / 20),
  cues: CUE_DEFAULTS,
  style: STYLE_DEFAULTS,
  ...more,
});

/** Cuts away what is between two times. */
const cutOut = (from: number, to: number) => {
  splitHere(to);
  removePart(splitHere(from) ? 1 : 0);
};

beforeEach(() => {
  closeProject();
  vi.mocked(transcribe).mockReset();
  session.set({ project: project() });
});

describe("cutting", () => {
  test("splits a recording without changing anything else", () => {
    const { words } = session.get().project as Project;
    expect(splitHere(30)).toBe(true);
    expect(splitHere(30)).toBe(false);
    expect(session.get().project?.clips).toEqual([{ start: 0, end: 30 }, { start: 30, end: 100 }]);
    expect(session.get().project?.words).toBe(words);
  });

  test("moves where a part starts or ends, and its words with it", () => {
    trimPart(0, 1, -7);
    expect(session.get().project?.clips).toEqual([{ start: 0, end: 93 }]);
    expect(texts()).toBe("w0 w1 w2 w3 w4 w5 w6 w7 w8");
    trimPart(0, -1, 12);
    expect([texts(), starts()?.[0]]).toEqual(["w1 w2 w3 w4 w5 w6 w7 w8", 3]);
    trimPart(0, 1, 50);
    trimPart(0, -1, -50);
    // All of it again, as if it had never been cut.
    expect([texts(), session.get().project?.clips]).toEqual(["w0 w1 w2 w3 w4 w5 w6 w7 w8 w9", undefined]);
    const steps = session.get().past.length;
    trimPart(0, -1, -5);
    trimPart(3, 1, 5);
    expect(session.get().past.length).toBe(steps);
    undo();
    expect(session.get().project?.clips).toEqual([{ start: 12, end: 100 }]);
  });

  test("takes the words of a part away, and moves those after it", () => {
    cutOut(20, 50);
    const now = session.get().project as Project;
    expect(lengthOf(now)).toBe(70);
    expect(texts()).toBe("w0 w1 w5 w6 w7 w8 w9");
    expect(starts()).toEqual([5, 15, 25, 35, 45, 55, 65]);
    expect(peaksOf(now)).toHaveLength(1400);
    expect(peaksOf(now)[400]).toBe(50);
    expect(subtitlesOf(now).cues.every((cue) => cue.end < 70)).toBe(true);
  });

  test("never takes the last part", () => {
    removePart(0);
    expect(session.get().project?.clips).toBeUndefined();
  });

  test("brings a part back with its words", () => {
    cutOut(20, 50);
    cutOut(0, 10);
    expect(texts()).toBe("w1 w5 w6 w7 w8 w9");
    restorePart({ start: 20, end: 50 });
    expect(texts()).toBe("w1 w2 w3 w4 w5 w6 w7 w8 w9");
    expect(starts()?.slice(0, 4)).toEqual([5, 15, 25, 35]);
    restorePart();
    expect(session.get().project).toMatchObject({ clips: undefined, cutAway: undefined });
    expect(starts()).toEqual(project().words.map((w) => w.start));
  });

  test("is undone and done again, also between other changes", () => {
    editText(9, 10, "akhir");
    cutOut(20, 50);
    editText(0, 1, "awal");
    expect(texts()).toBe("awal w1 w5 w6 w7 w8 akhir");
    for (let i = 0; i < 4; i++) undo();
    expect(texts()).toBe("w0 w1 w2 w3 w4 w5 w6 w7 w8 akhir");
    expect(session.get().project?.clips).toBeUndefined();
    undo();
    expect(texts()).toBe(project().words.map((w) => w.text).join(" "));
    for (let i = 0; i < 5; i++) redo();
    expect(texts()).toBe("awal w1 w5 w6 w7 w8 akhir");
    expect(starts()).toEqual([5, 15, 25, 35, 45, 55, 65]);
  });

  test("moves translations and what was left as it was heard", () => {
    const translations = { en: { lang: "en" as const, words: [word("one", 15), word("five", 55)], cache: {}, model: "m", updated: 1 } };
    session.set({ project: project({ translations, leftAsHeard: [[30, 32], [55, 56]] }) });
    cutOut(20, 50);
    const now = session.get().project;
    expect(now?.translations?.en?.words.map((w) => w.start)).toEqual([15, 25]);
    expect(now?.leftAsHeard).toEqual([[25, 26]]);
  });

  test("waits while words are on their way", () => {
    session.set({ progress: { phase: "start" } });
    expect(canCut()).toBe(false);
    splitHere(30);
    expect(session.get().project?.clips).toBeUndefined();
  });

  test("follows the end of the file once that is known", () => {
    const clips = [{ start: 0, end: 20 }, { start: 50, end: 100 }];
    expect(withDuration({ clips, duration: 100 }, 100.4).clips?.[1].end).toBe(100.4);
    expect(withDuration({ clips: [{ start: 0, end: 20 }], duration: 100 }, 100.4).clips).toEqual([{ start: 0, end: 20 }]);
  });
});

/** What is heard the next time: these words of the file, out of the parts that are asked for. */
function hears(words: Word[], seconds = 100) {
  vi.mocked(transcribe).mockImplementationOnce(async (_, { parts, onWords, signal }: TranscribeOptions) => {
    await Promise.resolve();
    signal.throwIfAborted();
    onWords(words.filter((w) => !parts || parts.some(({ start, end }) => w.start >= start && w.end <= end)));
    const sound = new Recording(seconds);
    sound.push(new Int16Array(seconds * 16_000));
    return sound;
  });
}
const again = Array.from({ length: 10 }, (_, i) => word(`n${i}`, 5 + 10 * i, { para: i === 0 }));
const open = (more?: Partial<Project>) => {
  session.set({ project: project(more) });
  attachFile(new File(["1234"], "kajian.mp3"));
};

describe("regenerating", () => {
  test("hears what was not cut away, and can be undone", async () => {
    open();
    cutOut(20, 50);
    hears(again);
    expect(await regenerate({ langs: ["id"], fast: false })).toBe("done");
    expect(vi.mocked(transcribe).mock.calls[0][1].parts).toEqual([{ start: 0, end: 20.5 }, { start: 49.5, end: 100.5 }]);
    expect(texts()).toBe("n0 n1 n5 n6 n7 n8 n9");
    expect(starts()).toEqual([5, 15, 25, 35, 45, 55, 65]);
    expect(session.get()).toMatchObject({ progress: null, project: { langs: ["id"] } });
    undo();
    expect(texts()).toBe("w0 w1 w5 w6 w7 w8 w9");
    expect(session.get().project?.langs).toHaveLength(3);
  });

  test("changes nothing outside of a single part", async () => {
    open();
    cutOut(20, 50);
    splitHere(40);
    hears(again);
    expect(await regenerate({ langs: ["id"], fast: false, part: 1 })).toBe("done");
    expect(texts()).toBe("w0 w1 n5 n6 w7 w8 w9");
    expect(vi.mocked(transcribe).mock.calls[0][1]).toMatchObject({ only: true, parts: [{ start: 49.5, end: 70.5 }] });
    undo();
    expect(texts()).toBe("w0 w1 w5 w6 w7 w8 w9");
  });

  test("forgets what was said again in a part that is heard anew", async () => {
    const words = project().words.map((w, i) => (i === 1 ? { ...w, quran: "1:2", at: 0, repeats: [{ start: 26, end: 26.5 }, { start: 56, end: 56.5 }] } : w));
    open({ words });
    splitHere(50);
    splitHere(60);
    hears(again);
    expect(await regenerate({ langs: ["id"], fast: false, part: 1 })).toBe("done");
    expect(texts()).toBe("w0 w1 w2 w3 w4 n5 w6 w7 w8 w9");
    expect(session.get().project?.words[1].repeats).toEqual([{ start: 26, end: 26.5 }]);
  });

  test("keeps the old words when it's stopped, fails, or hears nobody", async () => {
    open();
    const { words } = session.get().project as Project;
    hears(again);
    const stopped = regenerate({ langs: ["id"], fast: false });
    stopTranscription();
    expect(await stopped).toBe("stopped");
    hears([]);
    expect(await regenerate({ langs: ["id"], fast: false })).toBe("nothing");
    vi.mocked(transcribe).mockRejectedValueOnce(new Error("offline"));
    await expect(regenerate({ langs: ["id"], fast: false })).rejects.toThrow("offline");
    expect(session.get()).toMatchObject({ progress: null, past: [] });
    expect(session.get().project?.words).toBe(words);
  });

  test("lets the verses of a recitation take their place again", async () => {
    open({ langs: ["ar"], murottal: { heard: [word("a", 5)] } });
    hears(again);
    await regenerate({ langs: ["ar"], fast: false, surah: 112 });
    expect(session.get().project?.murottal).toMatchObject({ surah: 112, since: { words: 0, heard: 0 } });
    expect(session.get().project?.murottal?.heard).toHaveLength(10);
  });
});

describe("going on with a transcription", () => {
  test("leaves out what was cut away, and keeps the words that come in when something is undone", async () => {
    open({ heard: 30, words: project().words.slice(0, 3) });
    cutOut(40, 60);
    editText(0, 1, "awal");
    hears(again.slice(3));
    await continueTranscription();
    expect(vi.mocked(transcribe).mock.calls[0][1]).toMatchObject({ after: { heard: 30 }, parts: [{ start: 0, end: 40.5 }, { start: 59.5, end: 100.5 }] });
    expect(texts()).toBe("awal w1 w2 n3 n6 n7 n8 n9");
    expect(starts()).toEqual([5, 15, 25, 35, 45, 55, 65, 75]);
    undo();
    expect(texts()).toBe("w0 w1 w2 n3 n6 n7 n8 n9");
    expect(heardOf(session.get().project as Project)).toBe(80);
  });
});

test("the sound between two times leaves out what was cut away", async () => {
  open();
  cutOut(20, 50);
  hears(again);
  await regenerate({ langs: ["id"], fast: false });
  expect((await soundBetween(15, 25))?.length).toBe(160_000);
});
