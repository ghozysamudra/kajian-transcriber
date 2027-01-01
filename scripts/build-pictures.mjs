// Draws the pictures that show what the app can do, with the look of the launch video:
//
//   public/og.png                                 shown with links to the site, and in the README
//   src/app/pictures/v<version>-<language>.webp   one for every major version, shown on the changelog page
//
//   node scripts/build-pictures.mjs            all of them
//   node scripts/build-pictures.mjs og 1.4     only these
//
// What the tiles of a version say is in src/app/releases.ts, which also tells it to those who don't see the picture.
// Needs Chromium (CHROMIUM=<path> if it has another name) and ffmpeg.

import { execFile } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { promisify } from "node:util";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { RELEASES } from "../src/app/releases.ts";
import { citation } from "../src/quran/surahs.ts";

const ROOT = join(import.meta.dirname, "..");
const font = (path) => `url("file://${join(ROOT, path)}")`;

const LOOK = `
  @font-face { font-family: Jakarta; font-weight: 200 800; src: ${font("node_modules/@fontsource-variable/plus-jakarta-sans/files/plus-jakarta-sans-latin-wght-normal.woff2")}; }
  @font-face { font-family: Cairo; font-weight: 200 1000; src: ${font("node_modules/@fontsource-variable/cairo/files/cairo-arabic-wght-normal.woff2")}; }
  @font-face { font-family: Mushaf; src: ${font("src/fonts/lpmq-isep-misbah.woff2")}; }
  :root { --ink: #1b1b1b; --paper: #f4f4f4; --orange: #f6821f; --blue: #6ba6f7; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { position: relative; overflow: hidden; background: var(--ink); color: var(--ink); font: 800 39px/1.06 Jakarta; letter-spacing: -.035em; word-spacing: .06em; }
  b { font-weight: inherit; }
  ul { position: absolute; inset: 36px 48px auto; display: grid; list-style: none; }
  li { display: flex; border-radius: 22px; text-wrap: balance; }
  li span { white-space: nowrap; }
  svg { display: block; flex: none; }
  footer { position: absolute; inset: auto 0 0; display: flex; align-items: center; gap: 24px; padding: 0 48px; }
  footer > svg { width: 100px; height: 100px; }
  footer div { flex: 1; font-size: 52px; }
  footer small { display: block; margin-top: 11px; font-size: 27px; font-weight: 600; letter-spacing: -.015em; word-spacing: 0; }
  footer b { border-radius: 15px; background: var(--ink); color: var(--paper); letter-spacing: -.03em; }
`;

const LOGO = `<svg viewBox="0 0 32 32"><rect width="32" height="32" rx="7" fill="#1b1b1b" /><rect x="6" y="8" width="20" height="4" rx="2" fill="#f6821f" /><rect x="6" y="14" width="13" height="4" rx="2" fill="#f4f4f4" /><rect x="21" y="14" width="5" height="4" rx="2" fill="#6ba6f7" /><rect x="9" y="20" width="14" height="4" rx="2" fill="#f4f4f4" /></svg>`;

/** An icon of the app, its lines as strong as the letters beside it. */
async function icon(name, size, weight = "Outline") {
  const { default: Icon } = await import(`reicon-react/icons/${name}`);
  return renderToStaticMarkup(createElement(Icon, { size, weight, strokeWidth: 2.3 }));
}

/** Lines don't end at the hyphen of "Al-Qur’an" and the like. */
const written = (text) => `<p>${text.replace(/\S+-\S+/g, "<span>$&</span>")}</p>`;

// The app as a whole

const FEATURES = [
  ["orange", "Soundwave", "Indonesia, Arab, Inggris"],
  ["paper", "BookOpen", "Ayat Al-Qur’an dikenali"],
  ["blue", "Language", "Subtitle dua bahasa"],
  ["blue", "Pen", "Koreksi, cari, ganti teks"],
  ["orange", "Scissors", "Garis waktu banyak jalur"],
  ["paper", "Palette2", "Atur gaya subtitle"],
  ["paper", "Layers2", "Latar, gambar, dan teks"],
  ["blue", "Res4k", "Ekspor video sampai 4K"],
  ["orange", "Cc", "SRT, VTT, ASS, TXT, Word"],
];

async function drawApp() {
  const tiles = await Promise.all(FEATURES.map(async ([color, name, text]) => `<li style="background: var(--${color})">${await icon(name, 54)}${written(text)}</li>`));
  return {
    lang: "id",
    width: 1200,
    height: 630,
    css: `
      ul { grid: repeat(3, 128px) / repeat(3, 1fr); gap: 14px; }
      li { align-items: center; gap: 20px; padding: 0 22px; font-size: 33px; }
      footer { height: 154px; background: var(--orange); }
      footer b { padding: 13px 24px 18px; font-size: 40px; }`,
    body: `<ul>${tiles.join("")}</ul><footer>${LOGO}<div>Kajian Transcriber<small>Kajian jadi teks dan subtitle, tanpa diunggah.</small></div><b>srt.syameela.id</b></footer>`,
  };
}

// Every major version: in the large tile what is new as the app shows it, and four more features beside it

/** A verse from the app's own copy of the Qur'an, with its number as the font of the Mushaf wants it. */
function verse(surah, ayah) {
  const line = readFileSync(join(ROOT, "src/quran/quran-simple.txt"), "utf8").split(/\r?\n/).find((l) => l.startsWith(`${surah}|${ayah}|`));
  return [...line.split("|")[2].split(" "), String(ayah).replace(/\d/g, (digit) => "٠١٢٣٤٥٦٧٨٩"[digit])];
}

/** The sound of a word. */
const sound = (...heights) => `<i>${heights.map((height) => `<s style="height: ${height}%"></s>`).join("")}</i>`;

const languages = () => `
  <ol class="languages">
    <li>${sound(36, 74, 100, 58, 82, 40)}ilmu</li>
    <li style="color: var(--orange)">${sound(52, 100, 66, 30, 70, 46)}<b lang="ar">عِلْم</b></li>
    <li style="color: var(--blue)">${sound(44, 88, 56, 100, 62, 34)}knowledge</li>
  </ol>`;

const recitation = (lang) => {
  const [a, b, c, d, number] = verse(94, 6);
  return `<div class="verse"><p lang="ar" dir="rtl">${a} ${b} <b>${c}</b><br>${d} ${number}</p>${citation({ surah: 94, ayah: 6, last: 6 }, lang).slice(1, -1)}</div>`;
};

const layers = () => `
  <div class="layers">
    <i></i>
    <i><svg viewBox="0 0 264 160"><g fill="#f4f4f4" stroke="#f4f4f4" stroke-width="10" stroke-linejoin="round"><circle cx="72" cy="50" r="14" /><path d="M0 150 84 92l50 36 60-64 70 72v24H0Z" /></g></svg></i>
    <i><s></s><s></s></i>
  </div>`;

const ownText = async (lang) => `<div class="own">${lang === "id" ? "Teks<br>Anda" : "Your<br>text"}<i></i><i></i><i></i><i></i>${await icon("Cursor", 64, "Filled")}</div>`;

/** Layers on their tracks, the sound of the recording below them, and the playhead, where one of them is split. */
const timeline = async () => `
  <div class="timeline">
    <ol><li style="left: 0; width: 150px">${await icon("Text", 32)}</li><li style="left: 236px; width: 164px">${await icon("Text", 32)}</li></ol>
    <ol class="split"><li style="left: 44px; width: 152px">${await icon("Film", 32)}</li><li style="left: 204px; width: 128px">${await icon("Film", 32)}</li></ol>
    ${sound(30, 62, 88, 46, 70, 100, 58, 34, 76, 92, 50, 28, 64, 96, 72, 40, 84, 56, 100, 66, 36, 78, 48, 90, 60, 32, 74, 44)}
    <b>${await icon("Scissors", 40)}</b>
  </div>`;

const ARABIC = `<div class="arabic" lang="ar">ض</div>`;
const FRAMES = `<div class="frames"><i></i><i></i><i></i></div>`;
const NUMBER = `<div class="number"><i></i>48<i></i></div>`;

const DRAWINGS = {
  "1.0": [languages, "Lock", "Pen", "Palette2", "Film"],
  "1.1": [recitation, "BookBookmark", "Timer2", "Language", "TextSquare"],
  "1.2": [layers, FRAMES, "Res4k", "DocText", "Undo3"],
  "1.3": [ownText, NUMBER, "Search4", "Star", "Sparkles"],
  "1.4": [timeline, "Subtitles", "BookOpen", ARABIC, "ArchiveDown"],
};

const COLORS = ["orange", "blue", "paper"];

async function drawRelease({ version, picture }, lang, at) {
  const own = COLORS[at % 3];
  const others = COLORS.filter((color) => color !== own);
  const [scene, ...above] = DRAWINGS[version];
  const [title, ...texts] = picture[lang];
  const tiles = await Promise.all(
    texts.map(async (text, i) => `<li style="background: var(--${others[i % 3 ? 1 : 0]})">${above[i].startsWith("<") ? above[i] : await icon(above[i], 60)}${written(text)}</li>`),
  );
  return {
    lang,
    width: 1200,
    height: 675,
    css: `
      ul { grid: repeat(2, 214px) / 424px 1fr 1fr; gap: 18px; }
      ul > li { flex-direction: column; justify-content: space-between; align-items: start; padding: 24px 26px; }
      ul > .new { grid-row: 1 / 3; align-items: stretch; padding: 12px 12px 24px; }
      .new > p { padding: 0 14px; font-size: 43px; }
      .new > div { display: grid; place-content: center; height: 302px; border-radius: 10px; overflow: hidden; background: var(--ink); color: var(--paper); }

      .languages li { align-items: center; gap: 22px; height: 80px; font-size: 48px; }
      .languages b { font-family: Cairo; letter-spacing: 0; }
      .languages i { display: flex; align-items: center; gap: 6px; height: 54px; }
      .languages s { width: 6px; border-radius: 3px; background: currentColor; }

      .verse { text-align: center; font-size: 27px; font-weight: 600; letter-spacing: -.015em; color: var(--blue); }
      .verse p { margin-bottom: 4px; font: 400 64px/1.65 Mushaf; letter-spacing: 0; word-spacing: 0; color: var(--paper); }
      .verse b { color: var(--orange); }

      .layers { position: relative; width: 264px; height: 160px; transform: rotateX(-14deg) rotateY(-42deg); transform-style: preserve-3d; }
      .layers i { position: absolute; inset: 0; display: grid; border-radius: 20px; overflow: hidden; background: var(--orange); }
      .layers i:first-child { background: linear-gradient(135deg, var(--blue), #2f63c4); transform: translateZ(-116px); }
      .layers i:last-child { align-content: end; justify-items: center; gap: 9px; padding-bottom: 17px; border: 5px solid var(--paper); background: rgb(27 27 27 / .35); transform: translateZ(116px); }
      .layers s { width: 168px; height: 15px; border-radius: 8px; background: var(--paper); }
      .layers s + s { width: 108px; }

      .own { position: relative; top: -12px; padding: 10px 24px 18px; outline: 5px solid var(--blue); font-size: 88px; line-height: 1; }
      .own i { position: absolute; width: 25px; height: 25px; margin: -15px; border: 5px solid var(--blue); border-radius: 8px; background: var(--paper); }
      .own i:nth-of-type(1) { left: 0; top: 0; } .own i:nth-of-type(2) { right: 0; top: 0; }
      .own i:nth-of-type(3) { left: 0; bottom: 0; } .own i:nth-of-type(4) { right: 0; bottom: 0; }
      .own svg { position: absolute; left: 100%; top: 100%; margin: -7px; overflow: visible; color: var(--paper); stroke: var(--ink); stroke-width: 2; paint-order: stroke; }

      .timeline { position: relative; }
      .timeline ol { position: relative; width: 400px; height: 56px; margin-bottom: 12px; }
      .timeline li { position: absolute; height: 56px; align-items: center; padding: 0 14px; border-radius: 12px; background: var(--paper); color: var(--ink); }
      .timeline .split li { background: var(--orange); }
      .timeline > i { display: flex; align-items: center; justify-content: space-between; height: 76px; padding: 0 16px; color: var(--blue); }
      .timeline s { width: 7px; border-radius: 4px; background: currentColor; }
      .timeline > b { position: absolute; left: 197px; top: 54px; bottom: 30px; width: 6px; border-radius: 3px; background: var(--paper); box-shadow: 0 0 0 5px var(--ink); }
      .timeline > b svg { position: absolute; left: 50%; bottom: 100%; margin: 0 -20px 4px; }

      .arabic { display: grid; place-content: center; width: 72px; height: 60px; border-radius: 15px; background: var(--ink); color: var(--paper); font: 700 42px/1 Cairo; letter-spacing: 0; }

      .frames { display: flex; align-items: center; gap: 12px; height: 60px; }
      .frames i { width: 60px; height: 60px; border: 6px solid; border-radius: 12px; }
      .frames i:first-child { width: 92px; height: 54px; }
      .frames i:nth-child(2) { width: 36px; }
      .frames i:last-child { width: 54px; height: 54px; }

      .number { display: flex; align-items: center; gap: 18px; height: 60px; padding: 0 18px; border-radius: 15px; background: var(--ink); color: var(--paper); }
      .number i { width: 24px; height: 24px; background: linear-gradient(currentColor, currentColor) center / 24px 5px no-repeat; }
      .number i:last-child { background: linear-gradient(currentColor, currentColor) center / 24px 5px no-repeat, linear-gradient(currentColor, currentColor) center / 5px 24px no-repeat; }

      footer { height: 157px; background: var(--${own}); }
      footer b { padding: 9px 26px 17px; font-size: 76px; line-height: 1; }`,
    body: `<ul><li class="new" style="background: var(--${own})"><div>${await scene(lang)}</div>${written(title)}</li>${tiles.join("")}</ul><footer>${LOGO}<div>Kajian Transcriber<small>srt.syameela.id</small></div><b>v${version}</b></footer>`,
  };
}

// From page to file

const temporary = mkdtempSync(join(tmpdir(), "kajian-pictures-"));
const run = promisify(execFile);
/** Flat colors and the edges between them need no more than these: a third of the file. */
const PNG = ["-lavfi", "split[a][b];[a]palettegen=reserve_transparent=0[p];[b][p]paletteuse=dither=none"];
const WEBP = ["-c:v", "libwebp", "-lossless", "1", "-quality", "75"];

async function save({ lang, width, height, css, body }, file, pixels) {
  const page = join(temporary, `${Math.random()}.html`);
  writeFileSync(page, `<!doctype html><html lang="${lang}"><meta charset="utf-8"><style>${LOOK}body { width: ${width}px; height: ${height}px; }${css}</style><body>${body}</body></html>`);
  await run(process.env.CHROMIUM ?? "chromium", [
    ...["--headless", "--allow-file-access-from-files", "--hide-scrollbars", `--user-data-dir=${page}.profile`],
    ...[`--force-device-scale-factor=${pixels / width}`, `--window-size=${width},${height}`, `--screenshot=${page}.png`, `file://${page}`],
  ]);
  await run("ffmpeg", ["-v", "error", "-y", "-i", `${page}.png`, ...(file.endsWith(".png") ? PNG : WEBP), file]);
  console.log(`${relative(ROOT, file)}  ${Math.round(statSync(file).size / 1024)} KB`);
}

const wanted = process.argv.slice(2);
const isWanted = (name) => !wanted.length || wanted.includes(name);
const tasks = [];
if (isWanted("og")) tasks.push(async () => save(await drawApp(), join(ROOT, "public/og.png"), 2400));
mkdirSync(join(ROOT, "src/app/pictures"), { recursive: true });
for (const [at, release] of RELEASES.filter(({ picture }) => picture).reverse().entries()) {
  if (!isWanted(release.version)) continue;
  for (const lang of ["id", "en"]) tasks.push(async () => save(await drawRelease(release, lang, at), join(ROOT, `src/app/pictures/v${release.version}-${lang}.webp`), 1920));
}
await Promise.all([1, 2, 3].map(async () => { for (let task; (task = tasks.shift()); ) await task(); }));
rmSync(temporary, { recursive: true });
