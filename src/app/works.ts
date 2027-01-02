import phrases from "../licenses/arabic-phrases.txt?raw";
import digitalKhatt from "../licenses/digital-khatt-indopak.txt?raw";
import ffmpeg from "../licenses/ffmpeg.txt?raw";
import fonts from "../licenses/fonts.txt?raw";
import hafs from "../licenses/kfgqpc-hafs.txt?raw";
import naskh from "../licenses/kfgqpc-naskh.txt?raw";
import kemenagQuran from "../licenses/kemenag-quran.txt?raw";
import kumo from "../licenses/kumo.txt?raw";
import misbah from "../licenses/lpmq-isep-misbah.txt?raw";
import aligner from "../licenses/mfa-quran-hafs.txt?raw";
import mediabunny from "../licenses/mediabunny.txt?raw";
import quranenc from "../licenses/quranenc.txt?raw";
import react from "../licenses/react.txt?raw";
import reicon from "../licenses/reicon.txt?raw";
import silero from "../licenses/silero-vad.txt?raw";
import tailwind from "../licenses/tailwindcss.txt?raw";
import tanzil from "../licenses/tanzil.txt?raw";
import tinyasr from "../licenses/tinyasr.txt?raw";
import words from "../licenses/word-lists.txt?raw";
import type { Locale } from "./i18n.ts";

export interface Work {
  name: string;
  license: string;
  /** What it does in the app, and what the license wants said about it. */
  about: Record<Locale, string>;
  links: string[];
  /** The license in full, with its copyright notice. */
  text: string;
}

/** The works of others that the app contains. */
export const WORKS: Work[] = [
  {
    name: "TinyASR",
    license: "Apache 2.0",
    about: {
      id: "Mesin pengenal suara dan model suara bahasa Indonesia, Arab, dan Inggris. Mesinnya diubah: juga melaporkan seberapa yakin ia pada setiap kata, mengoreksi kata Arab dengan model frasa Arab, dan bisa dipakai dari web worker.",
      en: "Speech engine and the Indonesian, Arabic and English speech models. The engine is changed: it also reports how sure it is of every word, corrects Arabic words by a model of Arabic phrases, and can be used from a web worker.",
    },
    links: ["https://github.com/dkaraush/tinyasr", "https://huggingface.co/TelegramMessenger/TinyASR"],
    text: tinyasr,
  },
  {
    name: "Silero VAD",
    license: "MIT",
    about: { id: "Pendeteksi suara orang berbicara.", en: "Speech detector." },
    links: ["https://github.com/snakers4/silero-vad"],
    text: silero,
  },
  {
    name: "Tanzil Quran Text",
    license: "CC BY 3.0",
    about: {
      id: "Keenam teks Al-Qur’an (Simple, Simple Plain, Simple Minimal, Simple Clean, Uthmani, dan Uthmani Minimal, versi 1.1) dari Tanzil Project, dipakai tanpa perubahan. Pembaruan teksnya bisa dilihat di tanzil.net.",
      en: "All six texts of the Qur’an (Simple, Simple Plain, Simple Minimal, Simple Clean, Uthmani and Uthmani Minimal, version 1.1) by the Tanzil Project, used unchanged. Updates to the texts are listed at tanzil.net.",
    },
    links: ["https://tanzil.net", "https://creativecommons.org/licenses/by/3.0/"],
    text: tanzil,
  },
  {
    name: "Mushaf Standar Indonesia (Kemenag RI)",
    license: "© Kemenag RI",
    about: {
      id: "Teks Al-Qur’an dengan harakat IndoPak / Mushaf Standar Indonesia dari Lajnah Pentashihan Mushaf Al-Qur’an, Kementerian Agama RI (quran.kemenag.go.id), untuk pilihan teks IndoPak.",
      en: "Qur’an text with IndoPak / Indonesian Standard Mushaf diacritics by the Lajnah Pentashihan Mushaf Al-Qur’an, Indonesian Ministry of Religious Affairs (quran.kemenag.go.id), used for the IndoPak text option.",
    },
    links: ["https://quran.kemenag.go.id"],
    text: kemenagQuran,
  },
  {
    name: "mfa-quran-hafs",
    license: "Apache 2.0",
    about: {
      id: "Model suara bacaan Al-Qur’an riwayat Hafs dari Quran-Lab, untuk menemukan kapan setiap kata ayat dibaca. Modelnya diubah: angkanya dibulatkan agar filenya kecil, dan daftar pengucapannya disusun ulang serta ditambah bentuk saat berhenti.",
      en: "Acoustic model of the recitation of the Qur’an in the reading of Hafs by Quran-Lab, which finds when each word of a verse is recited. The model is changed: its numbers are rounded to make the file small, and its pronunciations are rearranged, with the forms before a pause added.",
    },
    links: ["https://huggingface.co/Quran-Lab/mfa-quran-hafs"],
    text: aligner,
  },
  {
    name: "QuranEnc.com",
    license: "QuranEnc Terms",
    about: {
      id: "Terjemahan ayat: bahasa Indonesia oleh Kementerian Agama RI (versi 1.0.1) dan bahasa Inggris oleh Saheeh International, Noor International Center (versi 1.1.2). Filenya dipakai tanpa perubahan; tanda catatan kaki tidak ditampilkan di subtitle.",
      en: "Translations of the verses: Indonesian by the Indonesian Ministry of Religious Affairs (version 1.0.1), English by Saheeh International, Noor International Center (version 1.1.2). The files are used unchanged; subtitles leave out the signs of the footnotes.",
    },
    links: ["https://quranenc.com/en/browse/indonesian_affairs", "https://quranenc.com/en/browse/english_saheeh"],
    text: quranenc,
  },
  {
    name: "KFGQPC Uthman Taha Naskh",
    license: "KFGQPC EULA",
    about: {
      id: "Font bawaan untuk ayat Al-Qur’an, dari Kompleks Percetakan Al-Qur’an Raja Fahd di Madinah, dari tulisan tangan kaligrafer Uthman Taha. Boleh digunakan, disalin, dan dibagikan secara gratis, tetapi tidak boleh dijual atau diubah. Filenya dipakai tanpa perubahan.",
      en: "The default font for verses of the Qur’an, by the King Fahd Glorious Quran Printing Complex in Madinah, after the handwriting of the calligrapher Uthman Taha. It may be used, copied and distributed free of charge, but not sold or changed. The files are used unchanged.",
    },
    links: ["https://qurancomplex.gov.sa/fonts"],
    text: naskh,
  },
  {
    name: "KFGQPC Hafs V3",
    license: "KFGQPC EULA",
    about: {
      id: "Font Mushaf Madinah untuk teks Uthmani dan tanda waqaf, dari Kompleks Percetakan Al-Qur’an Raja Fahd di Madinah. Boleh digunakan, disalin, dan dibagikan secara gratis, tetapi tidak boleh dijual atau diubah. Filenya dipakai tanpa perubahan.",
      en: "The font of the Mushaf of Madinah, used for the Uthmani text and pause marks, by the King Fahd Glorious Quran Printing Complex in Madinah. It may be used, copied and distributed free of charge, but not sold or changed. The file is used unchanged.",
    },
    links: ["https://qurancomplex.gov.sa/fonts"],
    text: hafs,
  },
  {
    name: "LPMQ Isep Misbah",
    license: "© LPMQ",
    about: {
      id: "Font Al-Qur’an dari Lajnah Pentashihan Mushaf Al-Qur’an, Kementerian Agama RI, dari tulisan tangan kaligrafer Isep Misbah. Kementerian menyatakan font ini boleh digunakan secara gratis oleh semua pengembang aplikasi Al-Qur’an dan masyarakat umum. Bentuk hurufnya tidak diubah.",
      en: "The font of the Qur’an by the Lajnah Pentashihan Mushaf Al-Qur’an of the Indonesian Ministry of Religious Affairs, after the handwriting of the calligrapher Isep Misbah. The Ministry states that all developers of Qur’an applications and the general public can use it free of charge. Its letters are unchanged.",
    },
    links: ["https://lajnah.kemenag.go.id/unduhan"],
    text: misbah,
  },
  {
    name: "DigitalKhatt IndoPak",
    license: "OFL 1.1",
    about: {
      id: "Font Al-Qur’an gaya IndoPak dari DigitalKhatt (disponsori Tarteel AI / QUL), berdasarkan mushaf IndoPak 13 baris.",
      en: "IndoPak Qur’an font by DigitalKhatt (sponsored by Tarteel AI / QUL), based on the 13-line IndoPak Mushaf.",
    },
    links: ["https://qul.tarteel.ai/resources/font/digital-khatt-indopak-font", "https://github.com/DigitalKhatt/indopakfont", "https://openfontlicense.org/"],
    text: digitalKhatt,
  },
  {
    name: "Wikisource, hadith-api",
    license: "CC BY-SA 4.0",
    about: {
      id: "Sumber model frasa Arab, yang mengoreksi kata Arab yang bunyinya mirip: 65 kitab di Wikisource bahasa Arab, dan kitab-kitab hadis dari hadith-api (Unlicense). Model turunannya, yang hanya berisi seberapa sering potongan kata muncul berurutan, berada di bawah lisensi yang sama dengan Wikisource.",
      en: "Source of the model of Arabic phrases, which corrects Arabic words that sound alike: 65 works on Arabic Wikisource, and the books of hadith of hadith-api (Unlicense). The model derived from them, which only says how often pieces of words follow one another, is under the same license as Wikisource.",
    },
    links: ["https://ar.wikisource.org", "https://github.com/fawazahmed0/hadith-api", "https://creativecommons.org/licenses/by-sa/4.0/"],
    text: phrases,
  },
  {
    name: "wordfreq",
    license: "CC BY-SA 4.0",
    about: {
      id: "Sumber daftar kata bahasa Indonesia dan Inggris, dan seberapa umum setiap kata Arab dalam model frasa Arab. Daftar dan model turunannya berada di bawah lisensi yang sama.",
      en: "Source of the Indonesian and English word lists, and of how common Arabic words are in the model of Arabic phrases. The lists and the model derived from it are under the same license.",
    },
    links: ["https://github.com/rspeer/wordfreq", "https://creativecommons.org/licenses/by-sa/4.0/"],
    text: words,
  },
  {
    name: "Mediabunny, @mediabunny/ac3",
    license: "MPL 2.0",
    about: {
      id: "Membaca dan menulis file audio dan video. Dipakai tanpa perubahan; kode sumbernya ada di tautan berikut.",
      en: "Reads and writes audio and video files. Used unchanged; the source code is at this link.",
    },
    links: ["https://github.com/Vanilagy/mediabunny"],
    text: mediabunny,
  },
  {
    name: "FFmpeg",
    license: "LGPL 2.1",
    about: {
      id: "Membaca suara AC-3, di dalam @mediabunny/ac3. Tautan kedua menjelaskan cara pembuatannya dan cara membuatnya ulang.",
      en: "Decodes AC-3 sound, inside @mediabunny/ac3. The second link tells how it was built, and how to build it again.",
    },
    links: ["https://ffmpeg.org", "https://github.com/Vanilagy/mediabunny/tree/main/packages/ac3"],
    text: ffmpeg,
  },
  {
    name: "Kumo",
    license: "MIT",
    about: { id: "Komponen antarmuka.", en: "Interface components." },
    links: ["https://github.com/cloudflare/kumo"],
    text: kumo,
  },
  {
    name: "Reicon",
    license: "MIT",
    about: { id: "Ikon.", en: "Icons." },
    links: ["https://reicon.dev"],
    text: reicon,
  },
  {
    name: "React",
    license: "MIT",
    about: { id: "Pustaka antarmuka.", en: "Interface library." },
    links: ["https://react.dev"],
    text: react,
  },
  {
    name: "Tailwind CSS",
    license: "MIT",
    about: { id: "Gaya tampilan.", en: "Styling." },
    links: ["https://tailwindcss.com"],
    text: tailwind,
  },
  {
    name: "Fonts",
    license: "OFL 1.1",
    about: {
      id: "Inter, Plus Jakarta Sans, Montserrat, Poppins, Oswald, Lora, Noto Naskh Arabic, Amiri, Scheherazade New, dan Cairo.",
      en: "Inter, Plus Jakarta Sans, Montserrat, Poppins, Oswald, Lora, Noto Naskh Arabic, Amiri, Scheherazade New and Cairo.",
    },
    links: [],
    text: fonts,
  },
];
