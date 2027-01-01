import { ARABIC_FUNCTION_WORDS, KAJIAN_WORDS, KAJIAN_WORDS_IN_ENGLISH, SURAHS } from "./kajian-words.ts";
import { endsSentence } from "./text.ts";
import type { Lang } from "./types.ts";

// Which language is a Latin-script word written by the Indonesian or the English model? The Indonesian model writes
// down everything it hears in Latin letters, Arabic recitation included ("man kharaja fi thalabil ilmin"), so the words
// themselves say when it was listening to another language.

/** "name" is also for English words: like names, they are no sign of Arabic. */
export type Origin = "native" | "neutral" | "name" | "foreign";

/** The Arabic article, as in "At-Targhib". */
const ARTICLE = /^(al|an|ar|ad|adh|adz|as|ash|asy|at|ath|az)-(?=.)/;
/** Words that join two others in phrases that Indonesian has borrowed as a whole: "sunnah wal jamaah". */
const JOINING = /^(wa[lnrstdz]?|fi[lnrstdz]?|bi[lnrstdz]?|li[lnrstdz]?)$/;

const PARTICLES = [/nya$/, /lah$/, /kah$/, /pun$/, /ku$/, /mu$/];
/** One by one, for the shorter one may be the right one: "kesyirikan" is "syirik" with "-an". */
const SUFFIXES = [/kan$/, /an$/, /i$/];
// Prefixes with what the first letter of the base may have been before the nasal took its place.
const PREFIXES: [RegExp, string[]][] = [
  [/^(meng|peng)/, ["", "k"]],
  [/^(meny|peny|ny)/, ["s"]],
  [/^(mem|pem)/, ["", "p"]],
  [/^(men|pen)/, ["", "t"]],
  [/^ng/, ["", "k"]],
  [/^(nge|memper|diper|ber|ter|per|di|ke|se|me|pe|be|te|kau|ku)/, [""]],
];
/** Everyday speech: "disebarin" for "disebarkan", "ngajarin". After other beginnings, -in is an Arabic ending: "ilmin". */
const SPOKEN = /^(di|ng|ny).+in$/;
/** An Arabic case ending that Indonesian doesn't give to borrowed words by itself: "mukminan". */
const CASE = /an$/;

const clean = (text: string) =>
  text
    .toLowerCase()
    .replace(/[‘’`ʼʻ]/g, "'")
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "");

/**
 * Whether a word that the Indonesian model wrote, but that is none, can be Arabic. It spells Arabic without these letters;
 * they are in what it makes of Javanese ("kanggo", "deweke") and of English.
 */
export const canBeArabic = (text: string) => !/[cepv]|ng(?![gkh])/.test(clean(text));

export class Lexicon {
  private readonly id: Set<string>;
  private readonly en: Set<string>;

  /** Word lists, one word per line: words more typical of Indonesian, and of English. */
  constructor(id: string, en: string) {
    this.id = new Set(id.split("\n"));
    this.en = new Set(en.split("\n"));
  }

  private indonesian(w: string, depth = 0): boolean {
    if (this.id.has(w) || KAJIAN_WORDS.has(w)) return true;
    if (w.length < 5 || depth > 3) return false;
    for (const end of depth === 0 ? [...PARTICLES, ...SUFFIXES] : SUFFIXES) {
      const base = w.replace(end, "");
      if (base !== w && base.length > 2 && this.indonesian(base, depth + 1)) return true;
    }
    if (depth === 0 && SPOKEN.test(w) && this.indonesian(w.slice(0, -2), 1)) return true;
    for (const [prefix, restored] of PREFIXES) {
      const base = w.replace(prefix, "");
      if (base !== w && restored.some((r) => (r + base).length > 2 && this.indonesian(r + base, depth + 1))) return true;
    }
    return false;
  }

  /** Which language each word of a text comes from. */
  origins(words: { text: string }[], lang: Exclude<Lang, "ar">): Origin[] {
    const each = words.map((w, i) => this.origin(w.text, lang, i === 0 || endsSentence(words[i - 1].text)));
    const borrowed = (i: number) => each[i - 1] === "neutral" && each[i + 1] === "neutral" && JOINING.test(clean(words[i].text));
    return each.map((origin, i) => (origin === "foreign" && borrowed(i) ? "neutral" : origin));
  }

  /** Whether `text`, as written by the model of `lang`, is a word of that language. */
  origin(text: string, lang: Exclude<Lang, "ar">, sentenceStart = false): Origin {
    const w = clean(text);
    if (!w || /^[\d.,:%/-]+$/.test(w)) return "neutral";
    const capital = /^\p{Lu}/u.test(text.replace(/^[^\p{L}]+/u, ""));
    if (ARTICLE.test(w)) {
      const noun = w.replace(ARTICLE, "");
      if ((capital && SURAHS.has(noun)) || this.origin(noun, lang, true) !== "foreign") return "neutral";
      return /-\p{Lu}/u.test(text) && !sentenceStart ? "name" : "foreign";
    }
    const parts = w.split("-").filter(Boolean);
    if (parts.length > 1) {
      const each = parts.map((p) => this.origin(p, lang, true));
      return each.includes("native") ? "native" : each.includes("foreign") ? "foreign" : "neutral";
    }
    // "Ya" is Indonesian for "yes" and Arabic for "O": "ya ayyuhalladzina".
    if (KAJIAN_WORDS.has(w) || w === "ya" || (lang === "en" && KAJIAN_WORDS_IN_ENGLISH.has(w))) return "neutral";
    // Abbreviations are written in capitals: "WA" is WhatsApp, and not the Arabic "and".
    if (/^\p{Lu}{2,}$/u.test(text.replace(/[^\p{L}\p{N}]/gu, ""))) return "native";
    if (lang === "id" && !this.id.has(w) && CASE.test(w) && KAJIAN_WORDS.has(w.replace(CASE, ""))) return "foreign";
    if (ARABIC_FUNCTION_WORDS.has(w)) return lang === "en" && this.en.has(w) ? "native" : "foreign";
    if (lang === "id" ? this.indonesian(w) : this.en.has(w)) return "native";
    if (lang === "id" && w.length > 4 && this.en.has(w)) return "name";
    // Names are written with a capital inside a sentence; phrases in another language are not.
    return capital && !sentenceStart ? "name" : "foreign";
  }
}
