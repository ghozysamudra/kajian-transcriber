import type { Locale } from "./i18n.ts";

export interface Release {
  /** As shown: "1.0" */
  version: string;
  /** Day it came out, as YYYY-MM-DD. */
  date: string;
  changes: Record<Locale, string[]>;
}

/** Every version, newest first. The first one must be the version in package.json. */
export const RELEASES: Release[] = [
  {
    version: "1.0",
    date: "2026-12-31",
    changes: {
      id: [
        "Transkripsi rekaman panjang yang mencampur bahasa Indonesia, Arab, dan Inggris, langsung di browser. Rekaman tidak pernah diunggah.",
        "Mode akurat dan mode cepat. Transkripsi bisa dihentikan dan dilanjutkan nanti.",
        "Edit teks: klik kata untuk mendengarnya, perbaiki, dengarkan ulang sebagai bahasa lain, cari dan ganti, serta urungkan.",
        "Subtitle dengan panjang yang bisa diatur, dan gaya untuk huruf Latin dan Arab, termasuk penanda kata yang sedang diucapkan.",
        "Ekspor video MP4 bersubtitle, penuh atau berupa klip, dengan pilihan ukuran, kualitas, dan batas 30 fps.",
        "Ekspor SRT, VTT, ASS, dan teks biasa.",
        "Rekaman terbuka kembali setelah halaman dimuat ulang di Chrome dan Edge.",
        "Ukuran panel bisa diubah dengan menggeser batasnya.",
        "Tampilan dalam bahasa Indonesia dan Inggris, dengan mode terang dan gelap.",
      ],
      en: [
        "Transcribes long recordings that mix Indonesian, Arabic and English, right in the browser. The recording is never uploaded.",
        "An accurate and a fast mode. A transcription can be stopped and continued later.",
        "Text editing: click a word to hear it, correct it, have it heard again as another language, find and replace, and undo.",
        "Subtitles of the length you want, with styles for Latin and Arabic letters and a mark on the word being spoken.",
        "MP4 video export with subtitles, in full or as a clip, with a choice of size, quality and a 30 fps cap.",
        "Export to SRT, VTT, ASS and plain text.",
        "Recordings open again after a reload in Chrome and Edge.",
        "Panels can be resized by dragging the line between them.",
        "Interface in Indonesian and English, with a light and a dark mode.",
      ],
    },
  },
];
