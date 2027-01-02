import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { toSrt, toText } from "../export/plain.ts";
import type { Facts } from "../pipeline/ayahs.ts";
import { buildCues, CUE_DEFAULTS, cueLines, type CueOptions, spokenAt, spokenIn } from "../pipeline/cues.ts";
import { lineText } from "../pipeline/text.ts";
import type { Word } from "../pipeline/types.ts";
import { readCorpus } from "./corpus.ts";
import { factsOf } from "./meaning.ts";
import { inWriting, joinsOf, placesIn, QURAN_TEXTS, type QuranText, readText, type Writing, writingOf, writtenOut } from "./writing.ts";

const fileOf = (text: string) => readFileSync(new URL(`./quran-${text}.txt`, import.meta.url));
const sum = (content: string | Buffer) => createHash("sha256").update(content).digest("hex");
const texts = Object.fromEntries(QURAN_TEXTS.map((text) => [text, readText(fileOf(text).toString("utf8"))])) as Record<QuranText, ReturnType<typeof readText>>;
const simple = factsOf(readCorpus(fileOf("simple").toString("utf8")));
/** The words that are written as one in the Uthmani text, without their vowel signs. */
const bare = (text: string) => text.replace(/\p{M}/gu, "");

/** What is known about these verses, as the worker finds it. */
const HAS_MARKS = new Set<QuranText>(["uthmani", "indopak"]);
function lookUp(writing: Writing, ...refs: string[]): Map<string, Facts> {
  return new Map(
    refs.map((ref) => {
      const verse = simple.get(ref) as Facts;
      const own = texts[writing.quranText].get(ref);
      if (!own) throw new Error(ref);
      const marked = writing.pauseMarks ? texts[HAS_MARKS.has(writing.quranText) ? writing.quranText : "uthmani"].get(ref) : undefined;
      const written = writtenOut(verse.words, own, marked);
      return [ref, { ...verse, written: { [writingOf(writing) as string]: written } }];
    }),
  );
}

/** Words of 0.4 s, one after the other. */
const recite = (ref: string, from = 0, to?: number): Word[] =>
  (simple.get(ref) as Facts).words.slice(from, to).map((text, i) => ({ text, start: i * 0.4, end: i * 0.4 + 0.35, lang: "ar", conf: 0, quran: ref, ...(i === 0 && { para: true }) }));
const UTHMANI: Writing = { quranText: "uthmani", pauseMarks: false };
/** The same words, written in another way. */
const shownIn = (writing: Writing, words: Word[]) => inWriting(words, lookUp(writing, ...new Set(words.flatMap((w) => w.quran ?? []))), writingOf(writing) as string);
const linesOf = (words: Word[], options: Partial<CueOptions> = {}) => buildCues(words, { ...CUE_DEFAULTS, references: false, ...options }).map((cue) => cueLines(words, cue).map(lineText).join("\n"));

describe("the texts of the Qur'an", () => {
  const TANZIL = QURAN_TEXTS.filter((text) => text !== "indopak");
  test("are Tanzil's, to the letter", () => {
    expect(TANZIL.map((text) => sum(fileOf(text)))).toEqual([
      "f3268cfe7a400add8a8024fe23368d66f58cc8baa51773fe94e323625c66344b",
      "8086e309ca0abd6411d36243341b6c7328b3ddd05403f284e3a20c3c10c1de5a",
      "c143bcc6bf3893b63f16b33c3d2ff1525e18082736c800be807039523e08a5a5",
      "6e3045ffc7aad1942327f654fc8fd145d5439a78d89cf2f284e16336159fe26f",
      "a8572d8f5475a918f4b73cf83d02f3391305fdd1fadee127e7c78efbfce1dd1f",
      "95a32fe8913005b956b0b3e6050922b49c17c5acc833d40c9b0abc6b517288d6",
    ]);
  });

  test("are Tanzil's also without the pause marks, and IndoPak carries its own", () => {
    const without = (text: string) => sum(fileOf(text).toString("utf8").replace(/ [\u06D6-\u06DC](?= |$)/gm, ""));
    expect(without("uthmani")).toBe("56b9cd34d10c350cb213b79cb564159f445832630cf4347f328dcc71539b0433");
    for (const text of ["uthmani", "indopak"] as const) {
      const verses = [...texts[text].values()];
      expect(verses.flatMap(({ words }) => words).some((word) => /^[\u06D6-\u06DC]+$/.test(word))).toBe(false);
      expect(verses.flatMap(({ marks }) => marks).filter(Boolean).length).toBeGreaterThan(4000);
    }
    for (const text of QURAN_TEXTS) if (!HAS_MARKS.has(text)) expect([...texts[text].values()].every(({ marks }) => marks.every((mark) => mark === ""))).toBe(true);
  });

  test("have every verse, and the words of the transcript in the same order", () => {
    for (const text of QURAN_TEXTS) {
      expect([...texts[text].keys()]).toEqual([...simple.keys()]);
      for (const [ref, { words }] of simple) {
        const own = texts[text].get(ref)?.words ?? [];
        const written = writtenOut(words, { words: own, marks: [] });
        if (written.length !== words.length || written.filter(Boolean).join(" ") !== own.join(" ")) expect([text, ref]).toBe("the same");
      }
    }
  });

  test("join words only where the Uthmani text does", () => {
    const joined = new Map<string, Set<string>>();
    const verses = new Set<string>();
    for (const [ref, { words }] of simple) {
      const own = texts.uthmani.get(ref)?.words ?? [];
      let at = 0;
      joinsOf(words, own).forEach((count, k) => {
        const [first, ...rest] = words.slice(at, (at += count)).map(bare);
        if (rest.length === 0) return;
        verses.add(ref);
        joined.set(first, (joined.get(first) ?? new Set()).add(`${rest.join(" ")} ${bare(own[k])}`));
      });
    }
    expect(verses.size).toBe(363);
    // A vocative, "here you are", "son of my mother", and "and if".
    expect([...joined.keys()].sort()).toEqual(["ها", "وأن", "ويا", "يا"].sort());
    expect([...(joined.get("وأن") ?? [])]).toEqual(["لو وألو"]);
    expect([...(joined.get("يا") ?? [])].filter((words) => words.split(" ").length > 2)).toEqual(["ابن أم يبنؤم"]);
    for (const words of joined.get("يا") ?? []) expect(words.split(" ").at(-1)?.startsWith("ي")).toBe(true);
  });

  test("have the pause marks after the same words, whichever it is", () => {
    const written = (quranText: QuranText, ref: string) => lookUp({ quranText, pauseMarks: true }, ref).get(ref)?.written?.[`${quranText}+`]?.filter(Boolean).join(" ");
    expect(written("uthmani", "2:2")).toBe("ذَٰلِكَ ٱلْكِتَٰبُ لَا رَيْبَ\u00A0ۛ فِيهِ\u00A0ۛ هُدًى لِّلْمُتَّقِينَ");
    expect(written("simple", "2:2")).toBe("ذَٰلِكَ الْكِتَابُ لَا رَيْبَ\u00A0ۛ فِيهِ\u00A0ۛ هُدًى لِّلْمُتَّقِينَ");
    expect(written("simple-clean", "2:2")).toBe("ذلك الكتاب لا ريب\u00A0ۛ فيه\u00A0ۛ هدى للمتقين");
    expect(written("indopak", "2:2")).toBe("ذٰلِكَ الْكِتٰبُ لَا رَيْبَ\u00A0ۛ فِيْهِ\u00A0ۛ هُدًى لِّلْمُتَّقِيْنَ");
    expect(written("indopak", "67:1")).toBe("تَبٰرَكَ الَّذِيْ بِيَدِهِ الْمُلْكُ\u00A0ۖ وَهُوَ عَلٰى كُلِّ شَيْءٍ قَدِيْرٌ");
    expect(lookUp({ quranText: "indopak", pauseMarks: false }, "67:22").get("67:22")?.written?.indopak?.filter(Boolean).join(" ")).toBe(
      "اَفَمَنْ يَّمْشِيْ مُكِبًّا عَلٰى وَجْهِهٖٓ اَهْدٰىٓ اَمَّنْ يَّمْشِيْ سَوِيًّا عَلٰى صِرَاطٍ مُّسْتَقِيْمٍ",
    );
    // Two after one word.
    expect(written("uthmani", "36:52")).toContain("مَّرْقَدِنَا\u00A0ۜ\u00A0ۗ هَٰذَا");
    for (const [ref, { words }] of simple) {
      const verse = texts.uthmani.get(ref);
      if (!verse) throw new Error(ref);
      const marks = writtenOut(words, { words, marks: [] }, verse).flatMap((word) => {
        const at = word.indexOf("\u00A0");
        return at < 0 ? [] : [word.slice(at + 1)];
      });
      if (marks.join() !== verse.marks.filter(Boolean).join()) expect([ref, marks]).toBe("all of them");
    }
  });
});

describe("where in a verse something is said", () => {
  const verse = "a b c d b e".split(" ");
  test.each([
    ["all of it", "a b c d b e", [0, 1, 2, 3, 4, 5]],
    ["its end", "d b e", [3, 4, 5]],
    ["a word that is in there twice", "d b", [3, 4]],
    ["with a word that was changed", "a x c d", [0, -1, 2, 3]],
    ["with a word that is too many", "a b x c d", [0, 1, -1, 2, 3]],
    ["with one that was left out", "a b d", [0, 1, 3]],
    ["going back", "a b c b c d b e", [0, 1, 2, 1, 2, 3, 4, 5]],
    ["nothing of it", "x y", [-1, -1]],
  ])("%s", (_, said, places) => expect(placesIn(verse, said.split(" "))).toEqual(places));
});

describe("verses that are written in another way", () => {
  test("show what the chosen text has, and keep what the transcript has", () => {
    const words = recite("2:183");
    const shown = shownIn(UTHMANI, words);
    expect(toText(shown)).toBe(`${texts.uthmani.get("2:183")?.words.join(" ")}\n`);
    expect(shown.map((w) => w.text)).toEqual(words.map((w) => w.text));
    expect(shown.slice(0, 3).map((w) => w.written)).toEqual(["يَٰٓأَيُّهَا", "", "ٱلَّذِينَ"]);
    expect(linesOf(shownIn({ quranText: "simple-clean", pauseMarks: false }, recite("112:1")))).toEqual(["قل هو الله أحد\u00A0﴿١﴾\u200F"]);
  });

  test("stay the same objects, so that only what changes is drawn again", () => {
    const words = recite("2:183");
    const [first, second] = [shownIn(UTHMANI, words), shownIn(UTHMANI, [...words, { text: "amin", start: 20, end: 21, lang: "id", conf: 0 }])];
    expect(first.every((w, i) => w === second[i])).toBe(true);
  });

  test("don't lose a word that two are written as", () => {
    // The number of a verse stands after it, and it's marked while either of them is said.
    const words = shownIn(UTHMANI, recite("20:95"));
    const [cue] = buildCues(words, { ...CUE_DEFAULTS, references: false });
    expect(cueLines(words, cue).map(lineText)).toEqual(["قَالَ فَمَا خَطْبُكَ يَٰسَٰمِرِىُّ\u00A0﴿٩٥﴾\u200F"]);
    expect(spokenIn(words, cue).map(({ index }) => index)).toEqual([0, 1, 2, 3]);
    expect([spokenAt(words, cue, words[3].start), spokenAt(words, cue, words[4].start)]).toEqual([3, 3]);
  });

  test("don't start a subtitle or a second line within a word, and count joined words as one", () => {
    for (const ref of ["20:94", "72:16", "5:95"]) {
      const words = shownIn(UTHMANI, recite(ref));
      const cues = buildCues(words, { ...CUE_DEFAULTS, ayahs: false, maxWords: 1, references: false, numbers: false });
      expect(cues.map((cue) => cueLines(words, cue).map(lineText).join()).filter((line) => line === "")).toEqual([]);
      expect(cues).toHaveLength(texts.uthmani.get(ref)?.words.length as number);
    }
    // "قَالَ يَا ابْنَ أُمَّ" is two Uthmani words ("قَالَ" and "يَبْنَؤُمَّ"), so it fits in maxWords: 2 and never splits mid-word on two lines.
    const joined = shownIn(UTHMANI, recite("20:94", 0, 4));
    expect(buildCues(joined, { ...CUE_DEFAULTS, ayahs: false, maxWords: 2, references: false, numbers: false })).toHaveLength(1);
    const twoLines = buildCues(shownIn(UTHMANI, recite("20:94", 0, 10)), { ...CUE_DEFAULTS, ayahs: false, maxWords: 8, lines: 2, references: false, numbers: false });
    for (const cue of twoLines) expect(cue.line2 === undefined || shownIn(UTHMANI, recite("20:94", 0, 10))[cue.line2].written !== "").toBe(true);
  });

  test("are as they were typed where somebody changed them, or stopped within a word", () => {
    const words = recite("2:183").map((w, i) => (i === 3 ? { ...w, text: "ءامنو" } : w));
    expect(shownIn(UTHMANI, words).slice(0, 5).map((w) => w.written ?? w.text)).toEqual(["يَٰٓأَيُّهَا", "", "ٱلَّذِينَ", "ءامنو", "كُتِبَ"]);
    const only = (from: number, to: number) => lineText(shownIn(UTHMANI, recite("2:183", from, to)));
    expect([only(0, 1), only(1, 3), only(0, 2)]).toEqual(["يَا", "أَيُّهَا ٱلَّذِينَ", "يَٰٓأَيُّهَا"]);
    // So is a word that is to be divided: another subtitle starts in it.
    const divided = recite("2:183", 0, 3).map((w, i): Word => (i === 1 ? { ...w, cue: "new" } : w));
    expect(linesOf(shownIn(UTHMANI, divided), { numbers: false })).toEqual(["يَا", "أَيُّهَا ٱلَّذِينَ"]);
  });

  test("have pause marks in files, which never start a line", () => {
    const words = shownIn({ quranText: "uthmani", pauseMarks: true }, recite("2:2"));
    expect(toSrt(words, buildCues(words, { ...CUE_DEFAULTS, references: false })).split("\r\n")[2]).toBe("ذَٰلِكَ ٱلْكِتَٰبُ لَا رَيْبَ\u00A0ۛ فِيهِ\u00A0ۛ هُدًى لِّلْمُتَّقِينَ\u00A0﴿٢﴾\u200F");
  });

  test("leave everything else alone", () => {
    const talk: Word[] = [{ text: "قال", start: 0, end: 1, lang: "ar", conf: 0 }, { text: "(QS\u00A0Taha:\u00A095)", start: 9, end: 10, lang: "id", conf: 0, quran: "20:95" }];
    expect(shownIn(UTHMANI, talk)).toBe(talk);
    expect(writingOf({ quranText: "simple", pauseMarks: false })).toBeNull();
  });
});
