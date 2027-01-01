import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { toSrt, toText, toVtt, timecode } from "../export/plain.ts";
import { combine } from "./combine.ts";
import { buildCues, CUE_DEFAULTS, type CueOptions, cueAt, cueLines } from "./cues.ts";
import { languageTrack } from "./fuse.ts";
import { Lexicon } from "./lexicon.ts";
import { pickWords } from "./pick.ts";
import { markParagraphs, polish } from "./polish.ts";
import { retime } from "./retime.ts";
import { doubtfulStretches, mergeSecondLook, SPEECH_STEP, withoutMadeUp } from "./second-look.ts";
import { replaced, search } from "./search.ts";
import { consonants, echoPairs, echoes } from "./sound.ts";
import { lineText, readsRightToLeft, withPunctuationOf } from "./text.ts";
import type { HypWord, Lang, Span, Stretch, Word } from "./types.ts";

const read = (lang: string) => readFileSync(new URL(`./words.${lang}.txt`, import.meta.url), "utf8");
const lexicon = new Lexicon(read("id"), read("en"));

/** "0.5 satu dua | tiga": words of 0.4 s from 0.5 s on; "|" is a pause of one second. */
function say(text: string, lang: Lang = "id", conf = -0.05): Word[] {
  const [first, ...rest] = text.split(" ");
  let at = Number(first);
  const words: Word[] = [];
  for (const t of rest) {
    if (t === "|") at += 1;
    else {
      words.push({ text: t, start: at, end: at + 0.35, lang, conf });
      at += 0.4;
    }
  }
  return words;
}
const hyp = (text: string, conf = -0.05): HypWord[] => say(text, "id", conf).map(({ lang: _, ...w }) => w);
const texts = (words: { text: string }[]) => words.map((w) => w.text).join(" ");

describe("which language a word belongs to", () => {
  test.each([
    ["mengamalkannya", "native"],
    ["dikumandangkan", "native"],
    ["Orang-orang", "native"],
    ["Rasulullah", "neutral"],
    ["shalat", "neutral"],
    ["27", "neutral"],
    ["kharaja", "foreign"],
    ["fahuwa", "foreign"],
    ["combines", "name"],
    ["berjamaah", "native"],
    ["kusambung", "native"],
    ["At-Tirmidzi", "neutral"],
    ["Al-Jumu'ah", "neutral"],
    ["al-maharima", "foreign"],
    ["mukminan", "foreign"],
    ["Ya", "neutral"],
    ["kutiba", "foreign"],
  ])("Indonesian model: %s is %s", (word, origin) => expect(lexicon.origin(word, "id")).toBe(origin));

  test("capitalised unknown words are names, except at the start of a sentence", () => {
    expect(lexicon.origin("Tirmizhoy", "id")).toBe("name");
    expect(lexicon.origin("Tirmizhoy", "id", true)).toBe("foreign");
    // The article does not make a name Arabic speech, but words that are recited are written small.
    expect(lexicon.origin("al-Barbahari,", "id")).toBe("name");
    expect(lexicon.origin("al-barbahari", "id")).toBe("foreign");
  });

  test("borrowed words are the same in English, some with other spellings", () => {
    expect(["hadith,", "inshallah", "dua"].map((w) => lexicon.origin(w, "en"))).toEqual(["neutral", "neutral", "neutral"]);
    expect(lexicon.origin("dua", "id")).toBe("native");
  });

  test("words that join two borrowed ones are borrowed with them", () => {
    const origins = (text: string) => lexicon.origins(text.split(" ").map((t) => ({ text: t })), "id");
    expect(origins("ahli sunnah wal jamaah itu")).toEqual(["native", "neutral", "neutral", "neutral", "native"]);
    expect(origins("rukunin wal iman")[1]).toBe("foreign");
  });
});

describe("combining the three models", () => {
  test("an Arabic phrase the Indonesian model spelled in Latin letters is taken from the Arabic model", () => {
    const h = {
      id: hyp("0 kita isi dengan man kharaja fi thalabil ilmi siapa yang keluar rumah"),
      ar: hyp("1.2 من خرج في طلب العلم", -0.03),
      en: [],
    };
    const words = pickWords(h, languageTrack(h, lexicon, 0, 6), lexicon);
    expect(texts(words)).toBe("kita isi dengan من خرج في طلب العلم siapa yang keluar rumah");
    expect(new Set(words.filter((w) => w.lang === "ar").map((w) => w.text)).size).toBe(5);
  });

  test("a quote that both models heard is Arabic, even if the Arabic model is not certain of it", () => {
    const h = {
      id: hyp("0 tidak ada naungan illa zilluhu selain naungan-Nya", -0.01),
      ar: [...hyp("0 تعدى نوما", -0.5), ...hyp("1.2 إلا ظله", -0.3), ...hyp("2 سلاي نومني", -0.5)],
      en: [],
    };
    expect(texts(pickWords(h, languageTrack(h, lexicon, 0, 3), lexicon))).toBe("tidak ada naungan إلا ظله selain naungan-Nya");
  });

  test("Indonesian that the Arabic model spelled in its letters stays Indonesian", () => {
    const h = {
      id: hyp("0 kita dikenalkan pada definisi iman an tu'mina billah", -0.07),
      ar: [...hyp("0 كتابك قد", -0.6), ...hyp("1.2 دفني سي", -0.3), ...hyp("1.7 إيمان أن تؤمن بالله", -0.01)],
      en: [],
    };
    expect(texts(pickWords(h, languageTrack(h, lexicon, 0, 3.2), lexicon))).toMatch(/^kita dikenalkan pada definisi \S+ أن تؤمن بالله$/);
  });

  test("a word that a model stretches over speech it does not follow is no longer than usual", () => {
    const h = {
      id: hyp("1.5 pemberitahuan reguler di metro hanya menggunakan bahasa", -0.1),
      ar: [],
      en: [...hyp("0 they can", -0.01), { text: "fly.", start: 0.8, end: 6, conf: -0.01 }],
    };
    expect(texts(pickWords(h, languageTrack(h, lexicon, 0, 6), lexicon))).toBe(
      "they can fly. pemberitahuan reguler di metro hanya menggunakan bahasa",
    );
  });

  test("words are not lost because the model of their language wrote nothing", () => {
    const h = { id: hyp("0 karena kullu nafsin dzaiqatul maut semua akan mati", -0.02), ar: hyp("1.6 الموت", -0.2), en: [] };
    expect(texts(pickWords(h, languageTrack(h, lexicon, 0, 3.2), lexicon))).toContain("karena kullu nafsin dzaiqatul");

    const amin = { id: hyp("0 Subhanahu wa Ta'ala | Amin", -0.01), ar: [...hyp("0 سبحانه وتعالى.", 0), ...hyp("2.8 يا رب العالمين", 0)] };
    expect(texts(pickWords(amin, [{ lang: "ar", start: 0, end: 5 }], lexicon))).toBe("سبحانه وتعالى. Amin يا رب العالمين");
  });

  test("one Indonesian word the word list does not know is no Arabic quote", () => {
    const h = { id: hyp("0 lalu saya bawakan satu drigen air untuk dia"), ar: hyp("1.6 دريجن", -0.3), en: [] };
    expect(languageTrack(h, lexicon, 0, 3.4).map((s) => s.lang)).toEqual(["id"]);
  });

  test("a word that both models wrote where they take turns is there once", () => {
    const h = {
      id: hyp("0 innaka antal 'alimul hakim wahai Tuhanku"),
      ar: [...hyp("0 إنك أنت العليم", -0.01), { text: "الحكيم", start: 1.05, end: 1.3, conf: -0.01 }],
    };
    const spans = [
      { lang: "ar", start: 0, end: 1.3 },
      { lang: "id", start: 1.3, end: 3 },
    ] as const;
    expect(texts(pickWords(h, [...spans], lexicon))).toBe("إنك أنت العليم الحكيم wahai Tuhanku");

    const part = { id: hyp("0 baru sekadar khair"), ar: [{ text: "دار", start: 0.65, end: 0.8, conf: -0.3 }, ...hyp("0.8 خير", -0.02)] };
    const change = [
      { lang: "id", start: 0, end: 0.7 },
      { lang: "ar", start: 0.7, end: 2 },
    ] as const;
    expect(texts(pickWords(part, [...change], lexicon))).toBe("baru sekadar خير");
  });

  test("an unsure Arabic model does not get to rewrite Indonesian", () => {
    const h = { id: hyp("0 siapa yang keluar rumah untuk menuntut ilmu"), ar: hyp("0 سيا بيانغ كلوار", -0.9), en: [] };
    expect(languageTrack(h, lexicon, 0, 3).map((s) => s.lang)).toEqual(["id"]);
  });

  test("works with one language only", () => {
    const h = { ar: hyp("0 الحمد لله") };
    expect(texts(pickWords(h, languageTrack(h, lexicon, 0, 1), lexicon))).toBe("الحمد لله");
  });

  test("speech nobody wrote down gets a second look, and what comes back fills the hole", () => {
    const h = { id: [...hyp("0 yang mendirikan basis perdagangan"), ...hyp("4 di sana kita akan")], ar: [], en: [] };
    const speech = new Float32Array(Math.ceil(5.6 / SPEECH_STEP)).fill(0.9);
    const spans = languageTrack(h, lexicon, 0, 5.6);
    const stretches = doubtfulStretches(h, spans, speech, lexicon, 0, 5.6);
    expect(stretches).toHaveLength(1);
    expect(stretches[0].start).toBeGreaterThan(1.5);
    expect(stretches[0].end).toBeLessThanOrEqual(4);

    const words = { id: hyp("2.3 Terima kasih.", -2.5), ar: [], en: hyp("2.3 obtain the simplest number", -0.2) };
    const merged = mergeSecondLook(h, [{ stretch: stretches[0], words }], lexicon);
    expect(texts(pickWords(merged, languageTrack(merged, lexicon, 0, 5.6), lexicon))).toBe(
      "yang mendirikan basis perdagangan obtain the simplest number di sana kita akan",
    );
  });

  test("a second look adds to what was heard within the sentence, but does not replace it", () => {
    const again = (first: HypWord[], second: HypWord[], lang: Lang = "ar") =>
      texts(mergeSecondLook({ [lang]: first }, [{ stretch: { start: 1, end: 2.6 }, words: { [lang]: second } }], lexicon)[lang] ?? []);
    const verse = [...hyp("0 الله", -0.01), ...hyp("1.2 لا", -0.4), ...hyp("2.8 إله إلا هو", -0.01)];
    expect(again(verse, hyp("1.1 أولئك.", -0.1))).toBe("الله لا إله إلا هو");
    expect(again(verse, hyp("1.1 لا ريب", -0.1))).toBe("الله لا ريب إله إلا هو");
    // The same sounds are the same word, spelled better.
    expect(again(hyp("1.2 خطم", -0.9), hyp("1.2 ختم", -0.3))).toBe("ختم");
    expect(again(hyp("1.2 Witingless,", -1.4), hyp("1.2 Waiting list", -0.1), "id")).toBe("Waiting list");
    // The cut left the beginning of the next word in the stretch.
    const held = [...hyp("0.2 تفرون منه", -0.01), ...hyp("2.8 فإنه ملاقيكم", -0.01)];
    expect(again(held, hyp("2.4 فإن", -0.1))).toBe("تفرون منه فإنه ملاقيكم");
    expect(again(held, hyp("2.2 ثم", -0.1))).toBe("تفرون منه ثم فإنه ملاقيكم");
  });

  test("phrases that the models make up of noise are left out", () => {
    const thanks = [...hyp("5 Terima", -3.4), ...hyp("5.1 kasih.", 0)];
    expect(texts(withoutMadeUp([...hyp("0 insyaallah."), ...thanks]))).toBe("insyaallah.");
    expect(texts(withoutMadeUp(hyp("0 Terima kasih perhatian Bapak Ibu.", 0)))).toBe("Terima kasih perhatian Bapak Ibu.");
    const sentence = [...hyp("0 you want to know"), ...hyp("1.6 what", -2.9), ...hyp("2 you're going to get")];
    expect(texts(withoutMadeUp(sentence))).toBe("you want to know what you're going to get");

    const stretch = { start: 1, end: 2 };
    const merged = mergeSecondLook(
      { id: hyp("3 kasih sayang"), en: hyp("2.2 you know") },
      [{ stretch, words: { id: hyp("1.1 Terima kasih.", -0.1), en: hyp("1.1 What's that?", -0.3) } }],
      lexicon,
    );
    expect([texts(merged.id ?? []), texts(merged.en ?? [])]).toEqual(["kasih sayang", "you know"]);
  });

  test("the last word of a verse stays with it, although it is an Indonesian word, too", () => {
    const h = {
      id: [...hyp("0 malikil quddusin azizin hakim.", -0.01), ...hyp("3.5 Apa yang ada di langit", -0.01)],
      ar: hyp("0 الملك القدوس العزيز الحكيم", -0.03),
    };
    const spans: Span[] = [
      { lang: "ar", start: 0, end: 1.2 },
      { lang: "id", start: 1.2, end: 6 },
    ];
    expect(texts(pickWords(h, spans, lexicon))).toBe("الملك القدوس العزيز الحكيم. Apa yang ada di langit");
  });

  test("around a change of language, nothing is there twice, and nothing is lost", () => {
    const at = (text: string, start: number, end: number, conf: number) => ({ text, start, end, conf });
    const h = {
      en: [
        ...[at("but", 0.5, 0.66, -0.02), at("Allah", 0.66, 0.86, -0.03)],
        ...[at("is", 1.94, 2.1, -0.43), at("reminding", 2.1, 2.58, -0.01), at("us", 2.58, 2.74, 0)],
        // The model lost track of the speech after "Allah", so that seems to go on.
        ...[at("Allah.", 5.2, 6.1, -0.01), at("It's", 7.3, 7.5, -0.4)],
      ],
      ar: [
        ...[at("الله", 0.86, 0.9, -0.01), at("سبحانه", 1.18, 1.38, -0.01), at("وتعالى", 1.5, 1.7, 0)],
        ...[at("فالله", 5.24, 5.44, -0.31), at("سبحانه", 5.64, 6.12, -0.04), at("وتعالى،", 6.12, 6.32, 0)],
      ],
      id: [at("Subhanahu", 5.6, 6.1, -0.1), at("wa", 6.1, 6.2, -0.1), at("Ta'ala.", 6.2, 6.4, -0.1)],
    };
    const spans: Span[] = [
      { lang: "en", start: 0, end: 0.86 },
      { lang: "ar", start: 0.86, end: 2.1 },
      { lang: "en", start: 2.1, end: 6.16 },
      { lang: "ar", start: 6.16, end: 6.7 },
      { lang: "en", start: 6.7, end: 8 },
    ];
    expect(texts(pickWords(h, spans, lexicon))).toBe("but الله سبحانه وتعالى is reminding us Allah. سبحانه وتعالى، It's");
  });

  test("a formula that the Indonesian model shortens is written out, and not heard a second time", async () => {
    const short = (text: string, start: number) => ({ text, start, end: start + 0.36, conf: -0.2 });
    const id = [...hyp("0 oleh Nabi kita Muhammad", 0), short("SAW,", 1.6), ...hyp("3.1 dimuliakan Allah", 0), short("SWT", 3.9), ...hyp("4.5 maka", 0)];
    const asked: Stretch[] = [];
    const speech = new Float32Array(Math.ceil(5 / SPEECH_STEP)).fill(0.9);
    const words = await combine({ id, ar: [], en: [] }, { start: 0, end: 5, speech }, lexicon, async (_, stretches) => {
      asked.push(...stretches);
      return stretches.map(() => []);
    });
    expect(texts(words)).toBe("oleh Nabi kita Muhammad sallallahu alaihi wasallam, dimuliakan Allah Subhanahu wa Ta'ala maka");
    expect(asked).toEqual([]);
    words.slice(1).forEach((w, i) => expect(w.start).toBeGreaterThanOrEqual(words[i].end - 1e-6));
  });

  test("a model that wrote the same word a moment later has not missed it", () => {
    const h = {
      id: [...hyp("0 la'allakum tattaqun."), { text: "Allahu", start: 3, end: 3.6, conf: -0.1 }, ...hyp("4.8 la ilaha illa huwa")],
      ar: [...hyp("0 لعلكم تتقون", -0.01), { text: "الله", start: 3.3, end: 3.4, conf: -0.06 }, ...hyp("4.8 لا إله إلا هو", -0.01)],
      en: [],
    };
    expect(texts(pickWords(h, languageTrack(h, lexicon, 0, 7), lexicon))).toBe("لعلكم تتقون الله لا إله إلا هو");
  });

  test("silence gets no second look", () => {
    const h = { id: [...hyp("0 satu dua"), ...hyp("6 tiga empat")] };
    const speech = new Float32Array(Math.ceil(7 / SPEECH_STEP)).fill(0.02);
    expect(doubtfulStretches(h, languageTrack(h, lexicon, 0, 7), speech, lexicon, 0, 7)).toEqual([]);
  });
});

test("words are compared by how they sound, whatever their script", () => {
  for (const [latin, arabic] of [
    ["zilluhu", "ظله"],
    ["kharaja", "خرج"],
    ["fahsya'", "فحشاء"],
    ["syafa'at", "شفاعات"],
  ]) {
    expect([latin, consonants(latin)]).toEqual([latin, consonants(arabic)]);
  }
  const heard = echoes(hyp("0 illa zilluhu kecuali naungan"), hyp("0.1 إلا ظله كتولي نوما"));
  expect(heard.map((e) => e.as)).toEqual([0, 1, 2, 3]);
  expect(heard.slice(0, 2).map((e) => e.same)).toEqual([1, 1]);
  expect(heard[3].same).toBeLessThan(1);
  expect(echoes(hyp("0 ilmu"), hyp("5 علم"))[0]).toMatchObject({ same: 0, as: -1 });

  // Verify sparse Fenwick echoPairs matches the exact unbanded O(N*M) reference DP across gaps & mixed scripts.
  const idSeq = [
    ...hyp("0 kita isi dengan man kharaja fi thalabil ilmi"),
    ...hyp("5.5 tidak ada naungan illa zilluhu selain naungan"),
    ...hyp("11.2 subhanahu wa taala"),
  ];
  const arSeq = [
    ...hyp("1.1 من خرج في طلب العلم"),
    ...hyp("6.8 إلا ظله سلاي"),
    ...hyp("11.3 سبحانه وتعالى"),
  ];
  const [ab, ba] = echoPairs(idSeq, arSeq);
  expect(ab).toEqual(echoes(idSeq, arSeq));
  expect(ba).toEqual(echoes(arSeq, idSeq));
  // Reference unbanded O(N*M) DP check for total matched similarity on the same sequences.
  const CLOSE_REF = new Set(["xh", "xk", "kg", "sz", "dt", "dz", "bf", "mn", "jg", "jz", "js", "lr", "ln"].flatMap((p) => [p, p[1] + p[0]]));
  const toSounds = (ws: HypWord[]) =>
    ws.flatMap((w, word) => {
      const all = consonants(w.text);
      const len = Math.min(w.end, ws[word + 1]?.start ?? w.end) - w.start;
      return [...all].map((is, i) => ({ is, time: w.start + ((i + 0.5) / all.length) * len, word }));
    });
  const [sa, sb] = [toSounds(idSeq), toSounds(arSeq)];
  const width = sb.length + 1;
  const dp = new Float64Array((sa.length + 1) * width);
  const step = new Uint8Array(dp.length);
  const alikeRef = (i: number, j: number) => (sa[i].is === sb[j].is ? 1 : CLOSE_REF.has(sa[i].is + sb[j].is) ? 0.5 : 0);
  for (let i = 0; i <= sa.length; i++) {
    for (let j = 0; j <= sb.length; j++) {
      if (i === 0 && j === 0) continue;
      let [price, from] = [Infinity, 0];
      if (i > 0) [price, from] = [dp[(i - 1) * width + j] + 0.7, 1];
      if (j > 0 && dp[i * width + j - 1] + 0.7 < price) [price, from] = [dp[i * width + j - 1] + 0.7, 2];
      const apart = i > 0 && j > 0 ? Math.abs(sa[i - 1].time - sb[j - 1].time) : Infinity;
      if (apart < 0.8) {
        const together = dp[(i - 1) * width + j - 1] + 1 - alikeRef(i - 1, j - 1) + 0.3 * apart;
        if (together < price) [price, from] = [together, 3];
      }
      dp[i * width + j] = price;
      step[i * width + j] = from;
    }
  }
  const refMatched: number[][] = idSeq.map(() => []);
  for (let i = sa.length, j = sb.length; i > 0 || j > 0; ) {
    const f = step[i * width + j];
    if (f !== 2) i--;
    if (f !== 1) j--;
    if (f === 3) refMatched[sa[i].word].push(j);
  }
  idSeq.forEach((_, i) => {
    expect(ab[i].same > 0).toBe(refMatched[i].length > 0);
  });
});

test("words that were heard again keep the punctuation around them", () => {
  expect(withPunctuationOf("الجماعة.", "berjamaah,")).toBe("الجماعة،");
  expect(withPunctuationOf("berjamaah.", "الجماعة")).toBe("berjamaah");
  expect(withPunctuationOf("why", "لماذا؟")).toBe("why?");
});

test("search finds text inside and across words, and replaces it", () => {
  const words = say("0 Shalat berjamaah, shalat isya (shalat)");
  expect(search(words, "shalat")).toEqual([
    { from: 0, to: 1 },
    { from: 2, to: 3 },
    { from: 4, to: 5 },
  ]);
  expect(search(words, "berjamaah, sha")).toEqual([{ from: 1, to: 3 }]);
  expect(search(words, " ")).toEqual([]);
  expect(replaced(words, "shalat", "salat")).toBe("salat berjamaah, salat isya (salat)");
  expect(replaced(words, "(shalat)", "$1")).toBe("Shalat berjamaah, shalat isya $1");
});

describe("tidying the seams", () => {
  test("no full stop or capital in the middle of a sentence, no word twice", () => {
    const words = [...say("0 dalam hidup kita perlu"), ...say("1.6 Mountain training.", "en"), ...say("2.4 setiap hari hari")];
    words[words.length - 1].start = words[words.length - 2].start + 0.1;
    expect(texts(polish(words, lexicon))).toBe("dalam hidup kita perlu mountain training setiap hari");
  });

  test("a borrowed word alone in front of Arabic ones is written like them", () => {
    const tidy = (...parts: Word[][]) => texts(polish(parts.flat(), lexicon));
    expect(tidy(say("0 Bismillahirrahmanirrahim."), say("2 الحمد لله", "ar"))).toBe("بسم الله الرحمن الرحيم. الحمد لله");
    expect(tidy(say("0 خبير", "ar"), say("2 Ya"), say("3.2 يا أيها الناس", "ar"))).toBe("خبير يا أيها الناس");
    expect(tidy(say("0 صلى الله عليه وسلم", "ar"), say("2 Amin,"), say("3 يا رب", "ar"))).toBe("صلى الله عليه وسلم آمين، يا رب");
    expect(tidy(say("0 kata Rasulullah"), say("0.8 من خرج", "ar"))).toBe("kata Rasulullah من خرج");
  });

  test("real sentence ends stay", () => {
    expect(texts(polish([...say("0 Selesai."), ...say("0.5 Kemudian kita")], lexicon))).toBe("Selesai. Kemudian kita");
  });

  test("paragraphs start at sentence ends and go on over blocks", () => {
    const sentence = `${Array(14).fill("kata").join(" ")} selesai.`;
    const first = markParagraphs([], say(`0 ${sentence} ${sentence}`));
    expect(first.filter((w) => w.para)).toHaveLength(1);
    const more = markParagraphs(first, say(`12 ${sentence} ${sentence} ${sentence}`));
    expect(more.findIndex((w) => w.para)).toBe(30);
  });
});

describe("editing", () => {
  const old = say("10 Yang pertama yang sarif keluar dari masjid");

  test("words that stay keep their times; a corrected word takes the time of the old one", () => {
    const words = retime(old, "Yang pertama tidak bergeser keluar dari masjid");
    expect(texts(words)).toBe("Yang pertama tidak bergeser keluar dari masjid");
    expect(words[0]).toBe(old[0]);
    expect(words[6]).toBe(old[6]);
    expect(words[2].start).toBeCloseTo(old[2].start);
    expect(words[3].end).toBeCloseTo(old[3].end);
  });

  test("typed Arabic is Arabic, and its neighbours stay Indonesian", () => {
    const words = retime(old, "Yang pertama العلم keluar dari masjid");
    expect(words.map((w) => w.lang)).toEqual(["id", "id", "ar", "id", "id", "id"]);
  });

  test("inserted words get some time of their own, in order", () => {
    const words = retime(old, "Yang pertama itu yang sarif keluar dari masjid ini");
    words.forEach((w, i) => {
      expect(w.end).toBeGreaterThan(w.start);
      if (i) expect(w.start).toBeGreaterThanOrEqual(words[i - 1].start);
    });
  });

  test("words that are said again stay so when they are corrected, and only then", () => {
    const again = (from: number) => [{ start: from, end: from + 0.35 }];
    const verse = ["قل", "هو", "الله", "احد"].map((text, i): Word => ({ text, start: i, end: i + 0.8, lang: "ar", conf: 0, quran: "112:1", at: i, ...(i > 0 && i < 3 && { repeats: again(3 + i) }) }));
    const corrected = retime(verse, "قل هي الله احد");
    expect(corrected[1]).toMatchObject({ text: "هي", at: 1, repeats: [{ start: 4, end: 4.35 }] });
    expect(corrected[2]).toBe(verse[2]);
    // Two words in the place of one share both of its times.
    const [, first, second] = retime(verse, "قل ها هي الله احد");
    expect([first, second].map((w) => w.repeats?.length)).toEqual([1, 1]);
    expect([first.repeats?.[0].start, second.repeats?.[0].end]).toEqual([4, 4.35]);
    expect(first.repeats?.[0].end).toBeCloseTo(second.repeats?.[0].start ?? 0);
    // What takes the place of words that weren't all said again isn't either.
    expect(retime(verse, "كلمة الله احد")[0].repeats).toBeUndefined();
  });

  test("the paragraph start survives, and an emptied text is gone", () => {
    const marked = [{ ...old[0], para: true }, ...old.slice(1)];
    expect(retime(marked, "Hal pertama")[0].para).toBe(true);
    expect(retime(marked, "  ")).toEqual([]);
  });
});

describe("subtitles", () => {
  const options = (o: Partial<CueOptions> = {}): CueOptions => ({ ...CUE_DEFAULTS, ...o });
  const lines = (words: Word[], o: Partial<CueOptions>) =>
    buildCues(words, options(o)).map((c) =>
      cueLines(words, c)
        .map((l) => texts(l))
        .join(" / "),
    );
  const talk = say("0 siapa yang keluar rumah untuk menuntut ilmu, maka dia sama seperti orang yang berjihad. Alhamdulillah kita sudah sampai");

  test.each([1, 2, 3, 5, 7, 12])("never more than %i words, and every word once, in order", (maxWords) => {
    const cues = buildCues(talk, options({ maxWords }));
    expect(Math.max(...cues.map((c) => c.to - c.from))).toBeLessThanOrEqual(maxWords);
    expect(cues.flatMap((c) => talk.slice(c.from, c.to))).toEqual(talk);
  });

  test.each([12, 20, 42])("never more than %i characters, unless one word is longer", (maxCharacters) => {
    for (const c of buildCues(talk, options({ limit: "characters", maxCharacters }))) {
      const text = texts(talk.slice(c.from, c.to));
      expect(text.length <= maxCharacters || c.to - c.from === 1).toBe(true);
    }
  });

  test("breaks at commas and sentence ends rather than after “yang”", () => {
    expect(lines(talk, { maxWords: 8 })).toEqual([
      "siapa yang keluar rumah untuk menuntut ilmu,",
      "maka dia sama seperti orang yang berjihad.",
      "Alhamdulillah kita sudah sampai",
    ]);
  });

  test("two lines are about as long", () => {
    expect(lines(talk, { maxWords: 8, lines: 2 })[0]).toBe("siapa yang keluar rumah / untuk menuntut ilmu,");
  });

  test("an Arabic phrase gets its own subtitle, a single Arabic word does not", () => {
    const words = [...say("0 kata Nabi"), ...say("0.8 من خرج في طلب العلم", "ar"), ...say("2.8 di jalan"), ...say("3.6 الله", "ar"), ...say("4 siapa")];
    expect(lines(words, { maxWords: 12 })).toEqual(["kata Nabi", "من خرج في طلب العلم", "di jalan الله siapa"]);
    expect(lines(words, { maxWords: 12, arabic: false })).toHaveLength(1);
  });

  test("breaks set by hand win", () => {
    const words = talk.map((w, i) => (i === 3 ? { ...w, cue: "new" as const } : i === 7 ? { ...w, cue: "same" as const } : w));
    const cues = buildCues(words, options({ maxWords: 7 }));
    expect(cues.some((c) => c.from === 3)).toBe(true);
    expect(cues.some((c) => c.from === 7)).toBe(false);
  });

  test("they never overlap, stay long enough where there is room, and are found by time", () => {
    const words = say("0 satu dua tiga | empat | | | lima enam");
    const cues = buildCues(words, options());
    cues.forEach((c, i) => {
      expect(c.end).toBeGreaterThan(c.start);
      if (i) expect(cues[i - 1].end).toBeLessThanOrEqual(c.start);
    });
    expect(cues[1].end - cues[1].start).toBeGreaterThanOrEqual(1);
    expect(cueAt(cues, cues[1].start + 0.01)).toBe(1);
    expect(cueAt(cues, 4.6)).toBe(-1);
    expect(cueAt(cues, 4.6, true)).toBe(1);
  });
});

describe("files", () => {
  const words = [
    { ...say("0 Kata")[0], para: true },
    ...say("0.4 Nabi,"),
    ...say("0.8 من خرج في طلب العلم،", "ar"),
    ...say("2.8 siapa yang keluar."),
  ];

  test("timecodes", () => {
    expect(timecode(3723.4567, ",")).toBe("01:02:03,457");
    expect(timecode(59.9996, ".")).toBe("00:01:00.000");
  });

  test("SRT", () => {
    const srt = toSrt(words, buildCues(words, CUE_DEFAULTS));
    expect(srt.split("\r\n").slice(0, 4)).toEqual(["1", "00:00:00,000 --> 00:00:00,760", "Kata Nabi,", ""]);
    expect(srt).toContain("العلم،\u200F");
  });

  test("WebVTT escapes markup", () => {
    const w = say("0 <b> & kita");
    expect(toVtt(w, buildCues(w, CUE_DEFAULTS))).toContain("&lt;b&gt; &amp; kita");
    expect(toVtt(w, buildCues(w, CUE_DEFAULTS))).toMatch(/^WEBVTT\n\n00:00:00\.000 --> /);
  });

  test("plain text, with or without times", () => {
    expect(toText(words)).toBe(`${lineText(words)}\n`);
    expect(toText(words, { times: true })).toMatch(/^\[0:00\] Kata Nabi,/);
  });

  test("direction of a line", () => {
    expect(readsRightToLeft(words)).toBe(false);
    expect(readsRightToLeft(words.slice(2, 7))).toBe(true);
  });
});
