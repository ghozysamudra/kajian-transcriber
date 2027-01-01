// Builds public/arabic/phrases.bin, which corrects the Arabic speech model where words sound alike: which word pieces of
// that model usually follow one another in the texts that kajian quote from. engine/src/phrases.rs reads it.
//
// Usage: node scripts/build-phrases.mjs <folder>, after npm run models, with bzip2 installed and these files in the folder:
//   abudawud.json bukhari.json ibnmajah.json malik.json muslim.json nasai.json nawawi.json qudsi.json tirmidhi.json
//                     https://cdn.jsdelivr.net/gh/fawazahmed0/hadith-api@1/editions/ara-<name>.json        Unlicense
//   wikisource.xml.bz2   https://dumps.wikimedia.org/arwikisource/latest/arwikisource-latest-pages-articles.xml.bz2
//                                                                                                     CC BY-SA 4.0
//   wf_ar.json        {word: Zipf frequency} of wordfreq's large Arabic list, as for build-lexicon.mjs  CC BY-SA 4.0
// Besides these it reads the Qur'an (src/quran/quran-simple.txt) and arabic-formulas.txt: what is said in every kajian.
//
// It takes about five minutes and 3 GB of memory.
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { gunzipSync, gzipSync } from "node:zlib";

const root = new URL("..", import.meta.url);
const folder = process.argv[2];
if (!folder) throw new Error("Usage: node scripts/build-phrases.mjs <folder>");

/** The longest run of pieces that is counted. */
const LONGEST = 5;
/** Taken off every count, for runs that never occurred. */
const DISCOUNT = 0.8;
/** A run is left out if it tells less than this beyond the run without its first piece (natural log units, times its count). */
const LEAST = 16;
/** One step of the probabilities in the file (natural log units). */
const STEP = 1 / 16;
/** How much each kind of text counts; of the word list, every word as if it occurred as often as in a million words. */
const WEIGHT = { hadith: 1, quran: 3, formulas: 10, wikisource: 0.5, words: 1 };

const HADITH = ["bukhari", "muslim", "abudawud", "tirmidhi", "nasai", "ibnmajah", "malik", "nawawi", "qudsi"];
/** Works on Wikisource (ns 0), and scanned ones (ns 104), that kajian quote much from: fiqh, creed, tafsir, hadith, biographies. */
const WORKS = new Set(readFileSync(new URL("arabic-works.txt", import.meta.url), "utf8").trim().split("\n"));

// The pieces of the speech model, and how it splits a word into them: the pair that it learned first is joined first

function piecesOf(model) {
  let at = 4;
  const [u8, u16, u32] = [() => model[at++], () => ((at += 2), model.readUInt16LE(at - 2)), () => ((at += 4), model.readUInt32LE(at - 4))];
  const str = () => ((n) => ((at += n), model.toString("utf8", at - n, at)))(u16());
  const align = () => void (at = Math.ceil(at / 4) * 4);
  for (let n = u32(); n > 0; n--) str(), u32();
  for (let n = u32(); n > 0; n--) str(), str();
  for (let n = u32(); n > 0; n--) {
    str();
    const integer = u8() === 1;
    const dims = Array.from({ length: u8() }, u32);
    const count = dims.reduce((a, b) => a * b, 1);
    if (!integer) {
      align();
      at += 4 * count;
      continue;
    }
    const [bits, group, half] = [u8(), u32(), u8()];
    const total = dims[0] * Math.ceil(count / dims[0] / group) * group;
    align();
    at += bits === 8 ? total : Math.ceil(total / 2);
    align();
    at += (total / group) * (half === 1 ? 2 : 4);
  }
  return Array.from({ length: u32() }, str);
}
const model = ["ar.0.bin", "ar.1.bin"].map((f) => readFileSync(new URL(`public/models/${f}`, root)));
/** The model's number of every piece; some are there twice, once as "<dup:ar:…>". */
const number = new Map();
piecesOf(gunzipSync(Buffer.concat(model))).forEach((p, i) => {
  const piece = p.replace(/^<dup:ar:(.*)>$/, "$1");
  if (!number.has(piece)) number.set(piece, i);
});
const known = [...number].filter(([p]) => /^▁?[\u0621-\u064a]+$|^▁$/.test(p)).map(([, i]) => i).sort((a, b) => a - b);
/** The numbers in the file: 1, 2, 3 …; 0 stands between texts. */
const own = new Map(known.map((id, i) => [id, i + 1]));

const splits = new Map();
function split(word) {
  let split = splits.get(word);
  if (split) return split;
  const parts = ["▁", ...word];
  for (;;) {
    let [first, at] = [Infinity, -1];
    for (let i = 0; i + 1 < parts.length; i++) {
      const rank = number.get(parts[i] + parts[i + 1]) ?? Infinity;
      if (rank < first) [first, at] = [rank, i];
    }
    if (at < 0) break;
    parts.splice(at, 2, parts[at] + parts[at + 1]);
  }
  split = parts.map((p) => own.get(number.get(p)) ?? 0);
  splits.set(word, split);
  return split;
}

// The texts

const MARKS = /[\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06ed\u0640\u200b-\u200f\u202a-\u202e\ufeff]/g;
const LETTERS = { ٱ: "ا", ی: "ي", ک: "ك", ۃ: "ة", ہ: "ه" };
const plain = (text) => text.normalize("NFKC").replace(MARKS, "").replace(/[ٱیکۃہ]/g, (c) => LETTERS[c]);

/** A growing list of pieces, with a 0 before every text, and where a word can't be written with the pieces. */
class Text {
  pieces = new Uint16Array(1 << 20);
  length = 1;
  add(words) {
    for (const word of words) for (const p of word === "." ? [0] : split(word)) this.push(p);
    this.push(0);
  }
  push(p) {
    if (p === 0 && this.pieces[this.length - 1] === 0) return;
    if (this.length === this.pieces.length) {
      const more = new Uint16Array(this.length * 2);
      more.set(this.pieces);
      this.pieces = more;
    }
    this.pieces[this.length++] = p;
  }
}
const textOf = (texts) => {
  const text = new Text();
  for (const t of texts) text.add(plain(t).match(/[\u0621-\u064a]+/g) ?? []);
  return text;
};
const read = (name) => readFileSync(join(folder, name), "utf8");

const hadith = textOf(HADITH.flatMap((book) => JSON.parse(read(`${book}.json`)).hadiths.map((h) => h.text)));
const quran = textOf(readFileSync(new URL("src/quran/quran-simple.txt", root), "utf8").split("\n").filter((l) => /^\d+\|\d+\|/.test(l)).map((l) => l.split("|")[2]));
const formulas = textOf(readFileSync(new URL("arabic-formulas.txt", import.meta.url), "utf8").split("\n"));

/** The text of a page of Wikisource, its sentences ended by ".": what templates show, and not what they are. */
function wiki(source) {
  let t = source.replace(/&(lt|gt|quot|amp);/g, (_, e) => ({ lt: "<", gt: ">", quot: '"', amp: "&" })[e]).replace(/&nbsp;/g, " ");
  t = t.replace(/<!--[^]*?-->/g, " ").replace(/<(ref|math|gallery|nowiki|score|syntaxhighlight)\b[^>]*?(\/>|>[^]*?<\/\1>)/gi, " ");
  t = t.replace(/\[\[(?:ملف|صورة|تصنيف|File|Image|Category):[^\]]*\]\]/gi, " ");
  for (let before = ""; before !== t; ) {
    before = t;
    const longest = (parts) => parts.reduce((a, b) => (b.length > a.length ? b : a), "");
    t = t.replace(/\{\{[^{}]*\}\}/g, (m) => (m.length > 60 ? ` ${longest(m.slice(2, -2).split("|").slice(1))} ` : " "));
  }
  t = t.replace(/\{\|[^]*?\|\}/g, " ").replace(/\[\[(?:[^|\]]*\|)?([^\]]*)\]\]/g, "$1").replace(/<[^>]{0,300}>/g, " ");
  return (t.replace(/[\u0610-\u061a\u064b-\u065f\u0670\u06d6-\u06ed\u0640]/g, "").match(/[\u0621-\u063a\u0641-\u064a]+|[.؟!:؛\n]/g) ?? []).map((w) => (/^[.؟!:؛\n]$/.test(w) ? "." : w));
}

async function wikisource() {
  const text = new Text();
  const found = new Set();
  const unzip = spawn("bzip2", ["-dc", join(folder, "wikisource.xml.bz2")], { stdio: ["ignore", "pipe", "inherit"] });
  let [title, space, page] = ["", "", null];
  for await (const line of createInterface({ input: unzip.stdout, crlfDelay: Infinity })) {
    if (page) {
      page.push(line);
    } else if (line.includes("<title>")) {
      title = line.slice(line.indexOf("<title>") + 7, line.indexOf("</title>")).replace(/&quot;/g, '"').replace(/&amp;/g, "&");
      continue;
    } else if (line.includes("<ns>")) {
      space = line.slice(line.indexOf("<ns>") + 4, line.indexOf("</ns>"));
      continue;
    } else if (line.includes("<text")) {
      const work = `${space}:${title}`.split(/\/| - |\(/)[0].trim();
      if (!WORKS.has(work)) continue;
      found.add(work);
      page = [line.slice(line.indexOf(">", line.indexOf("<text")) + 1)];
    } else continue;
    if (!line.includes("</text>")) continue;
    const words = wiki(page.join("\n").replace(/<\/text>[^]*$/, ""));
    page = null;
    if (words.length > 10) text.add(words);
  }
  for (const work of WORKS) if (!found.has(work)) console.warn(`not in this copy of Wikisource: ${work}`);
  return text;
}

/** Words of ordinary Arabic, by how common they are: [words, times in a million]. */
function wordList() {
  const common = new Map();
  for (const [word, zipf] of Object.entries(JSON.parse(read("wf_ar.json")))) {
    const w = plain(word);
    if (zipf >= 1.5 && /^[\u0621-\u064a]{2,16}$/.test(w)) common.set(w, Math.max(zipf, common.get(w) ?? 0));
  }
  const groups = Map.groupBy(common, ([, zipf]) => Math.floor(zipf * 2));
  return [...groups].map(([g, words]) => [textOf(words.map(([w]) => w)), 10 ** ((g + 0.5) / 2 - 3)]);
}

// Counting: a run of pieces is one number, 1024 for every step back

const BASE = 1024;
/** Sorts `keys` and counts equal ones. */
function tally(keys) {
  keys.sort();
  const [key, count] = [new Float64Array(keys.length), new Float64Array(keys.length)];
  let n = 0;
  for (let i = 0; i < keys.length; n++) {
    let j = i + 1;
    while (j < keys.length && keys[j] === keys[i]) j++;
    key[n] = keys[i];
    count[n] = j - i;
    i = j;
  }
  return { key: key.slice(0, n), count: count.slice(0, n) };
}
function runs({ pieces, length: total }, length) {
  const keys = new Float64Array(total);
  let n = 0;
  for (let i = 0, since = 0, key = 0; i < total; i++) {
    since = pieces[i] === 0 ? 0 : since + 1;
    key = pieces[i] === 0 ? 0 : (key % BASE ** (length - 1)) * BASE + pieces[i];
    if (since >= length) keys[n++] = key;
  }
  return tally(keys.subarray(0, n));
}
/** The runs of both, with how often they occur (`count`), and that less the discount (`kept`). */
function merge(a, b) {
  const most = a.key.length + b.key.length;
  const out = { key: new Float64Array(most), count: new Float64Array(most), kept: new Float64Array(most) };
  let n = 0;
  for (let i = 0, j = 0; i < a.key.length || j < b.key.length; n++) {
    const [x, y] = [i < a.key.length ? a.key[i] : Infinity, j < b.key.length ? b.key[j] : Infinity];
    out.key[n] = Math.min(x, y);
    if (x <= y) {
      out.count[n] += a.count[i];
      out.kept[n] += a.kept[i++];
    }
    if (y <= x) {
      out.count[n] += b.count[j];
      out.kept[n] += b.kept[j++];
    }
  }
  return { key: out.key.slice(0, n), count: out.count.slice(0, n), kept: out.kept.slice(0, n) };
}
const counted = (sources, length) =>
  sources
    .map(([text, weight]) => {
      const { key, count } = runs(text, length);
      return { key, count: count.map((c) => c * weight), kept: count.map((c) => Math.max(0, c - DISCOUNT) * weight) };
    })
    .reduceRight((a, b) => merge(a, b));

const place = (sorted, key) => {
  let [lo, hi] = [0, sorted.length];
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (sorted[mid] < key) lo = mid + 1;
    else hi = mid;
  }
  return sorted[lo] === key ? lo : -1;
};

// The model: interpolated Kneser-Ney. The probability of a run's last piece is its own share of the run without it, and
// what is left of that, shared out as after one piece less.

const sources = [[await wikisource(), WEIGHT.wikisource], [hadith, WEIGHT.hadith], [quran, WEIGHT.quran], [formulas, WEIGHT.formulas]];
console.log(`${sources.map(([t]) => Math.round(t.length / 1000)).join(" + ")} thousand pieces: Wikisource, hadith, Qur'an, formulas`);
sources.push(...wordList().map(([t, w]) => [t, w * WEIGHT.words]));

/** Levels 1 to LONGEST; of each run: its key, the run without its last piece, its own share after that, and its probability. */
const levels = [null];
let floor = 0;
/** How likely the last piece of a run is after the others. */
function likely(key, length) {
  if (length === 1) {
    const i = place(levels[1].key, key);
    return i < 0 ? floor : levels[1].p[i];
  }
  const { key: all, p, before, left } = levels[length];
  const i = place(all, key);
  if (i >= 0) return p[i];
  const b = place(before, Math.floor(key / BASE));
  return (b < 0 ? 1 : left[b]) * likely(key % BASE ** (length - 1), length - 1);
}
/** Fills in what is left after every shorter run, and the probabilities, from the shares. */
function settle(level, length) {
  const { key, share, parent, before } = level;
  level.left = new Float64Array(before.length).fill(1);
  for (let i = 0; i < key.length; i++) level.left[parent[i]] -= share[i];
  level.lower = new Float64Array(key.length);
  level.p = new Float64Array(key.length);
  for (let i = 0; i < key.length; i++) {
    level.lower[i] = level.left[parent[i]] * likely(key[i] % BASE ** (length - 1), length - 1);
    level.p[i] = share[i] + level.lower[i];
  }
}

let runsOf = counted(sources, 1);
for (let n = 1; n <= LONGEST; n++) {
  const longer = n < LONGEST ? counted(sources, n + 1) : null;
  const { key, count, kept } = runsOf;
  // Except for the longest runs, what counts is how many different pieces came before, not how often
  let [times, share] = [count, kept];
  if (longer) {
    const ends = tally(longer.key.map((k) => k % BASE ** n));
    times = key.map((k) => Math.max(1, ((i) => (i < 0 ? 0 : ends.count[i]))(place(ends.key, k))));
    share = times.map((c) => Math.max(0, c - DISCOUNT));
  }
  if (n === 1) {
    const all = times.reduce((a, b) => a + b, 0);
    floor = (DISCOUNT * key.length) / all / own.size;
    levels.push({ key, p: share.map((s) => s / all + floor) });
  } else {
    const { key: before } = ((k) => tally(k))(key.map((k) => Math.floor(k / BASE)));
    const parents = new Int32Array(key.length);
    const sums = new Float64Array(before.length);
    for (let i = 0, b = 0; i < key.length; i++) {
      while (before[b] < Math.floor(key[i] / BASE)) b++;
      parents[i] = b;
      sums[b] += times[i];
    }
    // Long runs that occur only once in all of Wikisource are chance
    const keep = (_, i) => n < 4 || count[i] > WEIGHT.wikisource;
    const level = { key: key.filter(keep), count: count.filter(keep), share: share.map((s, i) => s / sums[parents[i]]).filter(keep), parent: parents.filter(keep), before };
    levels.push(level);
    settle(level, n);
    level.tells = level.p.map((p, i) => level.count[i] * Math.log(p / level.lower[i]));
  }
  console.log(`runs of ${n}: ${levels[n].key.length}`);
  runsOf = longer;
}

// Only the runs that tell enough stay, and those that they go on from
let needed = new Float64Array(0);
for (let n = LONGEST; n > 1; n--) {
  const level = levels[n];
  const keep = (_, i) => level.tells[i] > LEAST || place(needed, level.key[i]) >= 0;
  for (const part of ["share", "parent"]) level[part] = level[part].filter(keep);
  level.key = level.key.filter(keep);
  needed = tally(level.key.map((k) => Math.floor(k / BASE))).key;
}
for (let n = 2; n <= LONGEST; n++) settle(levels[n], n);

// The file: a tree by length, the runs in the order of the shorter ones that they go on from

const byte = (p) => Math.min(255, Math.round(-Math.log(Math.max(p, 1e-12)) / STEP));
const bytes = (values) => Buffer.from(Uint8Array.from(values));
const words = (values) => Buffer.from(Uint16Array.from(values).buffer);
const out = [Buffer.from("KTLM"), words([1, LONGEST, known.length, 0]), words(known)];
out.push(bytes(known.map((_, i) => byte(likely(i + 1, 1)))));
let shorter = Float64Array.from({ length: known.length + 1 }, (_, i) => i);
for (let n = 2; n <= LONGEST; n++) {
  const { key, p, before, left } = levels[n];
  const follow = new Uint16Array(shorter.length);
  for (let i = 0, b = 0; i < key.length; i++) {
    while (shorter[b] < Math.floor(key[i] / BASE)) b++;
    if (shorter[b] !== Math.floor(key[i] / BASE)) throw new Error("a run without the one it goes on from");
    follow[b]++;
  }
  const has = (k, i) => (follow[i] === 0 ? 1 : left[place(before, k)]);
  out.push(Buffer.from(Uint32Array.of(shorter.length, key.length).buffer), bytes(Array.from(shorter, (k, i) => byte(has(k, i)))), words(follow), words(key.map((k) => k % BASE)), bytes(p.map(byte)));
  shorter = key;
}
const file = Buffer.concat(out);
const packed = gzipSync(file, { level: 9 });
mkdirSync(new URL("public/arabic/", root), { recursive: true });
writeFileSync(new URL("public/arabic/phrases.bin", root), packed);
console.log(`${levels.slice(1).map((l) => l.key.length).join(" + ")} runs, ${(file.length / 1e6).toFixed(1)} MB, ${(packed.length / 1e6).toFixed(1)} MB packed`);
console.log(`for src/models/manifest.json: "size": ${packed.length}, "sha256": "${createHash("sha256").update(packed).digest("hex")}"`);
