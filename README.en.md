# Kajian Transcriber

[Bahasa Indonesia](README.md) · **English**

[![Kajian Transcriber turns kajian into text and subtitles, without uploading them. Indonesian, Arabic and English; recognizes Quran verses; translates subtitles; correct, find and replace text; cut recordings; subtitle styles; backgrounds, images and texts; export videos in up to 4K; SRT, VTT, ASS, TXT and Word.](public/og.png)](https://srt.syameela.id/)

**[Open the app](https://srt.syameela.id/)** · Version 1.4 ([changelog](https://srt.syameela.id/changelog))

Turns a long recording that mixes Indonesian, Arabic and English into a transcript and subtitles. Everything runs in the
browser with WebAssembly: the recording never leaves the device.

Speech recognition is by [TinyASR](https://huggingface.co/TelegramMessenger/TinyASR), the interface is
[Kumo UI](https://kumo-ui.com).

## Run it on your computer

```sh
npm install
npm run dev
```

Then open <http://localhost:5173>. This needs Node 22.12 or newer.

The first start downloads the three TinyASR models and a speech detector (98 MB) to `public/models/` and checks them
against their checksums. From then on nothing needs the internet. Two more models are already in this repository: the one
that finds the times of verses (7 MB, in `public/quran`) and the one that corrects Arabic words (4 MB, in
`public/arabic`).

## What it does

- **Opens audio and video.** MP3, M4A, WAV, FLAC, OGG, Opus, MP4, MOV, MKV, WebM, MTS. The sound of a video is read
  directly, without converting it. AVI, WMV and FLV cannot be read in a browser.
- **Transcribes all three languages.** Text appears while it works. A transcription can be stopped and continued later.
- **Has a mode of its own for murottal.** For a recording that is a recitation from start to end, choose Murottal before
  the file. The verses are recognized and put in place while the transcription runs, and listed one by one: change the
  surah, the number of a verse or its times, add one that was not heard, and undo all of it. Only the Arabic model is
  downloaded (44 MB instead of 102 MB).
- **Lets you correct the text.** Click a word to hear it. Select words to edit them, or to have them heard again as
  another language. Words the models were unsure of are underlined with dots. Find and replace covers the whole
  transcript, and everything can be undone.
- **Cuts the recording.** Zoom the timeline in until you see word by word, also by pinching on a trackpad, split at the
  playhead, and delete the parts you don't need. Subtitles move along, and every export follows the cut. The file itself
  stays as it is, so a deleted part can always be restored.
- **Arranges everything on tracks.** Texts, images and videos are bars on the timeline, above or below the recording. Drag
  them to another time or track, drag their ends, or split them at the playhead. The ends of the recording's parts can be
  dragged too.
- **Regenerates subtitles.** The whole recording, or only one part, is heard again, for example with other languages. The
  old text stays until this is done, and can be brought back.
- **Recognizes quotations of the Quran.** The app suggests the surah and ayah of a recitation it finds. Once you agree,
  the words are replaced with the Tanzil text with all its vowel signs, and a reference if you want one. You can also look
  up the verse for words you select. The search runs in the browser.
- **Makes subtitles of the length you want.** Set the most words or the most characters shown at a time, one or two
  lines, and where a new subtitle starts. Single subtitles can be split, joined and edited.
- **Shows verses as a mushaf does.** Choose any of the six Tanzil Quran texts (Simple, Simple Plain, Simple Minimal,
  Simple Clean, Uthmani and Uthmani Minimal) or the IndoPak / Indonesian Standard Mushaf text (Kemenag RI), with or
  without pause marks; Uthmani and pause marks use the font of the Madinah Mushaf (KFGQPC Hafs V3), IndoPak uses LPMQ
  Isep Misbah, and other fonts that support all their signs (such as DigitalKhatt IndoPak) can be chosen too. Every verse has one subtitle with its number,
  an Indonesian or English translation — or both at once, with either set as main — and its reference; each can be turned off. The time of each word is found in the
  sound of the recitation itself, so the subtitle appears as soon as the reciter's voice is heard, is not cut up by
  breaths, and stays until the voice ends. If only a part of a verse is recited, for example because the recording starts
  in the middle of it, the translation is that of this part. Verses can also go by in shorter subtitles, while the
  translation stays until the verse is over.
- **Previews and styles them** on the video itself: fonts for Latin and Arabic letters (Arabic starts out in KFGQPC
  Uthman Taha Naskh, by the King Fahd Glorious Quran Printing Complex in Madinah), size, colors, outline, shadow, a box
  with its padding, a mark on the word being spoken, which goes back with a reciter who repeats a passage, and subtitles
  that fade in and out. Drag the subtitle to place it.
  Set how far an ayah is from its translation, or put them in different places, for example the ayah in the middle and the
  translation at the bottom; the verse reference can also be detached and moved freely, for example to the top.
- **Adds texts of your own,** such as a title, the speaker's name or your account. Every text has its own font, size,
  color, line height, letter spacing and alignment, and an outline, a shadow or a box; Arabic words in it have an Arabic
  font. Drag a text on the preview to move it, drag a corner for its size or a side for its width, and set when it's seen.
- **Adds a background, images and videos.** Choose a solid color or a gradient, then put logos, photos and videos in
  front of it as layers: drag them to move them, drag a corner to resize them, change their order, and set when each is
  seen. A dark gradient behind the subtitles keeps them easy to read on a bright picture. A video recording can also be
  placed in a 16:9, 9:16 or 1:1 frame. All of it is in the exported MP4.
- **Gives a recitation the sound of a studio murottal.** In Murottal mode, choose the reverb of a studio or a mosque, or an
  echo, and how strong it is. It is heard in the preview and saved in the MP4. The recording itself stays as it is.
- **Translates with your own Gemini API key (BYOK).** Translate Arabic, Indonesian or English transcripts into any of
  the three languages using a free Google AI Studio key, with an in-app step-by-step guide to create one. Translations
  live as separate editable tracks alongside the original transcript and work with preview and every export format.
- **Shows two languages together.** Turn on "Both languages" to put a translation below the original, or the other way
  around. They are matched sentence by sentence, are shown in the preview and in the list of subtitles, can be edited
  there, and are in every export: video, SRT, VTT, ASS, Word and text. The second text has a size and a color of its own.
  Verses of the Quran keep their own translation.
- **Keeps what you use most close at hand.** The settings nearly every video needs are together in one tab, and a star adds
  any other to them. A search finds all settings and features, such as exporting and translating, by their English or
  Indonesian name and by other words for them. Press `/` to search, and `?` to see all keyboard shortcuts.
- **Undoes and redoes** every change to the text, the subtitles and their look, the layers and the cuts, up to 200 steps
  while the transcript is open.
- **Exports** MP4 video up to 4K with the styled subtitles burned in (full recording or a clip, for both video and
  audio-only files), plus SRT, VTT, ASS (with fonts, colors and position), a Word document, which Google Docs opens too,
  and plain text, with or without times. A small recording is enlarged to 1080p, unless you choose another size, so that
  the subtitles on it are sharp.

Transcripts are kept in the browser. The recording is not copied. Chrome and Edge keep a link to the file,
so it opens again after a reload, sometimes after asking for permission. In Safari and Firefox, choose the file again.
Texts, images and videos you add are kept in the browser with the transcript.

When the data of the browser is cleared, its transcripts are gone too. So save a backup, from the list of transcripts or
from the Export menu. This `.kajian` file has everything but the recording: the text, translations, subtitles and their
look, cuts, and the images and videos you added. Open it on another device with "Open backup", or drop it on the start
page, then choose the recording again there. Opening a backup never replaces a transcript that is already there.

## How the languages are combined

A TinyASR model only knows its own language, and writes *something* for any speech it hears. So all three hear the whole
recording, and [`src/pipeline`](src/pipeline) decides what to believe:

1. **Listen.** A speech detector cuts the recording into blocks of about a minute, at pauses. Every model transcribes
   every block, and reports how certain it is of each word. Of Arabic words that sound alike, such as سارعوا and سارقوا,
   the one that fits the words around it is taken, by a model of Arabic phrases
   ([`phrases.rs`](engine/src/phrases.rs)) made from the Quran, the books of hadith and 65 other works.
2. **Choose** ([`fuse.ts`](src/pipeline/fuse.ts)). Certain words that are in the dictionary of a language speak for it,
   unknown ones against it. The Arabic model writes any speech in Arabic letters: "kecuali" becomes كاتشوالي. So each
   Arabic word is judged by how certain the model was, and by how usual the word is in its place
   ([`odds.ts`](src/pipeline/odds.ts)). The Indonesian and the Arabic text are also compared by sound
   ([`sound.ts`](src/pipeline/sound.ts)): "illa zilluhu" and إلا ظله have the same consonants and are no Indonesian words,
   so they are a quote. Changing language has a price, so the choice does not flicker.
3. **Listen again** ([`second-look.ts`](src/pipeline/second-look.ts)). Short Arabic or English phrases tend to vanish
   inside an Indonesian sentence. Where somebody speaks but the text is missing or doubtful, every model hears just that
   stretch once more. What comes back fills gaps, but does not replace real words, which were heard within their sentence.
   Phrases that speech models make up of noise, such as "Terima kasih", are dropped.
4. **Put together** ([`pick.ts`](src/pipeline/pick.ts), [`polish.ts`](src/pipeline/polish.ts)). Where the models take
   turns, words that both wrote are kept once, and words that fall in between are not lost. Capitals and full stops in
   the middle of a sentence are removed, and the text is split into paragraphs.

## What to expect

- **Speed.** An hour of kajian takes about 12 minutes on a 4-core server. A faster computer needs less.
- **Memory.** Up to about 2 GB while transcribing, less with fewer languages.
- **Languages.** The rules were tuned on 96 minutes of real kajian (17 lectures by two speakers) with written
  transcripts, and on recordings that mix the three languages or have Javanese in them. In 103 minutes of 20 kajian that
  they had not been tuned on, 16 of 13,069 Indonesian words came out as false Arabic, and 86 of 1,429 written Arabic
  words (6 %) did not match the transcript (wrong, missing from it, or false). Religious terms that keep turning up in
  the wrong script can be added to [`kajian-words.ts`](src/pipeline/kajian-words.ts).
- **Words.** In read sentences of all three languages, cut together, about 7 % of the Indonesian and English and 11 % of
  the Arabic words were wrong. Kajian are harder than read sentences: in the 20 unseen lectures above, 88 % of the
  Indonesian words matched the written transcript (the rest includes spoken fillers and rephrasing that transcribers
  leave out). Names, titles of books and quoted hadith need the most correcting. Check Quran and hadith against the
  source before publishing.
- **Browsers.** Tested in Chromium, Firefox and WebKit, the engine of Safari, on Linux. Not tested in Safari itself.
- **Quotations of the Quran.** In a test with verses whose letters were garbled on purpose by 6 %, the verse was found for
  97 % of quotations of 6 to 9 words, 77 % of those of 4 to 5 words and 26 % of those of 3 words. The ends of a quotation
  are sometimes off by a word or two, and hadith worded like a verse can be suggested too. So check every suggestion. The
  text follows the reading of Hafs from Asim.
- **Murottal.** In 20 recitations by eight reciters, every verse was recognized in order. In the first 100 seconds of each,
  half of 186 verses started within 0.12 seconds of the published times, nine out of ten within 0.4 seconds. What a
  reciter repeats within a verse is not written twice: the subtitle goes back with the voice. Recitations with much noise,
  several people, or a reading other than that of Hafs were hardly tested or not at all, so check the verses before
  publishing. Check the translation of verses that are recited in part, too: which part of it belongs to them is worked
  out from its length and its punctuation.
- **Times of verses.** In six measured recitations with published word times, half of 532 words were off by at most 0.03
  seconds, and nine out of ten by at most 0.13 seconds, after taking off the constant shift in the published times of each
  reciter (0.02 to 0.2 seconds). With strong artificial echo, about three quarters of the words were within 0.2 seconds.
  Very slow recitation with echo can still be off by more than a second. The model was made for the reading of Hafs; that of
  Ad-Duri was only tried on two short pieces. Two minutes of recitation take about five seconds on a 4-core server. It
  only works while the file is open and the verse has been placed.
- **Exported videos.** In 1080p with 30 pictures a second, High takes up to about 120 MB per minute and Standard half of
  that, and much less where little moves. Chrome and Edge save straight to disk. Safari and Firefox hold the file in memory,
  so a video of more than about 16 minutes gets a lower bitrate there in High, and one of more than about 6 on a phone.
- **Harakat.** Arabic is written without vowel signs, except verses, which have the text of the Quran.

## Put it on a server

The [site](https://srt.syameela.id/) is on Cloudflare Pages, which builds and publishes every push to
`main`. To do the same with a copy of this repository, set the build command to `npm run build` and the output directory
to `dist`.

`npm run build` writes a static site to `dist/` (about 120 MB, nearly all of it the models) that any other web server can
host too, at the root of a domain. No file is larger than 17 MB. Serve it over https: without it, browsers do not keep
the models and only decode some formats.

The built page has a Content Security Policy that only lets it talk to its own server, to the [Umami](https://umami.is)
server that counts visits to the site (`analytics.ghozy.web.id`), and, when you opt in to translate with your own API key,
to Google's Gemini API (`generativelanguage.googleapis.com`). Recordings never leave the device. Umami works without
cookies, and isn't told the names of recordings or the addresses of transcripts.

For a copy on a server of your own, remove the Umami line from `index.html`, `changelog.html` and `licenses.html`, or put
in your own and change its address in `vite.config.ts`.

## Work on it

| Folder                                                       | Contents                                                              |
| ------------------------------------------------------------ | --------------------------------------------------------------------- |
| `src/app`                                                    | The interface                                                         |
| `src/state`                                                  | The open transcript, undo, playback, saved transcripts                |
| `src/pipeline`                                               | Combining languages, subtitles, search                                |
| `src/asr`, `src/media`, `src/models`                         | Speech workers, reading files, downloading models                     |
| `src/quran`                                                  | The Quran, its translations, finding quotations, following recitation |
| `src/timing`                                                 | Finding the time of every word of a verse in its recitation           |
| `src/translate`                                              | Sentence segmentation, Gemini BYOK REST client, translation config    |
| `src/style`, `src/export`                                    | Subtitle styles and fonts, file formats                               |
| `src/scene`                                                  | The background and the layers: their place, size and times            |
| `engine`                                                     | The WebAssembly engine: TinyASR's Rust code, and Arabic corrections   |

`npm test` runs the tests, `npm run typecheck` the type check.

For a new version, change it in `package.json` (`npm version --no-git-tag-version 1.4.0`) and describe it at the top of
[`src/app/releases.ts`](src/app/releases.ts), in both languages. The site shows both; a test checks that they match. A
major version, such as 1.4, also has a picture: write there what its tiles say, choose their icons in
[`scripts/build-pictures.mjs`](scripts/build-pictures.mjs), and run that script. It draws `public/og.png` too.

The built engine is part of the project (`public/engine`). To build it again, install [Rust](https://rustup.rs), run
`rustup target add wasm32-unknown-unknown`, then `engine/build.sh`. The model for the times of verses
(`public/quran/aligner.bin`) is made by [`scripts/build-aligner.mjs`](scripts/build-aligner.mjs), and the model of Arabic
phrases (`public/arabic/phrases.bin`) by [`scripts/build-phrases.mjs`](scripts/build-phrases.mjs). Each lists the files it
needs at the top. Arabic expressions that are often said in kajian, but still come out wrong, can be added to
[`arabic-formulas.txt`](scripts/arabic-formulas.txt) before the model is made again.

## Licenses

TinyASR is under the Apache License 2.0, and so is
[mfa-quran-hafs](https://huggingface.co/Quran-Lab/mfa-quran-hafs) by Quran-Lab, from which the model for the times of
verses is made. The word lists in `src/pipeline` come from
[wordfreq](https://github.com/rspeer/wordfreq) and are under CC BY-SA 4.0
([details](src/pipeline/words.LICENSE.md)). The model of Arabic phrases in `public/arabic` is made from
[Arabic Wikisource](https://ar.wikisource.org), [hadith-api](https://github.com/fawazahmed0/hadith-api), Tanzil's text and
wordfreq, and is under CC BY-SA 4.0 too ([details](src/licenses/arabic-phrases.txt)). The Tanzil Quran texts in
`src/quran/quran-*.txt` (Simple through Uthmani Minimal) come from the
[Tanzil Project](https://tanzil.net), are under CC BY 3.0 and must not be changed. The IndoPak text in
`src/quran/quran-indopak.txt` comes from the Indonesian Standard Mushaf by the Lajnah Pentashihan Mushaf Al-Qur'an,
Indonesian Ministry of Religious Affairs ([details](src/licenses/kemenag-quran.txt)). Its two translations, by the
Indonesian Ministry of Religious Affairs and Saheeh International, come from [QuranEnc.com](https://quranenc.com). They
must not be changed either, and have to follow the latest version: replace the CSV file, then the version in
`src/quran/meaning.ts`, `src/app/works.ts` and `src/licenses/quranenc.txt`. The fonts KFGQPC Uthman Taha Naskh and KFGQPC
Hafs V3 in `src/fonts` come from the [King Fahd Glorious Quran Printing Complex](https://qurancomplex.gov.sa/fonts). They
can be distributed free of charge, but must not be sold or changed, so they aren't compressed to WOFF2 either
([Naskh](src/licenses/kfgqpc-naskh.txt), [Hafs](src/licenses/kfgqpc-hafs.txt)). The font LPMQ Isep Misbah
in `src/fonts` is by the Lajnah Pentashihan Mushaf Al-Qur'an of the same ministry, which states that developers of Quran
apps and the general public can use it free of charge; it comes without a license text
([details](src/licenses/lpmq-isep-misbah.txt)). The font DigitalKhatt IndoPak in `src/fonts` is by DigitalKhatt
(sponsored by Tarteel AI / QUL) under OFL 1.1 ([details](src/licenses/digital-khatt-indopak.txt)). Everything else the app
contains is listed in [`src/app/works.ts`](src/app/works.ts) and shown on the [licenses page](https://srt.syameela.id/licenses).
