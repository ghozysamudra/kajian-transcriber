import { ayahsIn, type Commentary, withAyahs } from "../pipeline/ayahs.ts";
import type { CueOptions } from "../pipeline/cues.ts";
import { secondsIn } from "../pipeline/pairs.ts";
import { asWritten, heldInPlace, isInArabic, isReference, readsRightToLeft } from "../pipeline/text.ts";
import type { Lang, Word } from "../pipeline/types.ts";
import { citationLang } from "../quran/quote.ts";
import { passageName, passagesOf, rowsOf } from "../quran/rows.ts";
import { citation } from "../quran/surahs.ts";
import { type Font, QURAN_FONT, quranFont, SPARE_FONT, writtenIn } from "../style/fonts.ts";
import { zip } from "./zip.ts";

// The transcript as a Word document, which Google Docs, Pages and LibreOffice open as well. Its looks are in styles, so that
// all verses, for example, can be changed there at once.

/** Some text in one language and one font. */
interface Run {
  text: string;
  lang: Lang;
  rtl: boolean;
  /** Belongs to a verse of the Qur'an. */
  quran: boolean;
}

export interface Paragraph {
  style?: "Title" | "Heading1" | "Ayah" | "Meaning" | "SecondMeaning" | "Translation" | "Note";
  /** It reads from right to left. */
  rtl: boolean;
  runs: Run[];
  /** It's never the last one on a page: the next one belongs to it. */
  goesOn?: boolean;
}

// What it says

const latinOf = ({ lang }: { lang: Lang }): Lang => (lang === "en" ? "en" : "id");

const lookOf = (w: Word): Omit<Run, "text"> => {
  const rtl = isInArabic(w);
  return { lang: rtl ? "ar" : latinOf(w), rtl, quran: rtl && w.quran !== undefined };
};

const isSameLook = (a: Omit<Run, "text">, b: Omit<Run, "text">) => a.lang === b.lang && a.rtl === b.rtl && a.quran === b.quran;

/** What stands around a Latin phrase: in a line that reads from right to left, that is a part of the line. */
const AROUND = /^([^\p{L}\p{N}]*)(.*?)([^\p{L}\p{N}]*)$/su;

function runsOf(words: Word[], rtl: boolean): Run[] {
  const runs: Run[] = [];
  const add = (text: string, look: Omit<Run, "text">) => {
    const last = runs.at(-1);
    if (last && isSameLook(last, look)) last.text += text;
    else runs.push({ text, ...look });
  };
  words.forEach((w, i) => {
    const look = lookOf(w);
    if (i > 0) {
      // Where the direction changes, the space belongs to the text that reads as the paragraph does.
      const before = lookOf(words[i - 1]);
      add(" ", look.rtl === rtl ? look : before);
    }
    add(w.text, look);
  });
  return runs.flatMap((run) => {
    if (run.rtl === rtl) return [run];
    if (run.rtl) return [{ ...run, text: heldInPlace(run.text) }];
    const [, before, phrase, after] = AROUND.exec(run.text) as RegExpExecArray;
    const arabic = { lang: "ar", rtl: true, quran: false } as const;
    return [{ text: before, ...arabic }, { ...run, text: phrase }, { text: after, ...arabic }].filter(({ text }) => text);
  });
}

function spoken(words: Word[]): Paragraph {
  const rtl = readsRightToLeft(words);
  return { rtl, runs: runsOf(asWritten(words), rtl) };
}

const plainly = (style: Paragraph["style"], text: string, lang: Lang): Paragraph => {
  const rtl = readsRightToLeft([{ text }]);
  return { style, rtl, runs: [{ text, lang: rtl ? "ar" : lang, rtl, quran: false }] };
};

interface Content {
  title: string;
  words: Word[];
  /** The same in another language, which follows each paragraph. */
  second?: Word[];
  options: CueOptions;
  commentary: Commentary;
  /** Verses follow each other, rather than being quoted here and there. */
  recited: boolean;
  /** Whose translation of the verses it is. That has to be said where it is shown. */
  credit: string;
}

/**
 * What the document says, from top to bottom. A verse stands on its own, as it does in the subtitles, with the same number,
 * translation and reference; only that in a recitation, headings say which surah it is.
 */
export function manuscript({ title, words: heard, second = [], options, commentary, recited, credit }: Content): Paragraph[] {
  const words = heard.filter((w) => !w.again);
  const main = citationLang(words, commentary.lang);
  const list = [plainly("Title", title, main)];
  const rows = rowsOf(words);
  const others = secondsIn(words, rows, second);
  const headings = new Map((recited ? passagesOf(rows) : []).map((passage) => [passage.first, passageName(passage)]));
  const ayahs = ayahsIn(words);
  const alone = ayahs.map(({ from, to }) => ({ from, to, start: words[from].start, end: words[to - 1].end }));
  // References are added here, as a surah is in the heading already.
  const verses = withAyahs(words, alone, ayahs, { ...options, references: false }, commentary).map(({ verse }) => verse);
  const isTranslated = verses.some((verse) => verse?.below || verse?.secondMeaning);
  rows.forEach((row, i) => {
    const heading = headings.get(row);
    if (heading) list.push(plainly("Heading1", heading, "id"));
    const { from, to, surah, ayah } = row;
    const said = words.slice(from, to);
    const verse = surah ? verses.shift() : undefined;
    if (!surah || !verse) {
      const other = others[i];
      list.push({ ...spoken(said), ...(other && { goesOn: true }) });
      if (other) list.push({ ...spoken(other.words), style: "Translation" });
      return;
    }
    const reference = !options.references ? said.find(isReference)?.text : ayah && !recited ? citation({ surah, ayah, last: ayah }, verse.lang) : undefined;
    const below = [verse.below, reference].filter(Boolean).join(" ");
    const secondMeaning = verse.secondMeaning ?? "";
    const text = asWritten(said.filter((w) => !isReference(w))).map((w) => w.text).join(" ");
    // The number never starts a line.
    const numbered = [text, ...verse.numbers.map((number) => number.text)].join("\u00A0");
    // A basmalah in front of a surah belongs to the verse after it.
    const goesOn = below !== "" || secondMeaning !== "" || ayah === 0;
    list.push({ style: "Ayah", rtl: true, runs: [{ text: numbered, lang: "ar", rtl: true, quran: true }], ...(goesOn && { goesOn }) });
    if (below) list.push({ ...plainly("Meaning", below, verse.lang), ...(secondMeaning && { goesOn: true }) });
    if (secondMeaning) list.push(plainly("SecondMeaning", secondMeaning, verse.secondLang ?? (verse.lang === "id" ? "en" : "id")));
  });
  if (isTranslated) list.push(plainly("Note", credit, main));
  const font = quranFont(options);
  return list.map((paragraph) => ({ ...paragraph, runs: paragraph.runs.map((run) => (run.quran ? { ...run, text: writtenIn(font, run.text) } : run)) }));
}

// How it's written down

const TAGS: Record<Lang, string> = { id: "id-ID", en: "en-US", ar: "ar-SA" };
const MAIN = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const PACKAGE = "http://schemas.openxmlformats.org/package/2006";
const DOCUMENT = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const TYPE = "application/vnd.openxmlformats-officedocument.wordprocessingml";

/** A text in XML, without the control characters that can't be in there. */
const escaped = (text: string) =>
  text
    .replace(/[^\t\n\r\u{20}-\u{D7FF}\u{E000}-\u{FFFD}\u{10000}-\u{10FFFF}]/gu, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");

const xml = (content: string) => `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n${content}`;

function runXml({ text, lang, rtl, quran }: Run, main: Lang, isPlain: boolean): string {
  const letters = quran ? "Quran" : isPlain ? "Arabic" : "";
  const look = rtl ? `${letters && `<w:rStyle w:val="${letters}"/>`}<w:rtl/>` : lang === main ? "" : `<w:lang w:val="${TAGS[lang]}"/>`;
  return `<w:r>${look && `<w:rPr>${look}</w:rPr>`}<w:t xml:space="preserve">${escaped(text)}</w:t></w:r>`;
}

function paragraphXml({ style, rtl, runs, goesOn }: Paragraph, main: Lang): string {
  const look = `${style ? `<w:pStyle w:val="${style}"/>` : ""}${goesOn ? "<w:keepNext/>" : ""}${rtl ? "<w:bidi/>" : ""}`;
  return `<w:p>${look && `<w:pPr>${look}</w:pPr>`}${runs.map((run) => runXml(run, main, !style || style === "Translation")).join("")}</w:p>`;
}

/** Sizes are in half points; the second one is that of Arabic letters, which look smaller. Distances are in twentieths. */
const size = (latin: number, arabic: number) => `<w:sz w:val="${latin * 2}"/><w:szCs w:val="${arabic * 2}"/>`;
const space = (before: number, after: number, line = 1.15) => `<w:spacing w:before="${before * 20}" w:after="${after * 20}" w:line="${Math.round(line * 240)}" w:lineRule="auto"/>`;
const QUIET = '<w:color w:val="595959"/>';

/** Word takes the last one of these for Arabic letters. Others don't know of it, and take the first one for everything. */
const font = (latin: string, arabic = latin) => `<w:rFonts w:ascii="${latin}" w:eastAsia="${latin}" w:hAnsi="${latin}" w:cs="${arabic}"/>`;

/** A style for paragraphs, either one that Word knows by its name or one of our own. */
const style = (id: string, name: string, isOwn: boolean, paragraph: string, letters: string) =>
  `<w:style w:type="paragraph"${isOwn ? ' w:customStyle="1"' : ""} w:styleId="${id}"><w:name w:val="${name}"/><w:basedOn w:val="Normal"/>${isOwn ? "" : '<w:next w:val="Normal"/>'}<w:qFormat/><w:pPr>${paragraph}</w:pPr><w:rPr>${letters}</w:rPr></w:style>`;

/** A style for a phrase. */
const phraseStyle = (id: string, name: string, letters: string) =>
  `<w:style w:type="character" w:customStyle="1" w:styleId="${id}"><w:name w:val="${name}"/><w:qFormat/><w:rPr>${letters}</w:rPr></w:style>`;

const styles = (main: Lang, quran: Font) =>
  xml(`<w:styles xmlns:w="${MAIN}">
<w:docDefaults>
<w:rPrDefault><w:rPr>${font("Calibri", SPARE_FONT.name)}${size(11, 14)}<w:lang w:val="${TAGS[main]}" w:eastAsia="en-US" w:bidi="ar-SA"/></w:rPr></w:rPrDefault>
<w:pPrDefault><w:pPr>${space(0, 9)}</w:pPr></w:pPrDefault>
</w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>
<w:style w:type="character" w:default="1" w:styleId="DefaultParagraphFont"><w:name w:val="Default Paragraph Font"/><w:uiPriority w:val="1"/><w:semiHidden/><w:unhideWhenUsed/></w:style>
${style("Title", "Title", false, `<w:keepNext/>${space(0, 18, 1)}`, `<w:b/><w:bCs/>${size(20, 26)}`)}
${style("Heading1", "heading 1", false, `<w:keepNext/><w:keepLines/>${space(20, 8, 1)}<w:outlineLvl w:val="0"/>`, `<w:b/><w:bCs/>${size(14, 18)}`)}
${style("Ayah", "Quran Verse", true, `<w:bidi/>${space(6, 4)}`, size(26, 26))}
${style("Meaning", "Quran Translation", true, space(0, 14), "")}
${style("SecondMeaning", "Quran Second Translation", true, space(0, 14), `<w:i/>${QUIET}`)}
${style("Translation", "Translation", true, space(0, 14), QUIET)}
${style("Note", "Credit", true, space(18, 0), `${QUIET}${size(9, 12)}`)}
${style("Footer", "footer", false, `${space(0, 0, 1)}<w:jc w:val="center"/>`, `${QUIET}${size(9, 12)}`)}
${phraseStyle("Quran", "Quran Text", font(quran.name))}
${phraseStyle("Arabic", "Arabic Text", `${font(SPARE_FONT.name)}${size(14, 14)}`)}
</w:styles>`);

/** What takes the place of a font that isn't there. */
const fonts = (quran: Font) =>
  xml(
    `<w:fonts xmlns:w="${MAIN}">${[quran, SPARE_FONT]
      .map(({ name }) => `<w:font w:name="${name}"><w:altName w:val="Traditional Arabic"/><w:charset w:val="B2"/><w:family w:val="auto"/><w:pitch w:val="variable"/></w:font>`)
      .join("")}</w:fonts>`,
  );

const related = (list: [kind: string, target: string][]) =>
  xml(
    `<Relationships xmlns="${PACKAGE}/relationships">${list
      .map(([kind, target], i) => `<Relationship Id="rId${i + 1}" Type="${kind.includes("/") ? kind : `${DOCUMENT}/${kind}`}" Target="${target}"/>`)
      .join("")}</Relationships>`,
  );

/** The parts of a document, by their names in the archive. */
export function partsOfDocx(list: Paragraph[], main: Lang, title: string, now: Date, quran = QURAN_FONT): Record<string, string> {
  const time = `${now.toISOString().slice(0, 19)}Z`;
  const body = list.map((paragraph) => paragraphXml(paragraph, main)).join("\n");
  return {
    "[Content_Types].xml": xml(
      `<Types xmlns="${PACKAGE}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${[
        ["word/document", `${TYPE}.document.main+xml`],
        ["word/styles", `${TYPE}.styles+xml`],
        ["word/settings", `${TYPE}.settings+xml`],
        ["word/fontTable", `${TYPE}.fontTable+xml`],
        ["word/footer1", `${TYPE}.footer+xml`],
        ["docProps/core", "application/vnd.openxmlformats-package.core-properties+xml"],
      ]
        .map(([part, type]) => `<Override PartName="/${part}.xml" ContentType="${type}"/>`)
        .join("")}</Types>`,
    ),
    "_rels/.rels": related([
      ["officeDocument", "word/document.xml"],
      [`${PACKAGE}/relationships/metadata/core-properties`, "docProps/core.xml"],
    ]),
    "word/document.xml": xml(
      `<w:document xmlns:w="${MAIN}" xmlns:r="${DOCUMENT}"><w:body>\n${body}\n<w:sectPr><w:footerReference w:type="default" r:id="rId4"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`,
    ),
    "word/_rels/document.xml.rels": related([
      ["styles", "styles.xml"],
      ["settings", "settings.xml"],
      ["fontTable", "fontTable.xml"],
      ["footer", "footer1.xml"],
    ]),
    "word/styles.xml": styles(main, quran),
    // Without the version it is made for, Word would open it in compatibility mode.
    "word/settings.xml": xml(
      `<w:settings xmlns:w="${MAIN}"><w:defaultTabStop w:val="720"/><w:compat><w:compatSetting w:name="compatibilityMode" w:uri="http://schemas.microsoft.com/office/word" w:val="15"/></w:compat><w:themeFontLang w:val="${TAGS[main]}" w:bidi="ar-SA"/></w:settings>`,
    ),
    "word/fontTable.xml": fonts(quran),
    "word/footer1.xml": xml(
      `<w:ftr xmlns:w="${MAIN}"><w:p><w:pPr><w:pStyle w:val="Footer"/></w:pPr><w:fldSimple w:instr=" PAGE "><w:r><w:t>1</w:t></w:r></w:fldSimple></w:p></w:ftr>`,
    ),
    "docProps/core.xml": xml(
      `<cp:coreProperties xmlns:cp="${PACKAGE}/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${escaped(title)}</dc:title><dc:language>${TAGS[main]}</dc:language><dcterms:created xsi:type="dcterms:W3CDTF">${time}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${time}</dcterms:modified></cp:coreProperties>`,
    ),
  };
}

export function toDocx(content: Content): Promise<Blob> {
  const main = citationLang(content.words, content.commentary.lang);
  return zip(partsOfDocx(manuscript(content), main, content.title, new Date(), quranFont(content.options)), `${TYPE}.document`);
}
