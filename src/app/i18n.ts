import type { Lang } from "../pipeline/types.ts";
import { createStore, useStore } from "../state/store.ts";

export type Locale = "id" | "en";

const KEY = "kajian-locale";

function saved(): Locale | null {
  try {
    const value = localStorage.getItem(KEY);
    return value === "id" || value === "en" ? value : null;
  } catch {
    return null;
  }
}

const store = createStore<{ locale: Locale }>({ locale: saved() ?? "id" });

function apply(locale: Locale) {
  store.set({ locale });
  if (typeof document !== "undefined") document.documentElement.lang = locale;
}

apply(store.get().locale);

export const getLocale = (): Locale => store.get().locale;
export const useLocale = (): Locale => useStore(store, (s) => s.locale);

export function setLocale(locale: Locale) {
  apply(locale);
  try {
    localStorage.setItem(KEY, locale);
  } catch {
    // private windows may refuse; then it lasts as long as the page
  }
}

const id = {
  langTag: "id-ID",
  switchLocaleLabel: "Switch to English",
  localeShort: "ID",

  langs: { id: "Indonesia", ar: "Arab", en: "Inggris" } as Record<Lang, string>,

  // Common
  lightMode: "Mode terang",
  darkMode: "Mode gelap",
  undo: "Urungkan",
  redo: "Ulangi",
  edit: "Edit",
  copy: "Salin",
  close: "Tutup",
  stop: "Hentikan",
  continueBtn: "Lanjutkan",
  tryAgain: "Coba lagi",
  chooseRecording: "Pilih rekaman",
  chooseAnotherFile: "Pilih file lain",

  // App
  unsavedTitle: "Browser ini tidak bisa menyimpan transkrip",
  unsavedDesc: "Ekspor terlebih dahulu sebelum Anda menutup halaman ini.",

  // Start page
  startTitle: "Ubah kajian menjadi teks dan subtitle",
  startLead: "Untuk rekaman yang mencampur bahasa Indonesia, Arab, dan Inggris. File tetap di perangkat Anda: tidak ada yang diunggah.",
  chooseARecording: "Pilih rekaman",
  dropHintPrefix: "Atau seret ke sini. ",
  dropHintFormats: "Audio maupun video bisa digunakan: MP3, M4A, WAV, MP4, MOV, MKV, dan lainnya.",
  changeFile: "Ganti",
  languagesLegend: "Bahasa dalam rekaman",
  transcribeModeLabel: "Kecepatan",
  transcribeModeAria: "Kecepatan transkripsi",
  transcribeModeAccurate: "Akurat",
  transcribeModeFast: "Cepat",
  modelsDownloadOnce: (size: string) => `Model suara diunduh sekali saja: ${size}.`,
  modelsReady: "Model suara sudah tersimpan di perangkat ini.",
  transcribe: "Transkripsi",
  fileUnusableTitle: "File ini tidak dapat digunakan",
  savedHeading: "Transkrip di perangkat ini",
  savedTranscribedOf: (heard: string, duration: string) => `${heard} dari ${duration} ditranskripsi`,
  savedWords: (n: string) => `${n} kata`,
  deleteItem: (name: string) => `Hapus ${name}`,
  deletedToast: (name: string) => `“${name}” dihapus`,
  openFailedTitle: "Transkrip tidak dapat dibuka",
  deleteFailedTitle: "Transkrip tidak dapat dihapus",

  // Site pages
  sourceCode: "Kode sumber di GitHub",
  licenses: "Lisensi",
  licensesLead: "Kajian Transcriber memuat karya-karya berikut. Teks lisensinya ditampilkan dalam bahasa aslinya.",
  licenseText: "Teks lisensi",
  changelog: "Riwayat versi",
  changelogLead: "Yang baru di setiap versi Kajian Transcriber.",

  // File picker validation
  fileNotMedia: (name: string) => `“${name}” bukan file audio maupun video.`,
  fileFormatUnsupported: (format: string) => `File ${format} tidak dapat dibaca di browser. Konversi ke MP4 atau MP3 terlebih dahulu.`,
  fileUnopenable: (name: string) => `“${name}” tidak dapat dibuka.`,

  // Header & Workspace
  allTranscripts: "Semua transkrip",
  transcriptNameLabel: "Nama transkrip",
  previewRegion: "Pratinjau",
  subtitlesRegion: "Subtitle",
  subtitleSettingsLabel: "Pengaturan subtitle",
  textAndSettingsLabel: "Teks dan pengaturan",
  resizeTextPanel: "Ubah lebar panel teks",
  resizeSettingsPanel: "Ubah lebar panel pengaturan subtitle",
  resizePreviewPanel: "Ubah tinggi panel pratinjau",
  resizeResetHint: "Geser atau gunakan tombol panah untuk mengubah ukuran; klik ganda atau tekan Enter untuk mereset.",
  tabTranscript: "Transkrip",
  tabSubtitles: "Subtitle",
  tabLength: "Panjang",
  tabLook: "Tampilan",
  leaveTitle: "Hentikan transkripsi?",
  leaveDesc: "Teks yang sudah ada tetap tersimpan. Untuk melanjutkan nanti, buka kembali dan pilih file yang sama.",
  keepGoing: "Tetap lanjutkan",
  stopAndLeave: "Hentikan & keluar",

  // Status banner
  errorEmptyTitle: "Rekaman ini tidak dapat ditranskripsi",
  errorStoppedTitle: "Transkripsi berhenti",
  statusNotFinished: "Belum selesai",
  statusOfTotal: (heard: string, duration: string) => `${heard} dari ${duration}`,
  statusDownloading: "Mengunduh model suara",
  statusDownloadingDetail: (done: string, total: string) => `${done} dari ${total}, hanya sekali ini`,
  statusTranscribing: (pct: number) => `Mentranskripsi, ${pct}%`,
  statusSoundDuration: (duration: string) => `${duration} audio`,
  statusLeft: (left: string) => `sekitar ${left} lagi`,
  statusStarting: "Menyiapkan",

  // Player & Timeline
  back5s: "Mundur 5 detik",
  forward5s: "Maju 5 detik",
  prevSubtitle: "Subtitle sebelumnya",
  nextSubtitle: "Subtitle berikutnya",
  play: "Putar",
  pause: "Jeda",
  speed: "Kecepatan",
  mute: "Bisukan",
  soundOn: "Aktifkan suara",
  chooseAgainNote: "Rekaman tidak disalin ke browser. Pilih kembali filenya untuk memutar.",
  reopenNote: "Browser meminta izin untuk membuka kembali rekaman ini. Jika diizinkan untuk setiap kunjungan, rekaman akan terbuka otomatis.",
  reopenRecording: "Buka rekaman",
  linkBrokenTitle: "Rekaman tidak ditemukan",
  linkBrokenDesc: "Filenya dipindahkan, dihapus, atau diubah. Pilih kembali rekamannya.",
  ownSoundNoAudioCodec: "Browser ini tidak mengenali format audio video ini.",
  ownSoundNoVideo: "Browser ini tidak dapat menampilkan jenis video ini.",
  ownSoundNoFile: "Browser ini tidak dapat memutar file ini.",
  ownSoundOnlyAudio: "Anda hanya mendengar suaranya.",
  ownSoundStillWorks: "Transkrip dan subtitle tetap berfungsi.",
  ownSoundWaitTranscript: "Suaranya bisa diputar setelah transkrip siap.",
  ownSoundPreparing: "Menyiapkan suara…",
  timelinePosition: "Posisi dalam rekaman",
  timelineValueText: (now: string, total: string) => `${now} dari ${total}`,

  // Overlay
  overlayPositionLabel: (x: number, y: number) =>
    `Posisi subtitle: ${x}% dari kiri, ${y}% dari atas. Geser dengan tombol panah.`,

  // Text panel, Transcript, SubtitleList, FindBar, SelectionBar
  textRegion: "Teks",
  selectWordsHint: "Pilih kata untuk memperbaikinya",
  findAndReplace: "Cari dan ganti",
  backToPlayback: "Kembali ke posisi putar",
  waitingFirstMinute: "Menit pertama teks akan muncul di sini sebentar lagi. Anda sudah bisa mengatur subtitle.",
  noSpeechTitle: "Tidak ada suara percakapan",
  noSpeechDesc: "Tampaknya tidak ada orang yang berbicara di rekaman ini, atau suaranya terlalu pelan.",
  unsureWordTitle: "Model kurang yakin dengan kata ini",
  goToTime: (time: string) => `Ke ${time}`,
  editParagraph: "Edit paragraf",
  moreForParagraph: "Lainnya untuk paragraf ini",
  paragraphTextLabel: "Teks paragraf",
  paragraphCopied: "Paragraf disalin",
  joinAbove: "Gabung dengan paragraf di atas",
  listenAgainAs: "Dengarkan ulang sebagai",
  goToSubtitle: (num: number, time: string) => `Ke subtitle ${num}, di ${time}`,
  subtitleTextLabel: (num: number) => `Teks subtitle ${num}`,
  splitHint: "Tekan Enter untuk memisah subtitle di kursor. Escape untuk batal.",
  fastToRead: (cps: number) => `Cepat dibaca: ${cps} karakter per detik`,
  editSubtitle: (num: number) => `Edit subtitle ${num}`,
  joinWithNext: "Gabung dengan berikutnya",
  joinSubtitleAria: (num: number) => `Gabung subtitle ${num} dengan berikutnya`,
  findPlaceholder: "Cari",
  replacePlaceholder: "Ganti dengan",
  matchOf: (at: number, count: number) => `${at} dari ${count}`,
  noMatches: "Tidak ada",
  prevMatch: "Hasil sebelumnya",
  nextMatch: "Hasil berikutnya",
  closeSearch: "Tutup pencarian",
  replaceOne: "Ganti",
  replaceAll: "Semua",
  replacedCount: (count: number) => `${count} bagian diganti`,
  selectedOneWord: "1 kata dipilih",
  selectedWords: (count: number) => `${count} kata dipilih`,
  playFromHere: "Putar dari sini",

  // Actions & toasts
  listeningAgainAs: (lang: string) => `Mendengarkan ulang sebagai bahasa ${lang}…`,
  heardAgainAs: (lang: string) => `Didengarkan ulang sebagai bahasa ${lang}`,
  textUnchanged: "Teks tetap seperti semula",
  differentFileTitle: "Sepertinya ini file yang berbeda",
  differentFileDesc: (name: string) =>
    `Transkrip ini dibuat dari file dengan ukuran berbeda. Jika kata-katanya tidak cocok, pilih file “${name}”.`,
  wrongFileContinueTitle: "Ini file yang berbeda",
  wrongFileContinueDesc: (name: string) => `Pilih file “${name}” untuk melanjutkannya.`,
  clipboardHttpsError: "Browser hanya mengizinkan salin di halaman HTTPS.",
  copyFailedTitle: "Teks tidak dapat disalin",

  // Lines panel (Length)
  shownAtATime: "Ditampilkan sekaligus",
  subtitleLimitLabel: "Batas isi subtitle",
  wordsTab: "Kata",
  charactersTab: "Karakter",
  atMost: "Maksimal",
  atMostWordsAria: "Maksimal jumlah kata sekaligus",
  atMostCharsAria: "Maksimal jumlah karakter sekaligus",
  longSubtitles: "Subtitle panjang",
  linesAria: "Jumlah baris subtitle panjang",
  oneLine: "Satu baris",
  twoLines: "Dua baris",
  newSubtitle: "Subtitle baru",
  afterEverySentence: "Setiap akhir kalimat",
  forArabicPhrases: "Untuk frasa Arab",
  afterPauseOf: "Setelah jeda",
  afterPauseAria: "Setelah jeda sekian detik",
  timeOnScreen: "Durasi di layar",
  atLeast: "Minimal",
  atLeastAria: "Minimal durasi di layar dalam detik",
  resultSection: "Hasil",
  statSubtitles: "Subtitle",
  statWordsEach: "Kata per subtitle",
  statCharsPerSec: "Karakter per detik",
  hardToRead: (n: string) => `${n} terlalu cepat dibaca`,
  showNext: "Lihat berikutnya",
  undoManualBreaks: "Reset pemisahan manual",

  // Look panel
  styleSection: "Gaya",
  presets: {
    Classic: "Klasik",
    Box: "Kotak",
    "Spoken word": "Kata aktif",
    Marker: "Penanda",
    Mushaf: "Mushaf",
    Quiet: "Tenang",
  } as Record<string, string>,
  textSection: "Teks",
  fontLabel: "Font",
  weightLabel: "Ketebalan",
  weights: { 400: "Reguler", 500: "Medium", 600: "Semitebal", 700: "Tebal", 800: "Sangat tebal" } as Record<number, string>,
  sizeLabel: "Ukuran",
  colorLabel: "Warna",
  uppercaseLabel: "Huruf kapital",
  arabicSection: "Teks Arab",
  arabicScaleLabel: "Ukuran relatif",
  ownColorLabel: "Warna tersendiri",
  spokenWordSection: "Kata yang sedang diucapkan",
  spokenWordAria: "Cara menandai kata yang diucapkan",
  notMarked: "Tidak ditandai",
  boxTab: "Kotak",
  backgroundSection: "Latar belakang",
  backgroundAria: "Pemisah teks dari gambar",
  outlineAndShadow: "Garis tepi & bayangan",
  opacityLabel: "Opasitas",
  roundCornersLabel: "Sudut membulat",
  outlineLabel: "Garis tepi",
  outlineColorLabel: "Warna garis tepi",
  shadowLabel: "Bayangan",
  positionSection: "Posisi",
  videoShapeLabel: "Rasio video",
  videoShapeAria: "Rasio video untuk subtitle",
  positionHint: "Pilih posisi, atau seret subtitle langsung di pratinjau.",
  widestLineLabel: "Lebar maksimal",
  posRows: { Top: "Atas", Middle: "Tengah", Bottom: "Bawah" } as Record<string, string>,
  posCols: { left: "kiri", center: "tengah", right: "kanan" } as Record<string, string>,

  // Export menu & Video export dialog
  exportBtn: "Ekspor",
  exportVideoItem: "Video dengan subtitle (.mp4)",
  exportSrt: "Subtitle (.srt)",
  exportTxt: "Transkrip (.txt)",
  exportTimes: "Transkrip dengan waktu (.txt)",
  copyTranscript: "Salin transkrip",
  transcriptCopied: "Transkrip disalin",
  exportAss: "Subtitle bergaya (.ass)",
  exportVtt: "Subtitle web (.vtt)",
  savedFile: (name: string) => `Tersimpan ${name}`,
  partialExportNote: (heard: string) => `Baru ${heard} pertama yang sudah ditranskripsi.`,
  assFontsNote: (latin: string, arabic: string) => `Pastikan font ${latin} dan ${arabic} terpasang saat memutar atau membakarnya ke video.`,
  saveFailedTitle: "File tidak dapat disimpan",

  videoExportTitle: "Ekspor video",
  videoExportDesc: "Membakar subtitle ke dalam file MP4 langsung di perangkat Anda sesuai tampilan dan posisi saat ini.",
  videoUnsupportedTitle: "Ekspor video tidak tersedia di browser ini",
  videoUnsupportedDesc: "Buka aplikasi lewat HTTPS di Chrome, Edge, Safari 16.4+ atau Firefox 130+, atau ekspor file .ass untuk membakar subtitle dengan FFmpeg atau HandBrake.",
  videoChooseAgainNote: "Rekaman tidak disalin ke browser. Pilih kembali filenya untuk mengekspor sebagai video.",
  videoPreparingSubtitles: "Menyiapkan subtitle…",
  videoExportingPct: (pct: number) => `Mengekspor video, ${pct}%`,
  videoDurationDetail: (dur: string) => `${dur} video`,
  videoKeepTabOpen: (w: number, h: number) => `Biarkan tab ini tetap terbuka sampai selesai. MP4 ${w} × ${h}.`,
  videoTranscribingNote: (heard: string) => `Transkripsi masih berjalan. Baru ${heard} pertama yang memiliki subtitle.`,
  rangeLabel: "Rentang",
  rangeAria: "Rentang ekspor",
  rangeFull: "Penuh",
  rangeClip: "Klip",
  fromLabel: "Dari",
  toLabel: "Sampai",
  rangeFormatError: "Gunakan format waktu mm:dd atau j:mm:dd.",
  rangeStartPastEnd: "Waktu mulai melewati akhir rekaman.",
  rangeEndBeforeStart: "Waktu selesai harus setelah waktu mulai.",
  resOriginal: "Asli",
  resSizeAria: "Ukuran video",
  fpsLabel: "Frame rate",
  fpsAria: "Frame rate video",
  fpsOriginal: "Asli",
  fps30: "Maks 30 fps",
  qualityLabel: "Kualitas",
  qualityAria: "Kualitas video",
  qualityStandard: "Standar",
  qualityHigh: "Tinggi",
  videoOutputSummary: (w: number, h: number, dur: string, shape?: string) =>
    `Hasil: MP4 ${w} × ${h} · ${dur}${shape ? ` (bingkai ${shape})` : ""}`,
  videoMemoryWarning: "Ekspor panjang menyimpan file di memori pada browser ini. Gunakan 720p, klip lebih pendek, atau Chrome/Edge untuk simpan langsung ke disk.",
  cancelExport: "Batalkan ekspor",
  exportMp4: "Ekspor MP4",
  videoExportFailedTitle: "Video tidak dapat diekspor",

  // Time formatting
  formatDuration: (seconds: number) => {
    if (seconds < 50) return `${Math.max(5, Math.round(seconds / 5) * 5)} dtk`;
    const m = Math.max(1, Math.round(seconds / 60));
    return m < 60 ? `${m} mnt` : `${Math.floor(m / 60)} jam ${m % 60} mnt`;
  },
};

export type Messages = typeof id;

const en: Messages = {
  langTag: "en",
  switchLocaleLabel: "Ganti ke Bahasa Indonesia",
  localeShort: "EN",

  langs: { id: "Indonesian", ar: "Arabic", en: "English" },

  // Common
  lightMode: "Light mode",
  darkMode: "Dark mode",
  undo: "Undo",
  redo: "Redo",
  edit: "Edit",
  copy: "Copy",
  close: "Close",
  stop: "Stop",
  continueBtn: "Continue",
  tryAgain: "Try again",
  chooseRecording: "Choose recording",
  chooseAnotherFile: "Choose another file",

  // App
  unsavedTitle: "This browser can’t keep the transcript",
  unsavedDesc: "Export it before you close the page.",

  // Start page
  startTitle: "Turn a kajian into text and subtitles",
  startLead: "For recordings that mix Indonesian, Arabic and English. Your file stays on this device: nothing is uploaded.",
  chooseARecording: "Choose a recording",
  dropHintPrefix: "Or drop it here. ",
  dropHintFormats: "Audio and video both work: MP3, M4A, WAV, MP4, MOV, MKV and more.",
  changeFile: "Change",
  languagesLegend: "Languages in the recording",
  transcribeModeLabel: "Speed",
  transcribeModeAria: "Transcription speed",
  transcribeModeAccurate: "Accurate",
  transcribeModeFast: "Fast",
  modelsDownloadOnce: (size: string) => `Speech models are downloaded once: ${size}.`,
  modelsReady: "The speech models are on this device.",
  transcribe: "Transcribe",
  fileUnusableTitle: "This file can’t be used",
  savedHeading: "Transcripts on this device",
  savedTranscribedOf: (heard: string, duration: string) => `${heard} of ${duration} transcribed`,
  savedWords: (n: string) => `${n} words`,
  deleteItem: (name: string) => `Delete ${name}`,
  deletedToast: (name: string) => `Deleted “${name}”`,
  openFailedTitle: "The transcript could not be opened",
  deleteFailedTitle: "The transcript could not be deleted",

  // Site pages
  sourceCode: "Source code on GitHub",
  licenses: "Licenses",
  licensesLead: "Kajian Transcriber contains these works of others.",
  licenseText: "License text",
  changelog: "Changelog",
  changelogLead: "What is new in each version of Kajian Transcriber.",

  // File picker validation
  fileNotMedia: (name: string) => `“${name}” is neither sound nor video.`,
  fileFormatUnsupported: (format: string) => `${format} files can’t be read in a browser. Convert it to MP4 or MP3 first.`,
  fileUnopenable: (name: string) => `“${name}” could not be opened.`,

  // Header & Workspace
  allTranscripts: "All transcripts",
  transcriptNameLabel: "Name of the transcript",
  previewRegion: "Preview",
  subtitlesRegion: "Subtitles",
  subtitleSettingsLabel: "Subtitle settings",
  textAndSettingsLabel: "Text and settings",
  resizeTextPanel: "Resize text panel",
  resizeSettingsPanel: "Resize subtitle settings panel",
  resizePreviewPanel: "Resize preview panel",
  resizeResetHint: "Drag or use arrow keys to resize; double-click or press Enter to reset.",
  tabTranscript: "Transcript",
  tabSubtitles: "Subtitles",
  tabLength: "Length",
  tabLook: "Look",
  leaveTitle: "Stop transcribing?",
  leaveDesc: "The text so far is kept. To go on later, open it again and choose the same file.",
  keepGoing: "Keep going",
  stopAndLeave: "Stop and leave",

  // Status banner
  errorEmptyTitle: "This recording could not be transcribed",
  errorStoppedTitle: "The transcription stopped",
  statusNotFinished: "Not finished",
  statusOfTotal: (heard: string, duration: string) => `${heard} of ${duration}`,
  statusDownloading: "Downloading the speech models",
  statusDownloadingDetail: (done: string, total: string) => `${done} of ${total}, only this once`,
  statusTranscribing: (pct: number) => `Transcribing, ${pct}%`,
  statusSoundDuration: (duration: string) => `${duration} of sound`,
  statusLeft: (left: string) => `about ${left} left`,
  statusStarting: "Getting ready",

  // Player & Timeline
  back5s: "Back 5 seconds",
  forward5s: "Forward 5 seconds",
  prevSubtitle: "Previous subtitle",
  nextSubtitle: "Next subtitle",
  play: "Play",
  pause: "Pause",
  speed: "Speed",
  mute: "Mute",
  soundOn: "Sound on",
  chooseAgainNote: "Recordings are not copied into the browser. Choose the file again to play it.",
  reopenNote: "The browser needs your permission to open this recording again. Allow it on every visit and it will open by itself.",
  reopenRecording: "Open recording",
  linkBrokenTitle: "Recording not found",
  linkBrokenDesc: "The file was moved, deleted or changed. Choose the recording again.",
  ownSoundNoAudioCodec: "This browser does not know the sound format of this video.",
  ownSoundNoVideo: "This browser cannot show this kind of video.",
  ownSoundNoFile: "This browser cannot play this file.",
  ownSoundOnlyAudio: "You hear its sound only.",
  ownSoundStillWorks: "The transcript and subtitles still work.",
  ownSoundWaitTranscript: "Its sound can be played when the transcript is ready.",
  ownSoundPreparing: "Preparing its sound…",
  timelinePosition: "Position in the recording",
  timelineValueText: (now: string, total: string) => `${now} of ${total}`,

  // Overlay
  overlayPositionLabel: (x: number, y: number) =>
    `Subtitle position: ${x}% from the left, ${y}% from the top. Move it with the arrow keys.`,

  // Text panel, Transcript, SubtitleList, FindBar, SelectionBar
  textRegion: "Text",
  selectWordsHint: "Select words to fix them",
  findAndReplace: "Find and replace",
  backToPlayback: "Back to playback",
  waitingFirstMinute: "The first minute of text appears here shortly. You can already set up the subtitles.",
  noSpeechTitle: "No speech found",
  noSpeechDesc: "Nobody seems to be speaking in this recording, or it is too quiet to understand.",
  unsureWordTitle: "The model was not sure about this word",
  goToTime: (time: string) => `Go to ${time}`,
  editParagraph: "Edit paragraph",
  moreForParagraph: "More for this paragraph",
  paragraphTextLabel: "Text of the paragraph",
  paragraphCopied: "Paragraph copied",
  joinAbove: "Join with paragraph above",
  listenAgainAs: "Listen again as",
  goToSubtitle: (num: number, time: string) => `Go to subtitle ${num}, at ${time}`,
  subtitleTextLabel: (num: number) => `Text of subtitle ${num}`,
  splitHint: "Enter splits the subtitle at the cursor. Escape cancels.",
  fastToRead: (cps: number) => `Fast to read: ${cps} characters a second`,
  editSubtitle: (num: number) => `Edit subtitle ${num}`,
  joinWithNext: "Join with next",
  joinSubtitleAria: (num: number) => `Join subtitle ${num} with the next one`,
  findPlaceholder: "Find",
  replacePlaceholder: "Replace with",
  matchOf: (at: number, count: number) => `${at} of ${count}`,
  noMatches: "None",
  prevMatch: "Previous match",
  nextMatch: "Next match",
  closeSearch: "Close search",
  replaceOne: "Replace",
  replaceAll: "All",
  replacedCount: (count: number) => (count === 1 ? "1 place replaced" : `${count} places replaced`),
  selectedOneWord: "Selected word",
  selectedWords: (count: number) => `${count} selected words`,
  playFromHere: "Play from here",

  // Actions & toasts
  listeningAgainAs: (lang: string) => `Listening again as ${lang}…`,
  heardAgainAs: (lang: string) => `Heard again as ${lang}`,
  textUnchanged: "The text stays as it was",
  differentFileTitle: "This looks like another file",
  differentFileDesc: (name: string) =>
    `The transcript was made from a file of a different size. If the words don’t fit, choose the file of “${name}”.`,
  wrongFileContinueTitle: "This is another file",
  wrongFileContinueDesc: (name: string) => `Choose the file of “${name}” to go on with it.`,
  clipboardHttpsError: "Browsers only allow this on https pages.",
  copyFailedTitle: "The text could not be copied",

  // Lines panel (Length)
  shownAtATime: "Shown at a time",
  subtitleLimitLabel: "What limits a subtitle",
  wordsTab: "Words",
  charactersTab: "Characters",
  atMost: "At most",
  atMostWordsAria: "At most this many words at a time",
  atMostCharsAria: "At most this many characters at a time",
  longSubtitles: "Long subtitles",
  linesAria: "Lines of long subtitles",
  oneLine: "One line",
  twoLines: "Two lines",
  newSubtitle: "New subtitle",
  afterEverySentence: "After every sentence",
  forArabicPhrases: "For Arabic phrases",
  afterPauseOf: "After a pause of",
  afterPauseAria: "After a pause of this many seconds",
  timeOnScreen: "Time on screen",
  atLeast: "At least",
  atLeastAria: "At least this many seconds on screen",
  resultSection: "Result",
  statSubtitles: "Subtitles",
  statWordsEach: "Words in each",
  statCharsPerSec: "Characters a second",
  hardToRead: (n: string) => `${n} hard to read in time`,
  showNext: "Show next",
  undoManualBreaks: "Undo breaks set by hand",

  // Look panel
  styleSection: "Style",
  presets: {
    Classic: "Classic",
    Box: "Box",
    "Spoken word": "Spoken word",
    Marker: "Marker",
    Mushaf: "Mushaf",
    Quiet: "Quiet",
  },
  textSection: "Text",
  fontLabel: "Font",
  weightLabel: "Weight",
  weights: { 400: "Regular", 500: "Medium", 600: "Semibold", 700: "Bold", 800: "Extra bold" },
  sizeLabel: "Size",
  colorLabel: "Color",
  uppercaseLabel: "Capital letters",
  arabicSection: "Arabic text",
  arabicScaleLabel: "Size beside other text",
  ownColorLabel: "Its own color",
  spokenWordSection: "Word being spoken",
  spokenWordAria: "How the spoken word is marked",
  notMarked: "Not marked",
  boxTab: "Box",
  backgroundSection: "Background",
  backgroundAria: "What sets the text off from the picture",
  outlineAndShadow: "Outline and shadow",
  opacityLabel: "Opacity",
  roundCornersLabel: "Round corners",
  outlineLabel: "Outline",
  outlineColorLabel: "Outline color",
  shadowLabel: "Shadow",
  positionSection: "Position",
  videoShapeLabel: "Video shape",
  videoShapeAria: "Shape of the video the subtitles are for",
  positionHint: "Pick a place, or drag the subtitle on the picture.",
  widestLineLabel: "Widest line",
  posRows: { Top: "Top", Middle: "Middle", Bottom: "Bottom" },
  posCols: { left: "left", center: "center", right: "right" },

  // Export menu & Video export dialog
  exportBtn: "Export",
  exportVideoItem: "Video with subtitles (.mp4)",
  exportSrt: "Subtitles (.srt)",
  exportTxt: "Transcript (.txt)",
  exportTimes: "Transcript with times (.txt)",
  copyTranscript: "Copy transcript",
  transcriptCopied: "Transcript copied",
  exportAss: "Subtitles with their look (.ass)",
  exportVtt: "Web subtitles (.vtt)",
  savedFile: (name: string) => `Saved ${name}`,
  partialExportNote: (heard: string) => `Only the first ${heard} are transcribed so far.`,
  assFontsNote: (latin: string, arabic: string) => `Install the fonts ${latin} and ${arabic} where you play it or burn it in.`,
  saveFailedTitle: "The file could not be saved",

  videoExportTitle: "Export video",
  videoExportDesc: "Burns the subtitles into an MP4 file on this device, using the current look and position.",
  videoUnsupportedTitle: "Video export is not available in this browser",
  videoUnsupportedDesc: "Open the app over HTTPS in Chrome, Edge, Safari 16.4+ or Firefox 130+, or export an .ass file to burn subtitles with FFmpeg or HandBrake.",
  videoChooseAgainNote: "Recordings are not copied into the browser. Choose the recording again to export it as video.",
  videoPreparingSubtitles: "Preparing subtitles…",
  videoExportingPct: (pct: number) => `Exporting video, ${pct}%`,
  videoDurationDetail: (dur: string) => `${dur} of video`,
  videoKeepTabOpen: (w: number, h: number) => `Keep this tab open until it finishes. ${w} × ${h} MP4.`,
  videoTranscribingNote: (heard: string) => `Transcription is still running. Only the first ${heard} have subtitles so far.`,
  rangeLabel: "Range",
  rangeAria: "Export range",
  rangeFull: "Full",
  rangeClip: "Clip",
  fromLabel: "From",
  toLabel: "To",
  rangeFormatError: "Use mm:ss or h:mm:ss times.",
  rangeStartPastEnd: "Start time is past the end of the recording.",
  rangeEndBeforeStart: "End time must be after start time.",
  resOriginal: "Original",
  resSizeAria: "Video size",
  fpsLabel: "Frame rate",
  fpsAria: "Video frame rate",
  fpsOriginal: "Original",
  fps30: "Cap 30 fps",
  qualityLabel: "Quality",
  qualityAria: "Video quality",
  qualityStandard: "Standard",
  qualityHigh: "High",
  videoOutputSummary: (w: number, h: number, dur: string, shape?: string) =>
    `Output: ${w} × ${h} MP4 · ${dur}${shape ? ` (${shape} frame)` : ""}`,
  videoMemoryWarning: "Long exports hold the finished file in memory in this browser. Use 720p, a shorter clip, or Chrome/Edge for direct-to-disk saving.",
  cancelExport: "Cancel export",
  exportMp4: "Export MP4",
  videoExportFailedTitle: "The video could not be exported",

  // Time formatting
  formatDuration: (seconds: number) => {
    if (seconds < 50) return `${Math.max(5, Math.round(seconds / 5) * 5)} s`;
    const m = Math.max(1, Math.round(seconds / 60));
    return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
  },
};

const STRINGS: Record<Locale, Messages> = { id, en };

export const t = (): Messages => STRINGS[store.get().locale];
export const useT = (): Messages => STRINGS[useLocale()];
