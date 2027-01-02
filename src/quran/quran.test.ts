import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { STYLE_DEFAULTS } from "../style/style.ts";
import { type Placed, toAss } from "../export/ass.ts";
import { toSrt } from "../export/plain.ts";
import { ayahsIn, type Commentary, divideMeaning } from "../pipeline/ayahs.ts";
import { buildCues, CUE_DEFAULTS, cueLines, readingSpeed } from "../pipeline/cues.ts";
import { retime } from "../pipeline/retime.ts";
import { search } from "../pipeline/search.ts";
import { findRecitation, PEAKS_PER_SECOND } from "../pipeline/recitation.ts";
import { isArabic, isReference, readsRightToLeft } from "../pipeline/text.ts";
import type { Word } from "../pipeline/types.ts";
import { readCorpus } from "./corpus.ts";
import { findVerses, findVersesIn, type Verse } from "./find.ts";
import { EDITIONS, factsOf, readTranslation } from "./meaning.ts";
import { citationLang, quote } from "./quote.ts";
import { citation, nameOf, SURAH_NAMES, surahName } from "./surahs.ts";

const source = readFileSync(new URL("./quran-simple.txt", import.meta.url));
const corpus = readCorpus(source.toString("utf8"));

/** Words of 0.35 s, one every 0.4 s; "|" is a pause of five seconds. */
function say(text: string): Word[] {
  let at = 0;
  return text.split(" ").flatMap((t): Word[] => {
    if (t === "|") {
      at += 5;
      return [];
    }
    at += 0.4;
    return [{ text: t, start: at - 0.4, end: at - 0.05, lang: isArabic(t) ? "ar" : "id", conf: -0.05 }];
  });
}
const texts = (words: { text: string }[]) => words.map((w) => w.text).join(" ");
const names = (verses: Verse[]) => verses.map((v) => nameOf(v.places[0]));
/** The text without vowel signs, as it is heard. */
const bare = (text: string) => text.replace(/\p{M}/gu, "");
const verse = (surah: number, ayah: number) => corpus.words.filter((_, i) => corpus.surah[i] === surah && corpus.ayah[i] === ayah).join(" ");

describe("the text of the Qur'an", () => {
  test("is Tanzil's, to the letter", () => {
    expect(createHash("sha256").update(source).digest("hex")).toBe("f3268cfe7a400add8a8024fe23368d66f58cc8baa51773fe94e323625c66344b");
  });

  test("is read completely", () => {
    const verses = new Set(corpus.words.map((_, i) => `${corpus.surah[i]}:${corpus.ayah[i]}`));
    expect(verses.size).toBe(6236);
    expect(SURAH_NAMES).toHaveLength(114);
    // The basmalah is a verse of the first surah only.
    expect(verse(1, 1)).toBe(source.toString("utf8").split("\n")[0].split("|")[2]);
    expect(bare(verse(112, 1))).toBe("قل هو الله أحد");
  });
});

describe("finding quotations", () => {
  test("in the middle of a talk, with the words that were heard wrong", () => {
    const words = say("Allah berfirman: يا أيها الذين آمنوا كتب عليكم الصيام كما كتب على الذين من قبلكم لعلكم تتقون. Jadi puasa itu wajib.");
    const [found, ...more] = findVerses(corpus, words);
    expect(more).toEqual([]);
    expect(nameOf(found.places[0])).toBe("Al-Baqarah: 183");
    expect(texts(words.slice(found.from, found.to))).toMatch(/^يا أيها .* تتقون\.$/);
    expect(texts(found.places[0].words)).toBe(verse(2, 183));

    const misheard = findVerses(corpus, say("kata Allah, وقليل من عبادي يا الشكور. Sedikit sekali"));
    expect(names(misheard)).toEqual(["Saba’: 13"]);
    expect(bare(texts(misheard[0].places[0].words))).toBe("وقليل من عبادي الشكور");
  });

  test("with a word in Latin letters in it, if that sounds like the verse", () => {
    const found = findVerses(corpus, say("firman Allah ولله الأسماء husna فادعوه بها،"));
    expect(names(found)).toEqual(["Al-A‘raf: 180"]);
    expect(bare(texts(found[0].places[0].words))).toBe("ولله الأسماء الحسنى فادعوه بها");
  });

  test("over several verses, however long the reciter pauses", () => {
    const found = findVerses(corpus, say(`${bare(verse(97, 1))} | ${bare(verse(97, 2))} | ${bare(verse(97, 3))}`));
    expect(names(found)).toEqual(["Al-Qadr: 1–3"]);
  });

  test("but no greetings, no other Arabic and no Indonesian", () => {
    for (const text of [
      "السلام عليكم ورحمة الله وبركاته",
      "بسم الله الرحمن الرحيم الحمد لله رب العالمين",
      "أعوذ بالله من الشيطان الرجيم",
      "رضي الله عنها قالت قال رسول الله صلى الله عليه وسلم",
      "يا أيها الذين آمنوا",
      "jadi puasa itu wajib bagi orang yang beriman",
    ]) {
      expect(names(findVerses(corpus, say(text)))).toEqual([]);
    }
  });

  test("names every place where the words occur, the one near the other quotations first", () => {
    const alone = findVerses(corpus, say("ولكن أكثر الناس لا يشكرون."))[0];
    expect(alone.places.map(nameOf)).toEqual(["Al-Baqarah: 243", "Yusuf: 38", "Gafir: 61"]);

    const near = say(`${bare(verse(12, 37))} lalu | ولكن أكثر الناس لا يشكرون`);
    const found = findVerses(corpus, near);
    expect(names(found)).toEqual(["Yusuf: 37", "Yusuf: 38"]);
    expect(found[1].places).toHaveLength(3);

    // That stays so when the other one has been put in place, and is not looked for any more.
    const placed = [...quote(near, found[0]), ...near.slice(found[0].to)];
    expect(names(findVerses(corpus, placed))).toEqual(["Yusuf: 38"]);
  });

  test("finds shorter ones in selected words, also where a verse is in place already", () => {
    const words = say("beliau membaca قل هو الله أحد kemudian");
    expect(names(findVersesIn(corpus, words, 2, 6))).toEqual(["Al-Ikhlas: 1"]);
    const [short] = findVersesIn(corpus, say("yaitu إياك نعبد saja"), 0, 4);
    expect(nameOf(short.places[0])).toBe("Al-Fatihah: 5");

    const placed = [...words.slice(0, 2), ...quote(words, findVersesIn(corpus, words, 2, 6)[0], undefined, "id"), ...words.slice(6)];
    expect(findVerses(corpus, placed)).toEqual([]);
    const [again] = findVersesIn(corpus, placed, 2, 6);
    expect([again.from, again.to, nameOf(again.places[0])]).toEqual([2, 6, "Al-Ikhlas: 1"]);
  });
});

describe("putting a verse in place", () => {
  const words = say("Allah berfirman, ولكن أكثر الناس لا يشكرون. | Dan akan tetapi");
  const [found] = findVerses(corpus, words);

  test("every word gets the time at which it was said", () => {
    const next = quote(words, found);
    expect(verse(2, 243).endsWith(` ${texts(next)}`)).toBe(true);
    expect(bare(texts(next))).toBe("ولكن أكثر الناس لا يشكرون");
    expect(next.map((w) => [w.start, w.end])).toEqual(words.slice(2, 7).map((w) => [w.start, w.end]));
    expect(next.every((w) => w.lang === "ar" && w.quran === "2:243")).toBe(true);
  });

  test("words that nobody heard fit in between", () => {
    const heard = say("شهر رمضان الذي أنزل القرآن هدى للناس");
    const [v] = findVerses(corpus, heard);
    const next = quote(heard, v);
    expect(bare(texts(next))).toBe("شهر رمضان الذي أنزل فيه القرآن هدى للناس");
    next.forEach((w, i) => {
      expect(w.end).toBeGreaterThan(w.start);
      if (i > 0) expect(w.start).toBeGreaterThanOrEqual(next[i - 1].end - 1e-9);
    });
  });

  test("the reference is one word after it, with the full stop that ended the sentence", () => {
    const next = quote(words, found, found.places[1], "id");
    const reference = next[next.length - 1];
    expect(reference.text).toBe("(QS\u00a0Yusuf:\u00a038).");
    expect(isReference(reference)).toBe(true);
    expect(reference.end - reference.start).toBeCloseTo(1.5);
    expect(citation({ surah: 2, ayah: 183, last: 185 }, "en")).toBe("(Qur’an\u00a0Al-Baqarah:\u00a0183–185)");
    expect(citation({ surah: 91, ayah: 1, last: 1 }, "id")).toBe("(QS\u00a0Asy-Syams:\u00a01)");
    expect(citation({ surah: 91, ayah: 1, last: 1 }, "en")).toBe("(Qur’an\u00a0Ash-Shams:\u00a01)");
    expect([surahName(40, "id"), surahName(40, "en"), surahName(108, "en")]).toEqual(["Gafir", "Ghafir", "Al-Kawthar"]);
  });

  test("a paragraph or subtitle that started there still does", () => {
    const marked = words.map((w, i) => (i === found.from ? { ...w, para: true } : i === found.from + 2 ? { ...w, cue: "new" as const } : w));
    const next = quote(marked, found);
    expect(next.map((w) => [w.para, w.cue])).toEqual([[true, undefined], [undefined, undefined], [undefined, "new"], [undefined, undefined], [undefined, undefined]]);
  });

  test("references are in the language of the talk", () => {
    expect(citationLang(words, "en")).toBe("id");
    expect(citationLang(say("قل هو الله"), "en")).toBe("en");
  });

  test("editing the text around it leaves it as it is", () => {
    const placed = [...words.slice(0, 2), ...quote(words, found, undefined, "id"), ...words.slice(7)];
    const edited = retime(placed, texts(placed).replace("berfirman", "bersabda"));
    expect(edited).toHaveLength(placed.length);
    expect(edited.slice(2, 8)).toEqual(placed.slice(2, 8));
  });
});

describe("verses in what is made from the transcript", () => {
  const words = say("Allah berfirman ولكن أكثر الناس لا يشكرون. Dan akan tetapi");
  const [found] = findVerses(corpus, words);
  const placed = [...words.slice(0, 2), ...quote(words, found, undefined, "id"), ...words.slice(7)];

  test("a verse is a subtitle of its own, that reads from right to left, with the reference below it", () => {
    const linesOf = (maxWords: number) => buildCues(placed, { ...CUE_DEFAULTS, ayahs: false, maxWords }).map((c) => cueLines(placed, c));
    const shown = linesOf(7);
    expect(shown.map((lines) => lines.map((line) => bare(texts(line))))).toEqual([
      ["Allah berfirman"],
      ["ولكن أكثر الناس لا يشكرون\u00a0﴿٢٤٣﴾", "(QS\u00a0Al-Baqarah:\u00a0243)"],
      ["Dan akan tetapi"],
    ]);
    expect(shown.map(([line]) => readsRightToLeft(line))).toEqual([false, true, false]);
    // However short they are, that of the transcript is in none of them.
    for (const most of [1, 2, 3, 5]) expect(linesOf(most).some(([line]) => line.some(isReference))).toBe(false);
  });

  test("vowel signs don't make it longer to read", () => {
    const next = quote(words, found);
    const cue = { from: 0, to: next.length, start: 0, end: 2 };
    expect(readingSpeed(next, cue)).toBe(readingSpeed(next.map((w) => ({ ...w, text: bare(w.text) })), cue));
  });

  test("subtitles break between two verses rather than within one", () => {
    const heard = say(`${bare(verse(112, 1))} ${bare(verse(112, 2))} ${bare(verse(112, 3))}`);
    const next = quote(heard, findVerses(corpus, heard)[0]);
    for (const { to } of buildCues(next, CUE_DEFAULTS).slice(0, -1)) expect(next[to - 1].quran).not.toBe(next[to].quran);
  });

  test("search finds it without its vowel signs", () => {
    expect(search(placed, "أكثر الناس")).toEqual([{ from: 3, to: 5 }]);
    expect(search(placed, "أَكْثَرَ")).toEqual([{ from: 3, to: 4 }]);
    expect(search(placed, "أُكثر")).toEqual([]);
  });

  test("in a styled subtitle, the reference keeps its brackets, and what follows them stands on its left", () => {
    const line = placed.slice(2, 8);
    const at: Placed = {
      boxes: [{ x: 0, y: 0, width: 300, height: 40 }],
      lines: [{ left: 0, right: 300, baseline: 30, rtl: true, align: "center", words: line.map((w, i) => ({ index: i, at: i, text: w.text, arabic: isArabic(w.text), rect: { x: 250 - i * 50, y: 0, width: 45, height: 40 } })).reverse() }],
    };
    const ass = toAss(line, [{ from: 0, to: 6, start: 0, end: 3 }], [at], STYLE_DEFAULTS, { width: 1280, height: 720 }, "t");
    expect(ass).toContain("}.(QS\u00a0Al-Baqarah:\u00a0243) {");
  });
});

describe("subtitles of a recitation", () => {
  /**
   * Every word takes half a second, and its last note goes on for `hold`; then the reciter breathes for `breath`. The
   * voice is heard for `late` seconds before the first word after that is timed to start.
   */
  function recite(text: string, { hold = 1, breath = 1.5, every = 4, late = 0 } = {}) {
    const words: Word[] = [];
    const peaks: number[] = [];
    const sound = (seconds: number, level: number) => peaks.push(...new Array<number>(Math.round(seconds * PEAKS_PER_SECOND)).fill(level));
    sound(2, 40);
    text.split(" ").forEach((t, i) => {
      if (i % every === 0) sound(late, 190);
      const start = peaks.length / PEAKS_PER_SECOND;
      words.push({ text: t, start, end: start + 0.5, lang: "ar", conf: -0.05 });
      sound(0.5, 220);
      sound(hold, 170);
      // The room echoes.
      if ((i + 1) % every === 0) sound(breath, 70);
    });
    sound(4, 40);
    return { words, peaks: Uint8Array.from(peaks) };
  }
  const [first, second] = [verse(20, 125), verse(20, 126)];
  const { words, peaks } = recite(bare(`${first} ${second}`));
  const placed = quote(words, findVerses(corpus, words)[0]);
  const recitation = findRecitation(placed, peaks);
  const cuesOf = (o: Partial<typeof CUE_DEFAULTS> = {}) => buildCues(placed, { ...CUE_DEFAULTS, ayahs: false, limit: "characters", maxCharacters: 100, ...o }, recitation);

  test("hold as much as is set, however slow the reciter is", () => {
    expect(cuesOf().map((c) => texts(placed.slice(c.from, c.to)))).toEqual([first, second]);
    // Without the recording, every held note looks like a pause.
    expect(buildCues(placed, { ...CUE_DEFAULTS, ayahs: false }).length).toBeGreaterThan(5);
    for (const maxWords of [1, 2, 3, 5]) {
      const sizes = cuesOf({ limit: "words", maxWords }).map((c) => c.to - c.from);
      expect(Math.max(...sizes)).toBeLessThanOrEqual(maxWords);
      // Both verses have eight words.
      expect(sizes).toHaveLength(2 * Math.ceil(8 / maxWords));
    }
  });

  test("stay until the voice ends, and never leave a gap within a verse", () => {
    for (const cue of cuesOf()) {
      const last = placed[cue.to - 1];
      expect(cue.end).toBeGreaterThanOrEqual(last.end + 1);
      expect(cue.end).toBeLessThan(last.end + 1.6);
    }
    const cues = cuesOf({ limit: "words", maxWords: 3 });
    cues.forEach((cue, i) => {
      const next = cues[i + 1];
      if (next && placed[cue.to - 1].quran === placed[next.from].quran) expect(next.start - cue.end).toBeLessThan(0.05);
    });
  });

  test("start when the voice sets in, not when the first word is recognized", () => {
    // "innnna": the word is only heard at its end.
    const slow = recite(bare(`${first} ${second}`), { late: 1.2, every: 8 });
    const next = quote(slow.words, findVerses(corpus, slow.words)[0]);
    for (const ayahs of [true, false]) {
      const cues = buildCues(next, { ...CUE_DEFAULTS, ayahs, maxWords: 16 }, findRecitation(next, slow.peaks));
      expect(cues).toHaveLength(2);
      for (const cue of cues) expect(cue.start).toBeCloseTo(next[cue.from].start - 1.2);
      // The one before is gone by then.
      expect(cues[1].start - cues[0].end).toBeGreaterThan(1);
    }
    // Where somebody spoke for longer before it, that was something else.
    const spoken = recite(bare(first), { late: 5, every: 8 });
    expect(findRecitation(spoken.words, spoken.peaks).early).toEqual([]);
  });

  test("also hold together what is recited before a verse, but not after a silence", () => {
    const opening = "بسم الله الرحمن الرحيم";
    const held = recite(opening);
    const cues = (o: ReturnType<typeof recite>) => buildCues(o.words, CUE_DEFAULTS, findRecitation(o.words, o.peaks));
    expect(cues(held)).toHaveLength(1);
    expect(cues(held)[0].end).toBeGreaterThan(held.words[3].end + 0.9);
    expect(cues(recite(opening, { hold: 0.1, every: 2 }))).toHaveLength(2);
  });

  test("a translation of it follows the recitation too", () => {
    const [start, end] = [placed[0].start, placed.filter((w) => w.quran === "20:125").at(-1)?.end ?? 0];
    const said = "He will say, my Lord, why have you raised me blind while I was seeing".split(" ");
    const step = (end - start) / said.length;
    const translated: Word[] = said.map((text, i) => ({ text, start: start + i * step, end: start + (i + 1) * step, lang: "en", conf: 0 }));
    const cues = buildCues(translated, { ...CUE_DEFAULTS, maxWords: 16 }, recitation);
    expect(cues).toHaveLength(1);
    expect(cues[0].end).toBeGreaterThan(end + 0.9);
  });

  test("go back with the reciter, and the verse goes on until it is over", () => {
    const { words: heard, peaks: sound } = recite(bare(`${first.split(" ").slice(0, 6).join(" ")} ${first.split(" ").slice(3).join(" ")}`), { every: 6, hold: 0.6 });
    const own = first.split(" ").map((text, i): Word => {
      const [once, again] = i < 3 ? [heard[i]] : i < 6 ? [heard[i], heard[i + 3]] : [heard[i + 3]];
      return { ...once, text, quran: "20:125", ...(again && { repeats: [{ start: again.start, end: again.end }] }) };
    });
    const found = findRecitation(own, sound);
    expect(found.verses).toHaveLength(1);
    expect(found.verses[0].start).toBeCloseTo(own[0].start, 1);
    expect(found.verses[0].end).toBeGreaterThan(own[7].end + 0.5);
    // Every note is held, also of the words that are said again.
    expect(found.held).toHaveLength(heard.length);
    const cuesOf = (maxWords: number) => buildCues(own, { ...CUE_DEFAULTS, ayahs: false, maxWords }, found);
    const shown = (maxWords: number) => cuesOf(maxWords).map(({ from, to, again }) => `${from}–${to}${again ? " again" : ""}`);
    expect(shown(2)).toEqual(["0–2", "2–4", "4–6", "2–4 again", "4–6 again", "6–8"]);
    // One that has just what is said again stays.
    expect(shown(3)).toEqual(["0–3", "3–6", "6–8"]);
    for (const cues of [cuesOf(2), cuesOf(3)]) cues.slice(1).forEach((cue, i) => expect(cue.start - cues[i].end).toBeLessThan(0.05));
  });

  test("breaks set by hand still win", () => {
    const marked = placed.map((w, i) => (i === 3 ? { ...w, cue: "new" as const } : w));
    for (const ayahs of [true, false]) expect(buildCues(marked, { ...CUE_DEFAULTS, ayahs, maxWords: 16 }, recitation)[1].from).toBe(3);
  });
});

describe("the translations", () => {
  const read = (name: string) => readFileSync(new URL(`./${name}`, import.meta.url));

  test.each([
    ["id", `indonesian_affairs_v${EDITIONS.id.version}.csv`, "2128f33fe41e683af4abe78090f0e35b5283514260896c7f1ba9eefe0b31a80d"],
    ["en", `english_saheeh_v${EDITIONS.en.version}.csv`, "6029cb17db0365e93856f2fec15561db64f3609dba90e28c72358ce71cacbc5e"],
  ])("%s: as they were published, and complete", (_, name, hash) => {
    const file = read(name);
    expect(createHash("sha256").update(file).digest("hex")).toBe(hash);
    const texts = readTranslation(file.toString("utf8"));
    expect([...texts.keys()].sort()).toEqual([...factsOf(corpus).keys()].sort());
    // The signs of the footnotes are left out, words in brackets are not.
    expect([...texts.values()].filter((text) => text === "" || /\[\d|["“]{2}|\n/.test(text))).toEqual([]);
  });

  test("say what the verse says", () => {
    const id = readTranslation(read("indonesian_affairs_v1.0.1.csv").toString("utf8"));
    expect(id.get("20:2")).toBe("Kami tidak menurunkan Al-Qur`an ini kepadamu (Muhammad) agar engkau menjadi susah;");
    expect(id.get("1:4")).toBe("Pemilik hari pembalasan.");
    expect(readTranslation('id,sura,aya,translation,footnotes\r\n1,1,1,"A ""b"", c[2] d","x\ny"\r\n2,1,2,plain,\r\n')).toEqual(
      new Map([
        ["1:1", 'A "b", c d'],
        ["1:2", "plain"],
      ]),
    );
  });

  test("are divided where a sentence or clause ends, near the place where the verse is", () => {
    expect(divideMeaning("Satu dua tiga. Empat lima enam, tujuh delapan sembilan.", [0.4])).toEqual(["Satu dua tiga.", "Empat lima enam, tujuh delapan sembilan."]);
    expect(divideMeaning("Satu dua tiga. Empat lima enam, tujuh delapan sembilan.", [0.3, 0.6])).toEqual(["Satu dua tiga.", "Empat lima enam,", "tujuh delapan sembilan."]);
    expect(divideMeaning("Satu dua tiga", [0.9, 0.95])).toEqual(["Satu", "dua", "tiga"]);
    expect(divideMeaning("Satu dua", [])).toEqual(["Satu dua"]);
  });

  test("say of a part of a verse about that part, and where they leave something out", () => {
    const text = "Satu dua tiga. Empat lima enam, tujuh delapan sembilan.";
    expect(divideMeaning(text, [], 0.3)).toEqual(["…\u00A0Empat lima enam, tujuh delapan sembilan."]);
    expect(divideMeaning(text, [], 0, 0.3)).toEqual(["Satu dua tiga.\u00A0…"]);
    expect(divideMeaning(text, [], 0.28, 0.55)).toEqual(["…\u00A0Empat lima enam,\u00A0…"]);
    expect(divideMeaning(text, [0.6], 0.3)).toEqual(["…\u00A0Empat lima enam,", "tujuh delapan sembilan."]);
    // Rather too much than too little.
    expect(divideMeaning(text, [], 0.45)).toEqual(["…\u00A0Empat lima enam, tujuh delapan sembilan."]);
    expect(divideMeaning(text, [], 0, 0.4)).toEqual(["Satu dua tiga. Empat lima enam,\u00A0…"]);
    // Without clauses, there is no place to start or end at.
    expect(divideMeaning("Satu dua tiga empat lima enam", [], 0.5)).toEqual(["Satu dua tiga empat lima enam"]);
  });
});

const meanings = readTranslation(readFileSync(new URL("./indonesian_affairs_v1.0.1.csv", import.meta.url), "utf8"));
const facts = factsOf(corpus);
for (const [ref, known] of facts) known.meaning = { id: meanings.get(ref) };
const known: Commentary = { lang: "id", translated: true, facts };
/** Verses as they are quoted in a talk, with a reference after the last one. */
const recited = (...refs: [number, number][]) => {
  const words = say(refs.map(([s, a]) => bare(verse(s, a))).join(" "));
  return quote(words, findVerses(corpus, words)[0], undefined, "id");
};
const cuesOf = (words: Word[], o: Partial<typeof CUE_DEFAULTS> = {}, commentary = known) => buildCues(words, { ...CUE_DEFAULTS, ...o }, undefined, commentary);
const linesOf = (words: Word[], ...given: [o?: Partial<typeof CUE_DEFAULTS>, commentary?: Commentary]) => cuesOf(words, ...given).map((cue) => cueLines(words, cue).map(texts));

describe("one subtitle for every verse", () => {
  const [first, second] = [verse(20, 125), verse(20, 126)];
  const words = recited([20, 125], [20, 126]);

  test("with its number, what it means and where it is from, whatever the limits say", () => {
    const expected = [
      [`${first}\u00A0﴿١٢٥﴾`, `${meanings.get("20:125")} (QS\u00A0Taha:\u00A0125)`],
      [`${second}\u00A0﴿١٢٦﴾`, `${meanings.get("20:126")} (QS\u00A0Taha:\u00A0126)`],
    ];
    expect(linesOf(words)).toEqual(expected);
    expect(linesOf(words, { maxWords: 1, lines: 2, pause: 0.2 })).toEqual(expected);
  });

  test("each of these can be left out", () => {
    expect(linesOf(words, { numbers: false, references: false })[0]).toEqual([first, meanings.get("20:125")]);
    expect(linesOf(words, {}, { ...known, translated: false })[0]).toEqual([`${first}\u00A0﴿١٢٥﴾`, "(QS\u00A0Taha:\u00A0125)"]);
    expect(linesOf(words, { numbers: false, references: false }, { ...known, translated: false })[0]).toEqual([first]);
    // Until the translation is loaded, everything else is there.
    expect(linesOf(words, {}, { ...known, facts: new Map() })[0]).toEqual([`${first}\u00A0﴿١٢٥﴾`, "(QS\u00A0Taha:\u00A0125)"]);
  });

  test("a part of a verse has about that part of its translation, and its number only where the verse ends", () => {
    const [start, end] = [words.slice(0, 4), words.slice(5, 8)];
    expect(linesOf(start)).toEqual([[texts(start), 'Dia berkata, "Ya Tuhanku, mengapa Engkau kumpulkan aku dalam keadaan buta,\u00A0… (QS\u00A0Taha:\u00A0125)']]);
    expect(linesOf(end)).toEqual([[`${texts(end)}\u00A0﴿١٢٥﴾`, '…\u00A0padahal dahulu aku dapat melihat?" (QS\u00A0Taha:\u00A0125)']]);
    // With the word "blind", it also says the clause that this is in.
    expect(linesOf(words.slice(4, 8))[0][1]).toMatch(/^…\u00A0mengapa Engkau kumpulkan aku dalam keadaan buta, padahal/);
    // It is found in the verse also where a word was corrected.
    const corrected = end.map((w, i) => (i === 1 ? { ...w, text: "كان" } : w));
    expect(linesOf(corrected)[0][1]).toBe(linesOf(end)[0][1]);
  });

  test("so has a recording that starts in the middle of one", () => {
    const fasting = recited([2, 183], [2, 184]);
    const from = fasting.findIndex((w) => bare(w.text) === "الصيام");
    const [first, next] = linesOf(fasting.slice(from));
    expect(first[1]).toBe("…\u00A0Diwajibkan atas kamu berpuasa sebagaimana diwajibkan atas orang sebelum kamu agar kamu bertakwa, (QS\u00A0Al-Baqarah:\u00A0183)");
    // All of the next verse is there, and all that it means.
    expect(next[1].startsWith("(Yaitu) beberapa hari tertentu.")).toBe(true);
    expect(linesOf(fasting.slice(from)).slice(1).map(([, below]) => below).join(" ")).toBe(`${meanings.get("2:184")} (QS\u00A0Al-Baqarah:\u00A0184)`);
  });

  test("a very long verse is divided, together with its translation", () => {
    const throne = recited([2, 255]);
    const lines = linesOf(throne);
    expect(lines).toHaveLength(3);
    expect(lines.map(([arabic]) => arabic).join(" ")).toBe(`${verse(2, 255)}\u00A0﴿٢٥٥﴾`);
    expect(lines.map(([, below]) => below).join(" ")).toBe(`${meanings.get("2:255")} (QS\u00A0Al-Baqarah:\u00A0255)`);
    for (const [arabic, below] of lines) {
      expect(bare(arabic).length).toBeLessThan(110);
      expect(below).toMatch(/[.,]( \(QS.*)?$/);
    }
  });

  test("so is one with a long translation, though it is not long itself", () => {
    const lines = linesOf(recited([2, 13]));
    expect(lines).toHaveLength(2);
    for (const [, below] of lines) expect(below.length).toBeLessThan(260);
    expect(linesOf(recited([2, 13]), {}, { ...known, translated: false })).toHaveLength(1);
  });

  test("verses that are joined by hand share a reference", () => {
    const joined = words.map((w, i) => (i > 0 ? { ...w, cue: "same" as const } : w));
    expect(linesOf(joined)).toEqual([[`${first}\u00A0﴿١٢٥﴾ ${second}\u00A0﴿١٢٦﴾`, `${meanings.get("20:125")} ${meanings.get("20:126")} (QS\u00A0Taha:\u00A0125–126)`]]);
  });

  test("a detached reference stands in a line of its own, also on every part of a long verse", () => {
    const enMeanings = readTranslation(readFileSync(new URL("./english_saheeh_v1.1.2.csv", import.meta.url), "utf8"));
    const enFacts = factsOf(corpus);
    for (const [ref, entry] of enFacts) entry.meaning = { en: enMeanings.get(ref) };
    const enKnown: Commentary = { lang: "en", translated: true, facts: enFacts };

    const separated = (w: Word[], o: Partial<typeof CUE_DEFAULTS> = {}, commentary = known) =>
      cuesOf(w, o, commentary).map((cue) => cueLines(w, cue, true));

    const [firstCue] = separated(words);
    expect(firstCue.map(texts)).toEqual([`${first}\u00A0﴿١٢٥﴾`, meanings.get("20:125"), "(QS\u00A0Taha:\u00A0125)"]);
    expect(firstCue[1].every((w) => w.below && !w.reference)).toBe(true);
    expect(firstCue[2].every((w) => w.below && w.reference)).toBe(true);

    // English translation shows the surah name in the reference too.
    const [enCue] = separated(words, {}, enKnown);
    expect(enCue.map(texts)).toEqual([`${first}\u00A0﴿١٢٥﴾`, enMeanings.get("20:125"), "(Qur’an\u00A0Taha:\u00A0125)"]);

    // Without a translation, only the verse and its detached reference remain.
    expect(separated(words, {}, { ...known, translated: false })[0].map(texts)).toEqual([`${first}\u00A0﴿١٢٥﴾`, "(QS\u00A0Taha:\u00A0125)"]);
    // With references turned off, no detached reference line is added.
    expect(separated(words, { references: false })[0].map(texts)).toEqual([`${first}\u00A0﴿١٢٥﴾`, meanings.get("20:125")]);

    // A very long verse divided into parts shows its detached reference on every part, without repeating it inline.
    const throne = recited([2, 255]);
    const parts = separated(throne);
    expect(parts).toHaveLength(3);
    for (const part of parts) {
      expect(part.at(-1)?.map((w) => w.text)).toEqual(["(QS\u00A0Al-Baqarah:\u00A0255)"]);
      expect(part[1].map((w) => w.text).join(" ")).not.toContain("(QS");
    }
    expect(parts.map((part) => texts(part[1])).join(" ")).toBe(meanings.get("2:255"));

    // Verses joined by hand share one detached reference range.
    const joined = words.map((w, i) => (i > 0 ? { ...w, cue: "same" as const } : w));
    expect(separated(joined)[0].map(texts)).toEqual([
      `${first}\u00A0﴿١٢٥﴾ ${second}\u00A0﴿١٢٦﴾`,
      `${meanings.get("20:125")} ${meanings.get("20:126")}`,
      "(QS\u00A0Taha:\u00A0125–126)",
    ]);
  });

  test("shows both Indonesian and English translations, with either set as main", () => {
    const enMeanings = readTranslation(readFileSync(new URL("./english_saheeh_v1.1.2.csv", import.meta.url), "utf8"));
    const bothFacts = factsOf(corpus);
    for (const [ref, entry] of bothFacts) entry.meaning = { id: meanings.get(ref), en: enMeanings.get(ref) };
    const idMain: Commentary = { lang: "id", secondLang: "en", translated: true, facts: bothFacts };
    const enMain: Commentary = { lang: "en", secondLang: "id", translated: true, facts: bothFacts };

    const pairs: Word[] = verse(78, 8)
      .split(" ")
      .map((text, i) => ({ text, start: i * 0.5, end: i * 0.5 + 0.45, lang: "ar", conf: 0, quran: "78:8" }));
    // Indonesian as main, English below it (with and without references).
    const [idCue] = cuesOf(pairs, {}, idMain);
    const idLines = cueLines(pairs, idCue);
    expect(idLines.map(texts)).toEqual([
      `${verse(78, 8)}\u00A0﴿٨﴾`,
      `${meanings.get("78:8")} (QS\u00A0An-Naba’:\u00A08)`,
      enMeanings.get("78:8"),
    ]);
    expect(idLines[1].every((w) => w.below && !w.secondary && w.lang === "id")).toBe(true);
    expect(idLines[2].every((w) => w.below && w.secondary && w.lang === "en")).toBe(true);
    expect(linesOf(pairs, { references: false }, idMain)[0]).toEqual([
      `${verse(78, 8)}\u00A0﴿٨﴾`,
      meanings.get("78:8"),
      enMeanings.get("78:8"),
    ]);

    // English as main, Indonesian below it (reference follows main language).
    const [enCue] = cuesOf(pairs, {}, enMain);
    const enLines = cueLines(pairs, enCue);
    expect(enLines.map(texts)).toEqual([
      `${verse(78, 8)}\u00A0﴿٨﴾`,
      `${enMeanings.get("78:8")} (Qur’an\u00A0An-Naba’:\u00A08)`,
      meanings.get("78:8"),
    ]);
    expect(enLines[1].every((w) => w.below && !w.secondary && w.lang === "en")).toBe(true);
    expect(enLines[2].every((w) => w.below && w.secondary && w.lang === "id")).toBe(true);

    // Detached reference puts the reference on its own line while keeping both translations stacked.
    const detached = cueLines(pairs, idCue, true);
    expect(detached.map(texts)).toEqual([
      `${verse(78, 8)}\u00A0﴿٨﴾`,
      meanings.get("78:8"),
      enMeanings.get("78:8"),
      "(QS\u00A0An-Naba’:\u00A08)",
    ]);
    expect(detached[2].every((w) => w.below && w.secondary && !w.reference)).toBe(true);
    expect(detached[3].every((w) => w.below && !w.secondary && w.reference)).toBe(true);

    // A very long verse divides both Indonesian and English translations cleanly across its parts.
    const throne = recited([2, 255]);
    const throneLines = linesOf(throne, { references: false }, idMain);
    expect(throneLines.length).toBeGreaterThan(1);
    expect(throneLines.map(([, main]) => main).join(" ")).toBe(meanings.get("2:255"));
    expect(throneLines.map(([, , second]) => second).join(" ")).toBe(enMeanings.get("2:255"));

    // SRT export keeps all three lines in order.
    expect(toSrt(pairs, [idCue]).split("\r\n").slice(2, 5)).toEqual([
      `${verse(78, 8)}\u00A0﴿٨﴾\u200F`,
      `${meanings.get("78:8")} (QS\u00A0An-Naba’:\u00A08)`,
      enMeanings.get("78:8"),
    ]);
  });

  test("a verse that is recited again has another one", () => {
    const once = words.filter((w) => w.quran === "20:125" && isArabic(w.text));
    const later = once.map((w) => ({ ...w, start: w.start + 9, end: w.end + 9 }));
    expect(ayahsIn([...once, ...later]).map(({ from, to }) => [from, to])).toEqual([[0, 8], [8, 16]]);
    // In these, two or more words occur twice.
    for (const [surah, ayah] of [[4, 58], [2, 230], [31, 34]]) {
      const all: Word[] = verse(surah, ayah).split(" ").map((text, i) => ({ text, start: i, end: i + 1, lang: "ar", conf: 0, quran: `${surah}:${ayah}` }));
      expect(ayahsIn(all)).toHaveLength(1);
    }
  });

  test("a word that is corrected by hand stays in its verse", () => {
    const verseOnly = words.filter((w) => w.quran === "20:125" && isArabic(w.text));
    const corrected = `${verseOnly[1].text}ي`;
    const edited = retime(verseOnly, texts(verseOnly).replace(verseOnly[1].text, corrected));
    expect(edited[1].text).toBe(corrected);
    expect(linesOf(edited)).toHaveLength(1);
    expect(linesOf(edited)[0][1]).toContain("Dia berkata");
    // What is typed next to a verse does not get into it.
    const talk = say("Allah berfirman");
    expect(retime([...talk, ...verseOnly], `Allah berfirman قال ${texts(verseOnly)}`)[2].quran).toBeUndefined();
  });

  test("what is said around it has its own subtitles", () => {
    const talk = [...say("Allah berfirman"), ...words.map((w) => ({ ...w, start: w.start + 2, end: w.end + 2 })), ...say("Maka ingatlah").map((w) => ({ ...w, start: w.start + 20, end: w.end + 20 }))];
    expect(linesOf(talk, { arabic: false }).map(([line]) => line.split(" ")[0])).toEqual(["Allah", first.split(" ")[0], second.split(" ")[0], "Maka"]);
  });

  test("files say the same as the preview", () => {
    const cues = buildCues(words, CUE_DEFAULTS, undefined, known);
    expect(toSrt(words, cues).split("\r\n").slice(2, 4)).toEqual([`${first}\u00A0﴿١٢٥﴾\u200F`, `${meanings.get("20:125")} (QS\u00A0Taha:\u00A0125)`]);
    // It is read for as long as the longer of the two takes.
    expect(readingSpeed(words, cues[0])).toBeCloseTo(cueLines(words, cues[0])[1].map((w) => w.text).join(" ").length / (cues[0].end - cues[0].start));
  });

  test("in a styled subtitle, what stands below is smaller and never marked as spoken", () => {
    const cue = buildCues(words, CUE_DEFAULTS, undefined, known)[0];
    const [arabic, below] = cueLines(words, cue);
    const rect = { x: 0, y: 0, width: 45, height: 40 };
    const placed: Placed = {
      boxes: [{ x: 0, y: 0, width: 300, height: 90 }],
      lines: [
        { left: 0, right: 300, baseline: 30, rtl: true, align: "center", words: arabic.map((w, at) => ({ index: w.index, at, text: w.text, arabic: true, rect })).reverse() },
        { left: 0, right: 300, baseline: 80, rtl: false, align: "center", words: below.map((w, i) => ({ index: -1, at: arabic.length + i, text: w.text, arabic: false, below: true, rect })) },
      ],
    };
    const style = { ...STYLE_DEFAULTS, belowScale: 0.5, belowColor: "#102030", highlight: "box" as const };
    const ass = toAss(words, [cue], [placed], style, { width: 1280, height: 720 }, "t");
    expect(ass).toMatch(/Style: Below,Plus Jakarta Sans,[\d.]+,&H00302010/);
    expect(ass.match(/^Dialogue: 1,.*,Spoken,/gm)).toHaveLength(8);
    // Arabic words stand in the order of the picture. Two that look the same would be taken for one text, and turned around.
    const styles = [...(/^Dialogue: 2,.*,Arabic,.*$/m.exec(ass) as RegExpExecArray)[0].matchAll(/\{\\rArabic(\\4c[^\\}]*)?/g)].map((m) => m[1]);
    expect(styles).toHaveLength(8);
    styles.forEach((style, i) => i > 0 && expect(style).not.toBe(styles[i - 1]));
    expect(ass).toContain(`{\\rBelow}${meanings.get("20:125")} (QS\u00A0Taha:\u00A0125)`);
  });
});

describe("a verse that goes by in subtitles like any others", () => {
  const off = { ayahs: false, maxWords: 4 };
  const fasting = recited([2, 183]);
  const cues = cuesOf(fasting, off);

  test("keeps what stands below it until it's over", () => {
    expect(cues.length).toBeGreaterThan(3);
    expect(cues.map((cue) => cueLines(fasting, cue).map(texts)[0]).join(" ")).toBe(`${verse(2, 183)}\u00A0﴿١٨٣﴾`);
    for (const cue of cues) {
      expect(cueLines(fasting, cue).map(texts)[1]).toBe(`${meanings.get("2:183")} (QS\u00A0Al-Baqarah:\u00A0183)`);
      expect(cue.to - cue.from).toBeLessThanOrEqual(5);
      // It doesn't go in between, and is there for as long as all of them.
      expect(cue.stays).toEqual({ start: cues[0].start, end: cues[cues.length - 1].end });
    }
    cues.slice(1).forEach((cue, i) => expect(cue.start).toBe(cues[i].end));
  });

  test("has its number only at its end", () => {
    expect(cues.map((cue) => cueLines(fasting, cue)[0].some((w) => w.numbered))).toEqual(cues.map((_, i) => i === cues.length - 1));
  });

  test("needs no more time to read than somebody has for all of it", () => {
    const [below, seconds] = [cues[0].verse?.below.length ?? 0, cues[cues.length - 1].end - cues[0].start];
    for (const cue of cues) expect(readingSpeed(fasting, cue)).toBeGreaterThanOrEqual(below / seconds - 1e-9);
    expect(readingSpeed(fasting, cues[0])).toBeLessThan(below / (cues[0].end - cues[0].start));
  });

  test("shows a long translation in parts, one after the other", () => {
    const long = recited([2, 184]);
    const all = cuesOf(long, off);
    const parts = [...new Set(all.map((cue) => cue.verse))];
    expect(parts).toHaveLength(2);
    expect(parts.map((part) => part?.below).join(" ")).toBe(`${meanings.get("2:184")} (QS\u00A0Al-Baqarah:\u00A0184)`);
    for (const part of parts) {
      expect(part?.below.length).toBeLessThan(300);
      const own = all.filter((cue) => cue.verse === part);
      expect(own.length).toBeGreaterThan(1);
      expect(own.every(({ stays }) => stays?.start === own[0].start && stays.end === own[own.length - 1].end)).toBe(true);
    }
  });

  test("has nothing below it if nothing is wanted there, and then the usual gaps", () => {
    const plain = cuesOf(fasting, { ...off, numbers: false, references: false }, { ...known, translated: false });
    expect(plain.map((cue) => cueLines(fasting, cue).map(texts))).toEqual(cues.map(({ from, to }) => [texts(fasting.slice(from, to).filter((w) => !isReference(w)))]));
    expect(plain.every(({ stays }) => stays === undefined)).toBe(true);
    plain.slice(1).forEach((cue, i) => expect(cue.start - plain[i].end).toBeCloseTo(0.04));
  });

  test("has two lines that are about as long, whatever follows it in the transcript", () => {
    for (const cue of cuesOf(fasting, { ...off, maxWords: 16, lines: 2 })) {
      const [first, second, below] = cueLines(fasting, cue).map((line) => bare(texts(line)).length);
      expect(below).toBeGreaterThan(50);
      expect(Math.abs(first - second)).toBeLessThan(12);
    }
  });
});
