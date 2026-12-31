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
    version: "1.0.2",
    date: "2027-01-01",
    changes: {
      id: [
        "Memperbaiki layar menjadi kosong saat membuka menu Ekspor ketika jalur terjemahan sedang aktif.",
      ],
      en: [
        "Fixed a blank-screen crash when opening the Export menu while a translated track is active.",
      ],
    },
  },
  {
    version: "1.0.1",
    date: "2026-12-31",
    changes: {
      id: [
        "Terjemahan transkrip dan subtitle dengan kunci API Gemini gratis milik Anda (BYOK), lengkap dengan panduan membuat kunci API di dalam aplikasi.",
        "Hasil terjemahan disimpan sebagai jalur terpisah di samping transkrip asli, bisa diedit, dicari dan diganti, dipratinjau, serta diekspor ke SRT, VTT, ASS, TXT, dan video MP4.",
        "Bisa dipasang sebagai aplikasi (PWA) lewat tombol Pasang di antarmuka, dengan service worker offline yang tetap menjaga cache model suara.",
      ],
      en: [
        "Translate transcripts and subtitles using your own free Gemini API key (BYOK), complete with an in-app step-by-step guide to create one.",
        "Translations live as separate editable tracks alongside the original transcript and work with find and replace, preview, and SRT, VTT, ASS, TXT and MP4 video export.",
        "Installable as an app (PWA) via an Install button in the interface, with an offline app-shell service worker that preserves the cached speech models.",
      ],
    },
  },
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
