import { describe, expect, test } from "vitest";
import { type Commentary, NO_COMMENTARY } from "../pipeline/ayahs.ts";
import { CUE_DEFAULTS } from "../pipeline/cues.ts";
import { isArabic, lengthOf } from "../pipeline/text.ts";
import type { Word } from "../pipeline/types.ts";
import { passagesOf, rowsOf } from "../quran/rows.ts";
import { HAFS_FONT, MISBAH_FONT } from "../style/fonts.ts";
import { manuscript, type Paragraph, partsOfDocx } from "./docx.ts";

const say = (text: string, more: Partial<Word> = {}): Word[] => text.split(" ").map((t, i) => ({ text: t, start: i, end: i + 0.8, lang: isArabic(t) ? "ar" : "id", conf: 0, ...more }));
const later = (words: Word[], by: number): Word[] => words.map((w) => ({ ...w, start: w.start + by, end: w.end + by }));
const starts = ([first, ...rest]: Word[]): Word[] => [{ ...first, para: true }, ...rest];

const IKHLAS = ["قُلْ هُوَ اللَّهُ أَحَدٌ", "اللَّهُ الصَّمَدُ", "لَمْ يَلِدْ وَلَمْ يُولَدْ", "وَلَمْ يَكُن لَّهُ كُفُوًا أَحَدٌ"];
const MEANINGS = ["Katakanlah", "Allah tempat meminta", "Dia tidak beranak", "Tidak ada yang setara"];
const ayah = (n: number): Word[] => starts(say(IKHLAS[n - 1], { quran: `112:${n}` }));
const commentary: Commentary = {
  lang: "id",
  translated: true,
  facts: new Map(IKHLAS.map((text, i) => [`112:${i + 1}`, { words: text.split(" "), letters: lengthOf(text.replaceAll(" ", "")), meaning: { id: MEANINGS[i] } }])),
};
const content = (words: Word[], more: Partial<Parameters<typeof manuscript>[0]> = {}) => ({ title: "Kajian", words, options: CUE_DEFAULTS, commentary, recited: false, credit: "Kemenag", ...more });
const textOf = ({ runs }: Paragraph) => runs.map(({ text }) => text).join("");
/** Without the title. */
const list = (...given: Parameters<typeof content>) => manuscript(content(...given)).slice(1);

describe("the document of a talk", () => {
  test("has its paragraphs, and every phrase in its language and direction", () => {
    const words = [...say("Beliau bersabda الدين النصيحة، lalu"), ...say("download file", { lang: "en" }), ...starts(say("Selesai."))];
    const [first, second, ...more] = list(words);
    expect(more).toEqual([]);
    expect(first.runs).toEqual([
      // In a line that reads from left to right, the spaces around Arabic belong to the text beside it.
      { text: "Beliau bersabda ", lang: "id", rtl: false, quran: false },
      { text: "الدين النصيحة،\u200F", lang: "ar", rtl: true, quran: false },
      { text: " lalu", lang: "id", rtl: false, quran: false },
      { text: " download file", lang: "en", rtl: false, quran: false },
    ]);
    expect([first.style, first.rtl, textOf(second)]).toEqual([undefined, false, "Selesai."]);
  });

  test("reads from right to left where most of it is Arabic, also what is around a Latin phrase", () => {
    const [paragraph] = list(say("قال الشيخ (ya ikhwan), اتقوا الله حق تقاته"));
    expect(paragraph.rtl).toBe(true);
    expect(paragraph.runs.map(({ text, rtl }) => [text, rtl])).toEqual([
      ["قال الشيخ ", true],
      ["(", true],
      ["ya ikhwan", false],
      ["),", true],
      [" اتقوا الله حق تقاته", true],
    ]);
  });

  test("sets verses apart as the subtitles do, with what follows them", () => {
    const words = [...say("Allah berfirman"), ...ayah(1).map((w) => ({ ...w, para: undefined })), ...say("(QS\u00A0Al-Ikhlas:\u00A01).", { quran: "112:1" }), ...say("yang artinya")];
    const quoted = list(words);
    expect(quoted.map(({ style, rtl }) => [style, rtl])).toEqual([[undefined, false], ["Ayah", true], ["Meaning", false], [undefined, false], ["Note", false]]);
    expect(quoted.map(textOf)).toEqual(["Allah berfirman", `${IKHLAS[0]}\u00A0﴿١﴾`, "Katakanlah (QS\u00A0Al-Ikhlas:\u00A01)", "yang artinya", "Kemenag"]);
    expect(quoted[1]).toMatchObject({ goesOn: true, runs: [{ quran: true }] });
    // What is switched off for the subtitles isn't here either; a reference in the transcript stays.
    const plain = { ...CUE_DEFAULTS, numbers: false, references: false };
    expect(list(words, { options: plain, commentary: { ...commentary, translated: false } }).map(textOf)).toEqual(["Allah berfirman", IKHLAS[0], "(QS\u00A0Al-Ikhlas:\u00A01).", "yang artinya"]);
    // How many subtitles there are for a verse is nothing to a document.
    expect(list(words, { options: { ...CUE_DEFAULTS, ayahs: false } })).toEqual(quoted);
  });

  test("says what a part of a verse means, without its number if it goes on", () => {
    expect(list(ayah(4).slice(0, 2)).map(textOf)).toEqual(["وَلَمْ يَكُن", "Tidak ada yang setara (QS\u00A0Al-Ikhlas:\u00A04)", "Kemenag"]);
  });

  test("names nobody for a translation that isn't shown", () => {
    // What this verse means hasn't been looked up.
    const [verse, reference, ...more] = list(ayah(4), { commentary: { ...commentary, facts: new Map() } });
    expect([textOf(verse), textOf(reference), more]).toEqual([`${IKHLAS[3]}\u00A0﴿٤﴾`, "(QS\u00A0Al-Ikhlas:\u00A04)", []]);
    expect(list(say("Tidak ada ayat"), { commentary: NO_COMMENTARY })).toHaveLength(1);
  });

  test("has another language after each paragraph, and verses keep the translation they have", () => {
    const second = ["Knowledge is light.", "Say He is One.", "Seek it."].flatMap((text, i) => later(say(text, { lang: "en" }), i * 10));
    const both = list([...starts(say("Ilmu itu cahaya.")), ...later(ayah(1), 10), ...later(starts(say("Carilah ia.")), 20)], { second });
    expect(both.map(({ style }) => style)).toEqual([undefined, "Translation", "Ayah", "Meaning", undefined, "Translation", "Note"]);
    expect(both.map(textOf)).toEqual(["Ilmu itu cahaya.", "Knowledge is light.", `${IKHLAS[0]}\u00A0﴿١﴾`, "Katakanlah (QS\u00A0Al-Ikhlas:\u00A01)", "Carilah ia.", "Seek it.", "Kemenag"]);
    // Both are on the same page.
    expect(both[0].goesOn).toBe(true);
  });

  test("writes Uthmani verses and pause marks for the Mushaf of Madinah font", () => {
    const words = ayah(1).map((w, i) => ({ ...w, written: ["قُلْ", "هُوَ", "ٱللَّهُ", "أَحَدٌ\u00A0ۛ"][i] }));
    const options = { ...CUE_DEFAULTS, quranText: "uthmani" as const, pauseMarks: true };
    const [verse] = list(words, { options });
    expect(textOf(verse)).toBe("قُلۡ هُوَ ٱللَّهُ أَحَدٌۛ\u00A0\u06DD١");
    const xml = partsOfDocx(manuscript(content(words, { options })), "id", "Kajian", new Date("2027-01-01T08:00:00.123Z"), HAFS_FONT);
    expect(xml["word/styles.xml"]).toContain('w:ascii="KFGQPC Hafs V3"');
    expect(xml["word/fontTable.xml"]).toContain('w:name="KFGQPC Hafs V3"');
  });

  test("writes IndoPak verses for LPMQ Isep Misbah", () => {
    const words = ayah(1).map((w, i) => ({ ...w, written: ["قُلْ", "هُوَ", "اللّٰهُ", "اَحَدٌ"][i] }));
    const options = { ...CUE_DEFAULTS, quranText: "indopak" as const };
    const [verse] = list(words, { options });
    expect(textOf(verse)).toBe("قُلْ هُوَ اللّٰهُ اَحَدٌ\u00A0١");
    const xml = partsOfDocx(manuscript(content(words, { options })), "id", "Kajian", new Date("2027-01-01T08:00:00.123Z"), MISBAH_FONT);
    expect(xml["word/styles.xml"]).toContain('w:ascii="LPMQ Isep Misbah"');
    expect(xml["word/fontTable.xml"]).toContain('w:name="LPMQ Isep Misbah"');
  });

  test("includes both main and secondary Quran translations when both are enabled", () => {
    const dual: Commentary = {
      lang: "id",
      secondLang: "en",
      translated: true,
      facts: new Map([["112:1", { words: IKHLAS[0].split(" "), letters: lengthOf(IKHLAS[0].replaceAll(" ", "")), meaning: { id: MEANINGS[0], en: "Say, He is Allah, One" } }]]),
    };
    const paragraphs = list(ayah(1), { commentary: dual });
    expect(paragraphs.map(({ style, goesOn }) => [style, goesOn])).toEqual([
      ["Ayah", true],
      ["Meaning", true],
      ["SecondMeaning", undefined],
      ["Note", undefined],
    ]);
    expect(paragraphs.map(textOf)).toEqual([`${IKHLAS[0]}\u00A0﴿١﴾`, `${MEANINGS[0]} (QS\u00A0Al-Ikhlas:\u00A01)`, "Say, He is Allah, One", "Kemenag"]);
    expect(paragraphs[2].runs[0].lang).toBe("en");
    const xml = partsOfDocx(manuscript(content(ayah(1), { commentary: dual })), "id", "Kajian", new Date("2027-01-01T08:00:00.123Z"));
    expect(xml["word/styles.xml"]).toContain('w:styleId="SecondMeaning"');
    expect(xml["word/document.xml"]).toContain('w:val="SecondMeaning"');
  });
});

describe("the document of a recitation", () => {
  const basmalah = starts(say("بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ", { quran: "112:0" }));

  test("has headings, and each verse with its number and meaning", () => {
    const words = [...starts(say("أعوذ بالله")), ...basmalah, ...[1, 2, 3, 4].flatMap(ayah), ...starts(say("الْحَمْدُ لِلَّهِ رَبِّ الْعَالَمِينَ", { quran: "1:2" }))];
    const recited = list(words, { recited: true });
    expect(recited.map(({ style }) => style)).toEqual(["Heading1", undefined, "Ayah", ...Array(4).fill(["Ayah", "Meaning"]).flat(), "Heading1", "Ayah", "Note"]);
    const texts = recited.map(textOf);
    expect(texts.slice(0, 5)).toEqual(["Al-Ikhlas", "أعوذ بالله", "بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ", `${IKHLAS[0]}\u00A0﴿١﴾`, MEANINGS[0]]);
    expect(texts.at(-3)).toBe("Al-Fatihah 2");
    // Nothing follows a verse whose meaning isn't known.
    expect(recited.at(-2)?.goesOn).toBeUndefined();
    // The basmalah and a verse are on the same page as what belongs to them.
    expect(recited.slice(1, 5).map(({ goesOn }) => goesOn)).toEqual([undefined, true, true, undefined]);
  });

  test("leaves out what was said again within a verse", () => {
    const [first, second, ...rest] = ayah(1);
    const [, verse] = list([first, second, { ...first, again: true }, { ...second, again: true }, ...rest], { recited: true });
    expect(textOf(verse)).toBe(`${IKHLAS[0]}\u00A0﴿١﴾`);
  });
});

describe("the parts of a document", () => {
  const parts = (words: Word[], title = "Kajian", second?: Word[]) => partsOfDocx(manuscript(content(words, { title, second })), "id", title, new Date("2027-01-01T08:00:00.123Z"));

  test("say which way a paragraph and a phrase read, and what isn't in the main language", () => {
    const xml = parts([...say("Lihat القرآن"), ...say("please", { lang: "en" }), ...ayah(2)])["word/document.xml"];
    expect(xml).toContain('<w:p><w:pPr><w:pStyle w:val="Title"/></w:pPr><w:r><w:t xml:space="preserve">Kajian</w:t></w:r></w:p>');
    expect(xml).toContain('<w:r><w:rPr><w:rStyle w:val="Arabic"/><w:rtl/></w:rPr><w:t xml:space="preserve">القرآن</w:t></w:r><w:r><w:rPr><w:lang w:val="en-US"/></w:rPr><w:t xml:space="preserve"> please</w:t></w:r>');
    expect(xml).toContain('<w:pPr><w:pStyle w:val="Ayah"/><w:keepNext/><w:bidi/></w:pPr><w:r><w:rPr><w:rStyle w:val="Quran"/><w:rtl/></w:rPr>');
  });

  test("keep the size that an Arabic title has", () => {
    expect(parts([], "شرح")["word/document.xml"]).toContain('<w:pPr><w:pStyle w:val="Title"/><w:bidi/></w:pPr><w:r><w:rPr><w:rtl/></w:rPr>');
  });

  test("hold any text, and each style that is used", () => {
    const all = parts([...say("a<b>&c \u0000\uD800x القرآن"), ...later(ayah(1), 10)], 'Q&A <"1">', say("the same", { lang: "en" }));
    expect(all["word/document.xml"]).toContain("a&lt;b&gt;&amp;c x <");
    expect(all["docProps/core.xml"]).toContain('<dc:title>Q&amp;A &lt;"1"&gt;</dc:title>');
    expect(all["docProps/core.xml"]).toContain(">2027-01-01T08:00:00Z<");
    const used = new Set(Object.values(all).flatMap((xml) => [...xml.matchAll(/<w:[pr]Style w:val="(\w+)"/g)].map(([, name]) => name)));
    for (const name of used) expect(all["word/styles.xml"]).toContain(`w:styleId="${name}"`);
    expect([...used].sort()).toEqual(["Arabic", "Ayah", "Footer", "Meaning", "Note", "Quran", "Title", "Translation"]);
    // Every part is named, and everything that is named is there.
    const named = [...all["[Content_Types].xml"].matchAll(/PartName="\/([^"]+)"/g)].map(([, name]) => name);
    expect(named.sort()).toEqual(Object.keys(all).filter((name) => name.endsWith(".xml") && !name.startsWith("[")).sort());
    for (const [, target] of all["word/_rels/document.xml.rels"].matchAll(/Target="([^"]+)"/g)) expect(all[`word/${target}`]).toBeDefined();
  });
});

test("a passage goes on over a verse that is said again, and ends where verses are left out", () => {
  const verses = (...list: [surah: number, ayah: number][]) => rowsOf(list.flatMap(([surah, n], i) => starts(say(`قل${i} هو${i} الله${i}`, { quran: `${surah}:${n}` }))));
  const found = (rows: ReturnType<typeof verses>) => passagesOf(rows).map(({ surah, ayah, last, first }) => [surah, ayah, last, rows.indexOf(first)]);
  expect(found(verses([2, 1], [2, 2], [2, 1], [2, 2], [2, 3], [2, 6], [3, 0], [3, 1]))).toEqual([
    [2, 1, 3, 0],
    [2, 6, 6, 5],
    [3, 1, 1, 6],
  ]);
  expect(found(verses([2, 0]))).toEqual([]);
});
