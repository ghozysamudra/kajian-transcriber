// Downloads the three TinyASR speech models (Indonesian, Arabic, English) and the speech detector to public/models/, so
// that the app serves them itself and the browser never talks to anyone else. Each file is checked against its SHA-256
// and stored in parts of at most 16 MB: some static hosts (Cloudflare, for one) refuse files over 25 MB.

import { createHash } from "node:crypto";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";

const root = new URL("..", import.meta.url);
const { source, partSize, files } = JSON.parse(await readFile(new URL("src/models/manifest.json", root), "utf8"));
const out = new URL("public/models/", root);
await mkdir(out, { recursive: true });

const parts = (name, size) =>
  Array.from({ length: Math.ceil(size / partSize) }, (_, i) => ({
    url: new URL(`${name}.${i}.bin`, out),
    from: i * partSize,
    to: Math.min(size, (i + 1) * partSize),
  }));
const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

async function present(name, { size, sha256: expected }) {
  const list = parts(name, size);
  const sizes = await Promise.all(list.map((p) => stat(p.url).then((s) => s.size, () => -1)));
  if (!list.every((p, i) => sizes[i] === p.to - p.from)) return false;
  return sha256(Buffer.concat(await Promise.all(list.map((p) => readFile(p.url))))) === expected;
}

async function download(name, entry) {
  const label = `${name.padEnd(3)} ${(entry.size / 1e6).toFixed(1).padStart(5)} MB`;
  if (await present(name, entry)) return console.log(`${label}  already there`);
  for (let attempt = 1; ; attempt++) {
    try {
      const response = await fetch(`${source}/${entry.file}`);
      if (!response.ok) throw new Error(`${response.status} ${response.statusText}`);
      const bytes = Buffer.from(await response.arrayBuffer());
      if (sha256(bytes) !== entry.sha256) throw new Error("the checksum does not match");
      await Promise.all(parts(name, entry.size).map((p) => writeFile(p.url, bytes.subarray(p.from, p.to))));
      return console.log(`${label}  downloaded`);
    } catch (error) {
      if (attempt === 3) throw new Error(`Could not download ${source}/${entry.file}: ${error.message}`);
    }
  }
}

const results = await Promise.allSettled(Object.entries(files).map(([name, entry]) => download(name, entry)));
for (const r of results) if (r.status === "rejected") console.error(r.reason.message);
if (results.some((r) => r.status === "rejected")) process.exitCode = 1;
