import type { Locale } from "./i18n.ts";

export interface Release {
  /** As shown: "1.0" */
  version: string;
  /** Day it came out, as YYYY-MM-DD. */
  date: string;
  /**
   * What the picture of a major version says, the large tile first. `scripts/build-pictures.mjs` draws it, and whoever
   * doesn't see it is told the same.
   */
  picture?: Record<Locale, string[]>;
  changes: Record<Locale, string[]>;
}

/** Every version, newest first. The first one must be the version in package.json. */
export const RELEASES: Release[] = [
  {
    version: "1.4.5",
    date: "2027-01-02",
    changes: {
      id: [
        "Dukungan jauh lebih baik untuk rekaman berkualitas rendah, bergema (seperti pengeras suara masjid), berisik, terkompresi berat, maupun bacaan murottal yang bernada panjang, sehingga ayat tetap dikenali utuh tanpa terlewat.",
        "Rekaman yang sangat pelan kini otomatis dinaikkan levelnya sebelum ditranskripsi tanpa mengganggu rekaman normal atau menaikkan desis latar, dan potongan blok otomatis memilih jeda napas dengan tumpang-tindih agar tidak ada kata yang terpotong di batas.",
      ],
      en: [
        "Much better recognition for low-quality, heavily reverberant (such as mosque PA speakers), noisy, low-bitrate, and melodic murottal recordings, so recitations are recognized completely instead of being skipped.",
        "Very quiet recordings are now automatically level-normalized before recognition without affecting normal audio or boosting flat background hiss, and blocks split at acoustic breath valleys with overlap so words are never cut off at boundaries.",
      ],
    },
  },
  {
    version: "1.4.4",
    date: "2027-01-02",
    changes: {
      id: [
        "Tampilkan terjemahan Al-Qur’an dalam bahasa Indonesia dan Inggris sekaligus, dengan pilihan mana yang menjadi terjemahan utama (di atas dan dipakai untuk rujukan ayat) dan mana yang tampil di bawahnya.",
        "Terjemahan kedua punya pengaturan tampilannya sendiri: ukuran relatif terhadap terjemahan utama, jarak, miring (italic bawaan), dan warna (kuning keemasan bawaan), lengkap dengan font miring asli dan dukungan penuh di pratinjau, daftar subtitle/ayat, ekspor MP4, ASS, SRT, VTT, Word, serta cadangan .kajian.",
      ],
      en: [
        "Display both Indonesian and English Qur’an verse translations at once, choosing which language is the main translation (shown on top and used for verse references) and which appears below it.",
        "The second translation has its own look settings: size relative to the main translation, spacing, italic (on by default), and color (warm gold by default), with true italic fonts and full support across the preview, subtitle/ayah lists, MP4, ASS, SRT, VTT, Word exports, and .kajian backups.",
      ],
    },
  },
  {
    version: "1.4.3",
    date: "2027-01-02",
    changes: {
      id: [
        "Pilihan teks Al-Qur’an baru: IndoPak (Mushaf Standar Indonesia dari Kemenag RI), lengkap dengan harakat fathah/kasrah berdiri, dhammah terbalik, sukun jelas pada huruf mad dan idgham, serta tanda waqafnya sendiri.",
        "Font Arab dan Al-Qur’an baru: DigitalKhatt IndoPak (OFL 1.1, dari DigitalKhatt / Tarteel QUL), lengkap dengan hiasan nomor ayat dan dukungan penuh untuk teks IndoPak, Uthmani, dan Simple.",
      ],
      en: [
        "New Qur’an text option: IndoPak (Indonesian Standard Mushaf by Kemenag RI), complete with standing fatha/kasra, inverted damma, explicit sukun on madd and idgham letters, and its own pause marks.",
        "New Arabic and Qur’an font: DigitalKhatt IndoPak (OFL 1.1, by DigitalKhatt / Tarteel QUL), complete with verse number ornaments and full support for IndoPak, Uthmani and Simple texts.",
      ],
    },
  },
  {
    version: "1.4.2",
    date: "2027-01-02",
    changes: {
      id: [
        "Penjelasan panjang di panel pengaturan kini diringkas ke ikon info (i) agar panel lebih bersih dan mudah dipindai.",
        "Pangkas awal atau akhir bagian rekaman langsung di posisi putar lewat tombol di bilah potong atau pintasan [ dan ], lengkap dengan Urungkan.",
        "Bagian Posisi kini terbuka otomatis ketika ayat atau rujukan dipisahkan, dengan tombol Reset posisi untuk kembali ke posisi awal.",
        "Perbaikan tata letak dan aksesibilitas: perataan kanan untuk baris Arab di daftar subtitle, tombol edit yang selalu mudah dijangkau di layar sentuh, fokus keyboard yang tetap terjaga pada peringatan kecepatan baca, dialog Ekspor Video dan Buat Ulang yang bisa digulir di layar pendek dengan validasi waktu klip yang jelas, serta kartu pilih-ulang rekaman yang tidak lagi menutupi rujukan di atas video.",
        "Pratinjau gaya siap pakai dan contoh subtitle kini menyesuaikan bahasa antarmuka (Indonesia atau Inggris).",
      ],
      en: [
        "Long helper notes across the settings panels are now tucked into info (i) tooltips for a cleaner, more scannable sidebar.",
        "Trim the start or end of the current recording part to the playhead using toolbar buttons or the [ and ] keyboard shortcuts, with full Undo support.",
        "The Position section now opens automatically when ayahs or references are detached, and includes a one-click Reset position button.",
        "Layout and accessibility improvements: right-aligned Arabic lines in the subtitle list, touch-friendly row actions, preserved keyboard focus on fast-to-read warnings, scrollable Export Video and Regenerate dialogs on short screens with accessible clip-range validation, and a relink prompt that stays clear of detached top references.",
        "Style preset thumbnails and empty-state preview samples now match the active UI language.",
      ],
    },
  },
  {
    version: "1.4.1",
    date: "2027-01-02",
    changes: {
      id: [
        "Rujukan ayat dalam bahasa Inggris kini juga menampilkan nama surahnya seperti dalam bahasa Indonesia, misalnya (Qur’an Al-Baqarah: 183).",
        "Rujukan ayat bisa dipisahkan dari ayat dan terjemahannya, lalu ditaruh dan digeser bebas di atas video, misalnya rujukan di atas sementara ayat dan terjemahannya tetap di bawah. Pengaturannya ikut dalam pratinjau, ekspor ASS dan MP4, serta cadangan .kajian.",
      ],
      en: [
        "English Qur’an references now show the surah name too, just like in Indonesian, for example (Qur’an Al-Baqarah: 183).",
        "Detach the verse reference from the ayah and its translation and move it freely on the video, for example at the top while the ayah and translation stay at the bottom. It works in the preview, ASS and MP4 exports, and .kajian backups.",
      ],
    },
  },
  {
    version: "1.4",
    date: "2027-01-02",
    picture: {
      id: ["Garis waktu banyak jalur", "Dua bahasa sekaligus", "Enam teks Al-Qur’an", "Kata Arab lebih tepat", "Cadangan transkrip"],
      en: ["A timeline with many tracks", "Two languages at once", "Six texts of the Qur’an", "More accurate Arabic", "Backups of transcripts"],
    },
    changes: {
      id: [
        "Garis waktu kini punya jalur: teks, gambar, dan video tampil sebagai balok di atas atau di bawah rekaman. Geser balok untuk mengubah waktunya atau memindahkannya ke jalur lain, dan tarik ujungnya untuk mengubah lamanya.",
        "Potong teks, gambar, dan video di posisi putar, sama seperti rekaman. Ujung setiap bagian rekaman juga bisa ditarik, untuk membuang atau mengembalikan isinya.",
        "Tampilkan dua bahasa sekaligus: terjemahan di bawah teks aslinya, atau sebaliknya. Keduanya tampil di pratinjau, bisa diedit di daftar subtitle, dan ikut dalam semua ekspor. Ukuran dan warna teks kedua bisa diatur.",
        "Pilih satu dari enam teks Al-Qur’an dari Tanzil, termasuk Uthmani, dengan atau tanpa tanda waqaf. Font Mushaf Madinah (KFGQPC Hafs V3) ditambahkan untuk tanda-tandanya.",
        "Kata Arab yang bunyinya mirip kini dipilih menurut kata-kata di sekitarnya, dan ucapan Indonesia lebih jarang tertulis dalam huruf Arab. Transkrip yang sudah ada tidak berubah, kecuali jika subtitlenya dibuat ulang.",
        "Simpan cadangan transkrip sebagai file .kajian, lalu buka di perangkat lain. Isinya teks, terjemahan, gaya, potongan, serta gambar dan video yang Anda tambahkan, tetapi bukan rekamannya.",
        "Video yang Anda tambahkan baru dimuat menjelang waktu tampilnya, sehingga satu proyek bisa berisi lebih banyak video.",
      ],
      en: [
        "The timeline now has tracks: texts, images and videos are bars above or below the recording. Drag a bar to change when it’s seen or to put it on another track, and drag its ends to change for how long.",
        "Split texts, images and videos at the playhead, just like the recording. The ends of each part of the recording can be dragged too, to cut more away or bring it back.",
        "Show two languages at once: a translation below the original, or the other way around. Both are in the preview, can be edited in the list of subtitles, and are in every export. The second text has its own size and color.",
        "Choose one of six texts of the Qur’an from Tanzil, including Uthmani, with or without pause marks. The font of the Madinah Mushaf (KFGQPC Hafs V3) is added for their signs.",
        "Of Arabic words that sound alike, the one that fits the words around it is now chosen, and Indonesian speech is less often written in Arabic letters. Transcripts you already have stay as they are, unless you regenerate their subtitles.",
        "Save a backup of a transcript as a .kajian file, and open it on another device. It has the text, translations, style, cuts, and the images and videos you added, but not the recording.",
        "Videos you add are only loaded shortly before they are seen, so a project can have more of them.",
      ],
    },
  },
  {
    version: "1.3.1",
    date: "2027-01-01",
    changes: {
      id: [
        "Ayat yang dibaca sebagian, misalnya mulai dari tengah, kini juga punya terjemahan: bagian terjemahan yang sesuai dengan bacaannya.",
        "Jika “Satu subtitle per ayat” dimatikan, ayat dibagi menurut batas kata dan karakter, sedangkan terjemahan dan rujukannya tetap tampil sampai ayatnya selesai.",
        "Saat qari mengulang bacaan, penanda kata ikut mundur ke kata yang diulang, juga dalam video MP4 dan file subtitle. Untuk transkrip yang sudah ada, pilih Buat ulang subtitle sekali.",
        "Efek suara untuk rekaman bacaan: Studio, Masjid, atau Gema, dengan kekuatan yang bisa diatur. Efeknya terdengar di pratinjau dan ikut dalam video MP4, sedangkan rekaman aslinya tidak berubah.",
        "Video MP4 lebih tajam: bitrate-nya lebih dari dua kali lipat, dan rekaman yang kecil langsung diekspor dalam 1080p supaya subtitle-nya tajam. Perkiraan ukuran file tampil sebelum Anda mengekspor. Di Safari dan Firefox, video yang panjang mendapat bitrate yang lebih rendah.",
        "Font bawaan baru untuk ayat: KFGQPC Uthman Taha Naskh dari Kompleks Percetakan Al-Qur’an Raja Fahd di Madinah. LPMQ Isep Misbah tetap bisa dipilih, dan font yang Anda pilih sendiri tidak berubah.",
        "Memperbaiki kecerahan gambar yang berubah di setiap jeda antarsubtitle dalam video MP4.",
      ],
      en: [
        "Verses that are recited in part, such as from the middle, now have a translation too: the part of it that belongs to what is recited.",
        "With “One subtitle per verse” off, verses are divided by the word and character limits, while their translation and reference stay until the verse is over.",
        "When the reciter repeats a passage, the marked word goes back with them, also in MP4 videos and subtitle files. For transcripts you already have, choose Regenerate subtitles once.",
        "Voice effects for recitations: Studio, Mosque or Echo, as strong as you like. You hear them in the preview and they are in MP4 videos, while the recording itself stays unchanged.",
        "Sharper MP4 videos: their bitrate is more than twice as high, and small recordings are exported in 1080p from the start, for sharp subtitles. The expected file size is shown before you export. In Safari and Firefox, long videos get a lower bitrate.",
        "A new default font for verses: KFGQPC Uthman Taha Naskh, by the King Fahd Glorious Quran Printing Complex in Madinah. LPMQ Isep Misbah can still be chosen, and a font you chose yourself stays.",
        "Fixes the brightness of the picture, which changed in every pause between subtitles in MP4 videos.",
      ],
    },
  },
  {
    version: "1.3",
    date: "2027-01-01",
    picture: {
      id: ["Teks sendiri di atas video", "Angka dengan − dan +", "Cari semua pengaturan", "Favorit di satu tempat", "Tampilan dan ikon baru"],
      en: ["Your own text on the video", "Numbers with − and +", "Search every setting", "Favorites in one place", "A new look, new icons"],
    },
    changes: {
      id: [
        "Tambahkan teks sendiri di atas gambar, seperti judul kajian, nama ustadz, atau nama akun. Setiap teks punya font, ukuran, warna, jarak baris dan huruf, perataan, serta garis tepi, bayangan, atau kotaknya sendiri.",
        "Seret teks di pratinjau untuk memindahkannya, tarik sudutnya untuk mengubah ukurannya dan sisinya untuk mengubah lebarnya, lalu tentukan kapan ia tampil. Teks ini ikut dalam video MP4, bukan dalam file SRT, VTT, dan ASS.",
        "Angka di pengaturan kini berupa kotak kecil dengan tombol − dan +, bukan penggeser. Ketik angkanya atau hitungan seperti 72+24, pilih dari daftar, atau seret namanya ke samping. Ukuran huruf ditulis dalam piksel untuk video 1080p.",
        "Cari semua pengaturan dan fitur, seperti mengekspor dan menerjemahkan, dengan nama Indonesia atau Inggrisnya dan kata lain yang semakna. Tekan / untuk mencari, dan ? untuk melihat semua pintasan keyboard.",
        "Tab Favorit mengumpulkan pengaturan yang dipakai di hampir setiap video. Beri bintang pada pengaturan lain untuk menambahkannya ke sana.",
        "Menu Ekspor dikelompokkan menjadi video, subtitle, dan teks, dan menyebutkan kegunaan setiap file.",
        "Tampilan yang lebih rapi dengan ikon baru dari Reicon, dan gerakan kecil yang menunjukkan apa yang berubah. Gerakannya berkurang jika perangkat Anda diatur untuk itu.",
        "Di ponsel, nama dan tombol di bagian atas halaman tidak lagi bertumpuk.",
        "Memperbaiki kata bertanda hubung, seperti “orang-orang”, di akhir baris: dalam video MP4 dan file ASS, letaknya bisa berbeda dari pratinjau.",
        "Memperbaiki bayangan teks tanpa garis tepi, yang tidak terlihat di pratinjau Safari.",
        "Kunjungan ke situs ini kini dihitung dengan Umami, tanpa cookie. Rekaman, nama, dan isinya tidak ikut dikirim.",
      ],
      en: [
        "Add texts of your own on the picture, such as a title, the speaker’s name or your account. Every text has its own font, size, color, line height, letter spacing and alignment, and an outline, a shadow or a box.",
        "Drag a text on the preview to move it, drag a corner for its size or a side for its width, and set when it’s seen. These texts are in MP4 videos, not in SRT, VTT and ASS files.",
        "Numbers in the settings are small fields with − and + instead of sliders. Type a number or a sum such as 72+24, pick one from the list, or drag its name to the side. Letter sizes are in pixels of a 1080p video.",
        "Search all settings and features, such as exporting and translating, by their English or Indonesian name and by other words for them. Press / to search, and ? to see all keyboard shortcuts.",
        "The Favorites tab has the settings nearly every video needs. Star any other setting to add it.",
        "The Export menu is grouped into video, subtitles and text, and says what each file is for.",
        "A tidier look with new icons from Reicon, and small movements that show what changed. There are fewer of them if your device asks for that.",
        "On phones, the name and the buttons at the top of the page no longer overlap.",
        "Fixes words with a hyphen at the end of a line, such as “well-known”: in MP4 videos and ASS files, they could be in a different place than in the preview.",
        "Fixes the shadow of text without an outline, which was missing from the preview in Safari.",
        "Visits to this site are now counted with Umami, without cookies. Recordings, their names and their text are not part of it.",
      ],
    },
  },
  {
    version: "1.2",
    date: "2027-01-01",
    picture: {
      id: ["Latar, gambar, dan video berlapis", "Bingkai 16:9, 9:16, 1:1", "Video sampai 4K", "Dokumen Word", "Urungkan 200 langkah"],
      en: ["Backgrounds, images and videos", "Frames: 16:9, 9:16 and 1:1", "Video in up to 4K", "Word documents", "Undo up to 200 steps"],
    },
    changes: {
      id: [
        "Latar di belakang gambar: warna polos atau gradasi, dengan dua belas pilihan siap pakai. Untuk rekaman video, pilih bingkai 16:9, 9:16, atau 1:1, lalu latarnya terlihat di sekelilingnya.",
        "Tambahkan gambar dan video sebagai lapisan, misalnya logo atau foto. Seret untuk memindahkannya, tarik sudutnya untuk mengubah ukurannya, atur urutan dan opasitasnya, dan tentukan kapan masing-masing tampil.",
        "Gradasi gelap di belakang subtitle menjaga teksnya tetap mudah dibaca di atas gambar yang terang.",
        "Ayat dan terjemahannya bisa dipisah, misalnya ayat di tengah dan terjemahannya di bawah. Jika tetap bersama, jarak di antaranya bisa diatur.",
        "Subtitle bisa muncul dan hilang perlahan, juga dalam video MP4 dan file ASS.",
        "Kotak di belakang teks punya padding horizontal dan vertikal.",
        "Ekspor video sampai 4K. Rekaman yang lebih kecil juga bisa diperbesar: subtitle dan gambar di atasnya menjadi lebih tajam, rekamannya sendiri tidak.",
        "Ekspor dokumen Word (.docx), yang juga dibuka oleh Google Docs. Ayatnya dilengkapi nomor, terjemahan, dan rujukan seperti di subtitle.",
        "Urungkan dan Ulangi kini berlaku untuk semua pengaturan, bukan hanya teks dan potongan, sampai 200 langkah.",
        "Mencubit di trackpad memperbesar atau memperkecil garis waktu, di bagian mana pun.",
        "Baris subtitle tidak lagi berubah saat kata yang sedang diucapkan ditandai, dan kata di dalam kotaknya tampil tanpa garis tepi.",
        "Memperbaiki perbedaan antara pratinjau dan hasil ekspor: garis tepi dan bayangan huruf Arab, jarak antarkata, tebal huruf dalam file ASS, serta subtitle yang terlambat berganti dalam video MP4.",
      ],
      en: [
        "A background behind the picture: a solid color or a gradient, with twelve to start from. For a video recording, choose a 16:9, 9:16 or 1:1 frame, and the background is seen around it.",
        "Add images and videos as layers, such as a logo or a photo. Drag them to move them, drag a corner to resize them, set their order and opacity, and choose when each is seen.",
        "A dark gradient behind the subtitles keeps them easy to read on a bright picture.",
        "An ayah and its translation can be apart, for example the ayah in the middle and the translation at the bottom. Where they stay together, you can set the space between them.",
        "Subtitles can fade in and out, also in MP4 videos and ASS files.",
        "The box behind the text has a horizontal and a vertical padding.",
        "Export videos in up to 4K. A smaller recording can be enlarged too: the subtitles and images on it get sharper, the recording itself doesn’t.",
        "Export a Word document (.docx), which Google Docs opens too. Verses have their number, translation and reference, as in the subtitles.",
        "Undo and Redo now cover every setting, not only text and cuts, up to 200 steps.",
        "Pinching on a trackpad zooms the timeline in and out, anywhere on it.",
        "The lines of a subtitle no longer change when the word being spoken is marked, and a word in its box has no outline.",
        "Fixes differences between the preview and exported files: outline and shadow of Arabic letters, spaces between words, the weight of letters in ASS files, and subtitles that changed late in MP4 videos.",
      ],
    },
  },
  {
    version: "1.1.2",
    date: "2027-01-01",
    changes: {
      id: [
        "Garis waktu bisa diperbesar dan diperkecil, dari beberapa kata sampai tampilan yang jauh lebih luas: dengan penggeser, tombol + dan −, Ctrl atau ⌘ sambil menggulir, atau cubitan dua jari. Penggaris di atasnya menunjukkan waktunya.",
        "Potong rekaman di posisi putar (S) dan hapus bagian yang tidak perlu (Delete). Subtitle ikut bergeser, dan pemutaran serta semua ekspor, termasuk video MP4, mengikuti hasil potongan.",
        "File aslinya tidak berubah. Bagian yang dihapus bisa dikembalikan beserta subtitle-nya, juga setelah transkrip dibuka kembali.",
        "Buat ulang subtitle: seluruh rekaman atau satu bagian saja didengarkan lagi, misalnya dengan pilihan bahasa yang lain. Teks lama tetap ada sampai selesai, dan bisa dikembalikan dengan Urungkan.",
        "Di ponsel, tombol gunting membuka alat potong dan garis waktu yang bisa diperbesar.",
        "Memperbaiki kata yang hilang jika suntingan diurungkan selagi transkripsi masih berjalan.",
      ],
      en: [
        "The timeline zooms in and out, from a few words to a much wider view: with the slider, the + and − keys, Ctrl or ⌘ while scrolling, or a pinch with two fingers. A ruler above it shows the time.",
        "Split the recording at the playhead (S) and delete the parts you don’t need (Delete). Subtitles move along, and playback and every export, MP4 video included, follow the cut.",
        "The file itself stays as it is. Deleted parts can be restored with their subtitles, also after a transcript is opened again.",
        "Regenerate subtitles: the whole recording, or only one part, is heard again, for example with other languages. The old text stays until this is done, and Undo brings it back.",
        "On a phone, the scissors button opens the cutting tools and the timeline that can be zoomed.",
        "Fixes words that were lost when an edit was undone while a transcription was still running.",
      ],
    },
  },
  {
    version: "1.1.1",
    date: "2027-01-01",
    changes: {
      id: [
        "Memperbaiki halaman yang tetap kosong jika aplikasi dibuka tepat saat versi baru sedang diterbitkan. Browser yang mengalaminya pulih sendiri, dan transkrip yang tersimpan tidak berubah.",
        "Alamat yang tidak ada kini dijawab dengan halaman yang mengatakannya, bukan dengan halaman awal.",
      ],
      en: [
        "Fixes a page that stayed blank when the app was opened just while a new version was being published. Browsers that ran into it recover by themselves, and saved transcripts are not changed.",
        "An address that doesn’t exist is now answered with a page that says so, not with the start page.",
      ],
    },
  },
  {
    version: "1.1",
    date: "2027-01-01",
    picture: {
      id: ["Mode Murottal mengenali ayat", "Kutipan ayat dalam kajian", "Waktu tepat setiap kata", "Terjemahan dan rujukan", "Font mushaf Kemenag"],
      en: ["Murottal mode finds the verses", "Quoted verses in talks", "Exact time of every word", "Translation and reference", "Kemenag’s Qur’an font"],
    },
    changes: {
      id: [
        "Mode Murottal, untuk rekaman yang seluruhnya bacaan Al-Qur’an. Pilih Kajian atau Murottal sebelum memilih file.",
        "Ayat yang dibaca dikenali selagi transkripsi berjalan dan langsung dipasang: teks Tanzil lengkap dengan harakat, nomor, terjemahan, dan rujukannya. Surahnya dideteksi otomatis atau Anda pilih sendiri, dan semuanya bisa diurungkan.",
        "Daftar ayat menggantikan transkrip kata demi kata. Ubah surah, nomor ayat, serta waktu mulai dan selesainya, tambahkan ayat yang tidak terdengar, dan periksa ayat yang ditandai kurang yakin.",
        "Mode Murottal hanya mengunduh model bahasa Arab: 40 MB, bukan 98 MB.",
        "Font Al-Qur’an baru dan menjadi bawaan: LPMQ Isep Misbah dari Kementerian Agama RI, dengan nomor ayat di dalam hiasannya.",
        "Mengenali kutipan Al-Qur’an dalam transkrip kajian dan mengusulkan surah serta ayatnya. Setelah Anda setujui, kata-katanya diganti dengan teks Tanzil lengkap dengan harakat, beserta rujukannya jika diinginkan.",
        "Jika kalimatnya ada di beberapa ayat, Anda memilih sendiri ayat yang dimaksud. Dalam kajian, tidak ada yang diganti tanpa persetujuan Anda, dan setiap penggantian bisa diurungkan.",
        "Cari ayat dari kata-kata Arab yang Anda pilih sendiri, untuk kutipan yang pendek atau kurang jelas terdengar.",
        "Pencarian ayat berjalan di perangkat Anda. Teksnya tidak dikirim ke mana pun.",
        "Satu subtitle untuk setiap ayat, dengan nomor ayat, terjemahan (Kementerian Agama RI atau Saheeh International), dan rujukannya. Masing-masing bisa dimatikan, dan terjemahannya punya ukuran serta warna sendiri.",
        "Subtitle ayat mengikuti bacaan: muncul begitu suara qari terdengar, tidak terpotong oleh jeda napas dan bacaan panjang, dan tampil sampai suaranya berhenti.",
        "Waktu setiap kata ayat dicari langsung dalam suara bacaannya, sehingga subtitle dan penanda kata muncul tepat bersama suara qari. Modelnya (7 MB) diunduh sekali saja, saat Anda memasang ayat pertama, lalu bekerja di perangkat Anda.",
        "Gaya subtitle baru: Tilawah.",
        "Memperbaiki suara video di Safari, yang bisa hilang atau terputus-putus saat diputar.",
        "Memperbaiki urutan kata Arab dalam file ASS yang menandai kata yang sedang diucapkan.",
      ],
      en: [
        "Murottal mode, for recordings that are a recitation of the Qur’an from start to end. Choose Kajian or Murottal before you choose the file.",
        "The verses that are recited are recognized while the transcription runs, and put in place at once: the Tanzil text with all its vowel signs, number, translation and reference. The surah is detected, or you choose it yourself, and all of it can be undone.",
        "A list of verses takes the place of the transcript. Change the surah, the number of a verse, and when it starts and ends, add verses that were not heard, and check those marked as unsure.",
        "Murottal mode only downloads the Arabic model: 40 MB instead of 98 MB.",
        "A new font for the Qur’an, which is the default: LPMQ Isep Misbah by the Indonesian Ministry of Religious Affairs, with the number of the verse inside its ornament.",
        "Recognizes quotations of the Qur’an in the transcript of a talk and suggests the surah and ayah. Once you agree, the words are replaced with the Tanzil text with all its vowel signs, and a reference if you want one.",
        "When the same words occur in several verses, you choose the one that is meant. In a talk, nothing is replaced without your say, and every replacement can be undone.",
        "Look up the verse for Arabic words you select yourself, for quotations that are short or hard to hear.",
        "The search runs on your device. The text is not sent anywhere.",
        "One subtitle for every verse, with its number, its translation (Indonesian Ministry of Religious Affairs or Saheeh International) and its reference. Each can be turned off, and the translation has a size and color of its own.",
        "Subtitles of verses follow the recitation: they appear as soon as the reciter’s voice is heard, are not cut up by breaths and long notes, and stay until the voice ends.",
        "The time of every word of a verse is found in the sound of the recitation itself, so subtitles and the marked word appear right with the reciter’s voice. The model for it (7 MB) is downloaded once, when you place the first verse, and works on your device.",
        "A new subtitle style: Recitation.",
        "Fixed the sound of videos in Safari, which could be missing or break up while playing.",
        "Fixed the order of Arabic words in ASS files that mark the word being spoken.",
      ],
    },
  },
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
    picture: {
      id: ["Tiga bahasa dalam satu rekaman", "Tidak ada yang diunggah", "Koreksi, cari, ganti teks", "Atur gaya subtitle", "Ekspor video bersubtitle"],
      en: ["Three languages in one recording", "Nothing is uploaded", "Correct, find, replace text", "Style your subtitles", "Export video with subtitles"],
    },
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
