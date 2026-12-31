// Builds public/quran/aligner.bin, by which the app finds when each word of a verse is recited: the acoustic model and
// the pronunciations of mfa-quran-hafs (Quran-Lab, Apache 2.0), made small enough to be downloaded with the app.
//
// Usage: node scripts/build-aligner.mjs <folder>, with these files in it:
//   quran_hafs_acoustic.zip, quran_hafs.dict   https://huggingface.co/Quran-Lab/mfa-quran-hafs (at the revision below)
//   uthmani.txt                                https://tanzil.net/pub/download/index.php?quranType=uthmani&outType=txt-2&agree=true
//
// What is changed: every mean and variance is rounded to one of 256 values, and the pronunciations are listed by the
// words of Tanzil's Simple text instead of the Uthmani one, with those added that are heard when a reciter pauses
// within a verse, or doesn't pause after one.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { constants, gzipSync, inflateRawSync } from "node:zlib";

const REVISION = "8386dceddf0fa816bd7f9b3c0667d992fa34bd36";
const SHA256 = {
  "quran_hafs_acoustic.zip": "d749c212e5c2b237bb9ed6da59e9b739ee6f6b5b7432b5e302a904b9d604b1ef",
  "quran_hafs.dict": "58509c23d4465b9c152fa09a3f0f311509f03fbc9e414c9e26aaf859cb487f6c",
  "uthmani.txt": "bf4f57b968d03f4131c070b1e285da9be0e0a108a21c910e872801ca273312c8",
};
const root = new URL("..", import.meta.url);
const folder = process.argv[2];
if (!folder) throw new Error("Usage: node scripts/build-aligner.mjs <folder>");
function read(name) {
  const bytes = readFileSync(join(folder, name));
  if (createHash("sha256").update(bytes).digest("hex") !== SHA256[name]) throw new Error(`${name} is not the file this was written for`);
  return bytes;
}

// The acoustic model: Kaldi's binary files in a ZIP file

function unzip(zip) {
  const files = new Map();
  const end = zip.lastIndexOf(Buffer.from("PK\x05\x06", "latin1"));
  let at = zip.readUInt32LE(end + 16);
  for (let left = zip.readUInt16LE(end + 10); left > 0; left--) {
    const [method, size, nameLength, extra, comment, local] = [
      zip.readUInt16LE(at + 10),
      zip.readUInt32LE(at + 20),
      zip.readUInt16LE(at + 28),
      zip.readUInt16LE(at + 30),
      zip.readUInt16LE(at + 32),
      zip.readUInt32LE(at + 42),
    ];
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const packed = zip.subarray(start, start + size);
    files.set(zip.toString("utf8", at + 46, at + 46 + nameLength), () => (method === 0 ? packed : inflateRawSync(packed)));
    at += 46 + nameLength + extra + comment;
  }
  return (name) => files.get(name)();
}

class Kaldi {
  at = 2;
  constructor(bytes) {
    if (bytes[0] !== 0 || bytes[1] !== 66) throw new Error("not a binary Kaldi file");
    this.bytes = bytes;
  }
  token() {
    const start = this.at;
    this.at = this.bytes.indexOf(32, start) + 1;
    return this.bytes.toString("latin1", start, this.at - 1);
  }
  expect(...tokens) {
    for (const wanted of tokens) {
      const token = this.token();
      if (token !== wanted) throw new Error(`expected ${wanted}, found ${token} at ${this.at}`);
    }
  }
  sized(read) {
    if (Math.abs(this.bytes.readInt8(this.at)) !== 4) throw new Error(`no number at ${this.at}`);
    this.at += 5;
    return read.call(this.bytes, this.at - 4);
  }
  int = () => this.sized(this.bytes.readInt32LE);
  float = () => this.sized(this.bytes.readFloatLE);
  ints() {
    const count = this.bytes.readInt32LE(this.at + 1);
    this.at += 5 + 4 * count;
    return Array.from({ length: count }, (_, i) => this.bytes.readInt32LE(this.at - 4 * (count - i)));
  }
  floats(count) {
    this.at += 4 * count;
    return Float32Array.from({ length: count }, (_, i) => this.bytes.readFloatLE(this.at - 4 * (count - i)));
  }
  vector() {
    this.expect("FV");
    return this.floats(this.int());
  }
  matrix() {
    this.expect("FM");
    const [rows, columns] = [this.int(), this.int()];
    return { rows, columns, values: this.floats(rows * columns) };
  }
}

/** Which mixture stands for a state of a sound between two others: a decision tree, as rows [what is asked, sounds, if so, if not]. */
function readTree(bytes) {
  const k = new Kaldi(bytes);
  k.expect("ContextDependency");
  if (k.int() !== 3 || k.int() !== 1) throw new Error("not a model of triphones");
  k.expect("ToPdf");
  const nodes = [];
  const sets = [];
  /** Answers are written as -1 - answer. */
  const node = () => {
    const kind = k.token();
    if (kind === "CE") return -1 - k.int();
    if (kind === "SE") {
      const at = nodes.push(null) - 1;
      const [key, yes] = [k.int(), k.ints()];
      k.expect("{");
      const [a, b] = [node(), node()];
      k.expect("}");
      let set = sets.findIndex((s) => s.join() === yes.join());
      if (set < 0) set = sets.push(yes) - 1;
      nodes[at] = [key, set, a, b];
      return at;
    }
    if (kind !== "TE") throw new Error(`unknown node ${kind}`);
    // A table, by the value itself: asked one after the other.
    const key = k.int();
    const count = k.int();
    k.expect("(");
    const branches = Array.from({ length: count }, () => (k.bytes.toString("latin1", k.at, k.at + 4) === "NULL" ? (k.token(), null) : node()));
    k.expect(")");
    let rest = null;
    branches.forEach((branch, value) => {
      if (branch === null) return;
      if (rest === null) rest = branch;
      else {
        let set = sets.findIndex((s) => s.join() === String(value));
        if (set < 0) set = sets.push([value]) - 1;
        rest = nodes.push([key, set, branch, rest]) - 1;
      }
    });
    return rest;
  };
  const start = node();
  return { start, nodes: nodes.flat(), sets };
}

function readModel(bytes) {
  const k = new Kaldi(bytes);
  k.expect("<TransitionModel>", "<Topology>");
  const [phones, entryOf] = [k.ints(), k.ints()];
  let count = k.int();
  const isHmm = count !== -1;
  if (!isHmm) count = k.int();
  const entries = Array.from({ length: count }, () =>
    Array.from({ length: k.int() }, () => {
      const mixture = k.int();
      if (!isHmm) k.int();
      return { mixture, next: Array.from({ length: k.int() }, () => [k.int(), k.float()]) };
    }),
  );
  k.expect("</Topology>");
  const table = k.token();
  for (let left = k.int() * (table === "<Triples>" ? 3 : 4); left > 0; left--) k.int();
  k.expect(table.replace("<", "</"), "<LogProbs>");
  k.vector();
  k.expect("</LogProbs>", "</TransitionModel>", "<DIMENSION>");
  const size = k.int();
  k.expect("<NUMPDFS>");
  const mixtures = Array.from({ length: k.int() }, () => {
    k.token();
    k.expect("<GCONSTS>");
    k.vector();
    k.expect("<WEIGHTS>");
    const weights = k.vector();
    k.expect("<MEANS_INVVARS>");
    const means = k.matrix().values;
    k.expect("<INV_VARS>");
    const inverse = k.matrix().values;
    k.token();
    return { weights, means: means.map((v, i) => v / inverse[i]), logs: inverse.map((v) => Math.log(v)) };
  });
  return { phones, states: phones.map((phone) => entries[entryOf[phone]]), size, mixtures };
}

/** Rounds column `d` of `rows` to one of 256 values, evenly spread over nearly all of what occurs. */
function round(values, size, d) {
  const rows = values.length / size;
  const column = Float32Array.from({ length: rows }, (_, i) => values[i * size + d]);
  const sorted = column.toSorted();
  const [low, high] = [sorted[Math.floor(rows * 0.0005)], sorted[Math.floor(rows * 0.9995)]];
  const step = (high - low) / 255;
  return { low, step, rounded: Uint8Array.from(column, (v) => Math.max(0, Math.min(255, Math.round((v - low) / step)))) };
}

// The pronunciations

const VOWEL = { "َ": "َ", "ُ": "ُ", "ِ": "ِ", "ً": "َ", "ٌ": "ُ", "ٍ": "ِ" };
const SHORT = ["َ", "ُ", "ِ"];
const ECHOED = ["ق", "ط", "ب", "ج", "د"];
/** Where the Simple text parts a word in its own way, "O son of my mother" and "and if": the sounds at which it does. */
const PARTED = { "20:94 يَا": [2, -4], "72:16 وَأَن": [4] };
const isWord = (text) => /[\u0621-\u064a\u0671]/.test(text);
/** Marks of recitation, which the two copies of the Uthmani text set differently. */
const bare = (word) => word.replace(/[\u06ed\u06e2\u0640]/g, "");

function versesOf(text) {
  const verses = new Map();
  for (const line of text.split(/\r?\n/)) {
    const [, surah, ayah, words] = /^(\d+)\|(\d+)\|(.+)$/.exec(line.trimEnd()) ?? [];
    if (!words) continue;
    const isOpened = ayah === "1" && surah !== "1" && surah !== "9";
    verses.set(`${surah}:${ayah}`, words.split(/\s+/).slice(isOpened ? 4 : 0).filter(isWord));
  }
  return verses;
}

/** Other ways to say a word of the Simple text: with a pause after it, without one, and after a pause. */
function* alsoSaid(simple, uthmani, said) {
  const text = simple.replace(/[^\u0621-\u0652]/g, "");
  const mark = /(\u064b)[اى]?$|([\u064c-\u0650])$/.exec(text)?.slice(1).find(Boolean);
  const vowel = mark && VOWEL[mark];
  const isTanween = mark && !SHORT.includes(mark);
  const isTa = /ة[\u064b-\u0650]$/.test(text);
  // Listed with a vowel that isn't its own, it leads over to the word after it.
  const isJoined = SHORT.includes(said.at(-1)) && said.at(-1) !== vowel;
  if (vowel && !isJoined) {
    // The word up to its last vowel, whichever ending it was listed with.
    let end = said.length;
    const at = said.lastIndexOf(vowel);
    if (at >= said.length - 2 && at > 1) end = at;
    else if (said.at(-1) === "ڇ") end--;
    const stem = said.slice(0, end);
    if (isTa && ["ه", "ت"].includes(stem.at(-1))) stem[stem.length - 1] = "ت";
    const last = stem.at(-1);
    const paused = isTa ? [...stem.slice(0, -1), "ه"] : stem;
    if (mark === "ً" && !isTa) yield [...stem, vowel, "ا+"];
    else yield paused;
    if (ECHOED.includes(last?.[0]) && mark !== "ً") yield [...paused, "ڇ"];
    yield [...stem, vowel];
    if (isTanween) {
      yield [...stem, vowel, "ن"];
      yield [...stem, vowel, "ں+"];
    }
  }
  if (uthmani.startsWith("ٱ") && said[0] !== "ء") for (const v of /^ٱل/.test(uthmani) ? ["َ"] : ["ِ", "ُ"]) yield ["ء", v, ...said];
}

function pronunciations(phoneIds) {
  const listed = new Map();
  for (const line of read("quran_hafs.dict").toString("utf8").split(/\r?\n/)) {
    if (!line) continue;
    const columns = line.split("\t");
    const word = bare(columns[0]);
    listed.set(word, [...(listed.get(word) ?? []), columns.at(-1).split(" ")]);
  }
  const uthmani = versesOf(read("uthmani.txt").toString("utf8"));
  const simple = versesOf(readFileSync(new URL("src/quran/quran-simple.txt", root), "utf8"));
  /** Every word of the Simple text, with its pronunciations as text. */
  const table = new Map();
  const add = (word, said) => (table.get(word) ?? table.set(word, new Set()).get(word)).add(said.join(" "));
  const consonants = (word) => bare(word).normalize("NFD").replace(/[^\u0628-\u0647]|[ةىـ]/g, "").replace(/ل+/g, "ل");
  for (const [ref, words] of simple) {
    let next = 0;
    const old = uthmani.get(ref);
    for (let i = 0; i < words.length; i++) {
      const word = old[next++];
      const all = listed.get(bare(word));
      const cuts = PARTED[`${ref} ${words[i]}`];
      if (cuts) {
        for (const said of all) [0, ...cuts].forEach((cut, k) => add(words[i + k], said.slice(cut, cuts[k])));
        i += cuts.length;
        continue;
      }
      // The Simple text writes a vocative as a word of its own: "ya", "wa-ya", "ha".
      const isSplit = /^(وَ)?[يه]َا$/.test(words[i]) && consonants(word) !== consonants(words[i]);
      if (isSplit) {
        for (const said of all) {
          const cut = said.indexOf("ا+") + 1;
          if (!cut) throw new Error(`${word} has no long vowel to part it at`);
          add(words[i], said.slice(0, cut));
          add(words[i + 1], said.slice(cut));
          for (const more of alsoSaid(words[i + 1], "", said.slice(cut))) add(words[i + 1], more);
        }
        i++;
      } else {
        if (consonants(word) !== consonants(words[i])) console.warn("check", ref, words[i], word);
        for (const said of all) {
          add(words[i], said);
          for (const more of alsoSaid(words[i], word, said)) add(words[i], more);
        }
      }
    }
    if (next !== old.length) throw new Error(`the words of ${ref} do not match`);
  }
  const letter = (phone) => {
    const id = phoneIds.get(phone);
    if (!id) throw new Error(`unknown sound ${phone}`);
    return String.fromCharCode(LETTERS + id);
  };
  console.log(table.size, "words,", [...table.values()].reduce((sum, said) => sum + said.size, 0), "pronunciations");
  return [...table].map(([word, said]) => `${word.normalize("NFC")}\t${[...said].map((s) => s.split(" ").map(letter).join("")).join(" ")}`).join("\n");
}

/** Sounds are written as the letters from here. */
const LETTERS = 0x30;

const MIDDLE = 1;
/** The mixture that each sound has most often in its middle; the best of them tells how well a moment fits any speech. */
function commonest({ start, nodes, sets }, counts, phoneIds, silent) {
  const mixtureOf = (...asked) => {
    let at = start;
    while (at >= 0) {
      const [place, set, yes, no] = nodes.slice(4 * at, 4 * at + 4);
      at = sets[set].includes(place < 0 ? MIDDLE : asked[place]) ? yes : no;
    }
    return -1 - at;
  };
  const sounds = [...phoneIds.values()].filter((id) => id > 0 && !silent.includes(id));
  return [...phoneIds].flatMap(([phone, id]) => {
    if (!sounds.includes(id)) return [];
    const middle = new Set(sounds.flatMap((left) => sounds.map((right) => mixtureOf(left, id, right))));
    const [most] = Object.entries(counts[phone]).filter(([mixture]) => middle.has(Number(mixture))).sort(([, a], [, b]) => b - a);
    return [Number(most[0])];
  });
}

// All of it in one file: the length of the description, the description as JSON, and then the numbers it tells about.

const open = unzip(read("quran_hafs_acoustic.zip"));
const { phones, states, size, mixtures } = readModel(open("model/final.alimdl"));
const lda = new Kaldi(open("model/lda.mat")).matrix();
const phoneIds = new Map(
  open("model/phones.txt")
    .toString("utf8")
    .trim()
    .split("\n")
    .map((line) => line.split(/\s+/))
    .map(([phone, id]) => [phone, Number(id)]),
);
const [silence, other] = ["sil", "spn"].map((phone) => phoneIds.get(phone));
const tree = readTree(open("model/tree"));
const counts = JSON.parse(open("model/phone_pdf.counts").toString("utf8"));
const flat = (key) => Float32Array.from(mixtures.flatMap((m) => [...m[key]]));
const [means, logs] = [flat("means"), flat("logs")];
const columns = [means, logs].map((values) => Array.from({ length: size }, (_, d) => round(values, size, d)));
const kinds = [...new Set(states.map((s) => JSON.stringify(s)))];

const description = {
  source: `https://huggingface.co/Quran-Lab/mfa-quran-hafs/tree/${REVISION}`,
  license: "Apache-2.0. Changed: rounded, and the pronunciations arranged by the words of Tanzil's Simple text.",
  size,
  spliced: lda.columns,
  silence,
  other,
  /** The states of each kind of sound, and which kind every sound is. */
  kinds: kinds.map((k) => JSON.parse(k)),
  kindOf: [0, ...phones.map((_, i) => kinds.indexOf(JSON.stringify(states[i])))],
  tree,
  speech: commonest(tree, counts, phoneIds, [silence, other]),
  gaussians: mixtures.map((m) => m.weights.length),
  means: columns[0].map(({ low, step }) => [low, step]),
  logs: columns[1].map(({ low, step }) => [low, step]),
  letters: LETTERS,
  words: pronunciations(phoneIds),
};
const text = Buffer.from(JSON.stringify(description));
const padded = Buffer.concat([text, Buffer.alloc((4 - (text.length % 4)) % 4, " ")]);
const length = Buffer.alloc(4);
length.writeUInt32LE(padded.length);
const weights = Uint8Array.from(mixtures.flatMap((m) => [...m.weights].map((w) => Math.min(255, Math.round(-32 * Math.log(w))))));
const whole = Buffer.concat([length, padded, Buffer.from(lda.values.buffer), weights, ...columns.flat().map((c) => c.rounded)]);
const packed = gzipSync(whole, { level: constants.Z_BEST_COMPRESSION });
mkdirSync(new URL("public/quran/", root), { recursive: true });
writeFileSync(new URL("public/quran/aligner.bin", root), packed);
console.log(`${(whole.length / 1e6).toFixed(1)} MB, packed ${packed.length} bytes, sha256 ${createHash("sha256").update(packed).digest("hex")}`);
