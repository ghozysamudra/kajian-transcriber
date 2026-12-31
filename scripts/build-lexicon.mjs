// Builds src/pipeline/words.{id,en}.txt from wordfreq's Indonesian and English frequency tables (Zipf scale).
// Usage: node scripts/build-lexicon.mjs wf_id.json wf_en.json
import { readFileSync, writeFileSync } from "node:fs";

const [id, en] = process.argv.slice(2, 4).map((f) => JSON.parse(readFileSync(f, "utf8")));
const latin = /^[a-z][a-z'-]*$/;
// A word both lists have goes to the language it is more typical of; close calls ("website", "video") go to both.
const pick = (own, other, margin) =>
  Object.entries(own)
    .filter(([w, z]) => latin.test(w) && w.length > 1 && z >= 3 && z >= (other[w] ?? 0) - margin)
    .map(([w]) => w)
    .sort();
// Everyday Indonesian roots that wordfreq only has with a prefix or not at all ("anjur", "sindir").
const roots = readFileSync(new URL("indonesian-roots.txt", import.meta.url), "utf8").trim().split("\n");
const out = { id: [...new Set([...pick(id, en, 0.35), ...roots])].sort(), en: pick(en, id, 0.35) };
for (const [lang, words] of Object.entries(out)) {
  writeFileSync(new URL(`../src/pipeline/words.${lang}.txt`, import.meta.url), words.join("\n"));
  console.log(lang, words.length, "words");
}
