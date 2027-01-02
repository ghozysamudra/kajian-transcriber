# Kajian Transcriber

**Bahasa Indonesia** · [English](README.en.md)

[![Kajian Transcriber: kajian jadi teks dan subtitle, tanpa diunggah. Bahasa Indonesia, Arab, dan Inggris; ayat Al-Qur’an dikenali; terjemahkan subtitle; koreksi, cari, dan ganti teks; potong rekaman; atur gaya subtitle; latar, gambar, dan teks; ekspor video sampai 4K; SRT, VTT, ASS, TXT, dan Word.](public/og.png)](https://srt.syameela.id/)

**[Buka aplikasinya](https://srt.syameela.id/)** · Versi 1.4 ([riwayat versi](https://srt.syameela.id/changelog))

Mengubah rekaman panjang yang mencampur bahasa Indonesia, Arab, dan Inggris menjadi transkrip dan subtitle. Semuanya
berjalan di browser dengan WebAssembly: rekaman tidak pernah meninggalkan perangkat Anda.

Pengenalan suaranya memakai [TinyASR](https://huggingface.co/TelegramMessenger/TinyASR), dan antarmukanya memakai
[Kumo UI](https://kumo-ui.com).

## Menjalankan di komputer sendiri

```sh
npm install
npm run dev
```

Lalu buka <http://localhost:5173>. Diperlukan Node 22.12 atau yang lebih baru.

Saat pertama kali dijalankan, tiga model TinyASR dan satu pendeteksi suara (98 MB) diunduh ke `public/models/` dan
dicocokkan dengan checksum-nya. Setelah itu tidak ada lagi yang membutuhkan internet. Dua model lain sudah ada di
repositori ini: yang menemukan waktu ayat (7 MB, di `public/quran`) dan yang mengoreksi kata Arab (4 MB, di
`public/arabic`).

## Yang bisa dilakukan

- **Membuka audio dan video.** MP3, M4A, WAV, FLAC, OGG, Opus, MP4, MOV, MKV, WebM, MTS. Suara dari video dibaca
  langsung, tanpa konversi. AVI, WMV, dan FLV tidak dapat dibaca di browser.
- **Mentranskripsi ketiga bahasa.** Teks muncul selagi proses berjalan. Transkripsi bisa dihentikan dan dilanjutkan
  nanti.
- **Punya mode sendiri untuk murottal.** Untuk rekaman yang seluruhnya bacaan Al-Qur'an, pilih Murottal sebelum memilih
  file. Ayatnya dikenali dan dipasang selagi transkripsi berjalan, lalu ditampilkan satu per satu: ubah surah, nomor ayat,
  atau waktunya, tambahkan ayat yang tidak terdengar, dan urungkan semuanya. Hanya model bahasa Arab yang diunduh (44 MB,
  bukan 102 MB).
- **Memperbaiki teks.** Klik sebuah kata untuk mendengarnya. Pilih beberapa kata untuk mengeditnya, atau agar
  didengarkan ulang sebagai bahasa lain. Kata yang kurang diyakini model diberi garis bawah titik-titik. Cari dan ganti
  berlaku untuk seluruh transkrip, dan semuanya bisa diurungkan.
- **Memotong rekaman.** Perbesar garis waktu sampai terlihat kata demi kata, juga dengan mencubit di trackpad, potong di
  posisi putar, lalu hapus bagian yang tidak perlu. Subtitle ikut bergeser, dan semua ekspor mengikuti hasil potongan.
  File aslinya tidak berubah, jadi bagian yang dihapus selalu bisa dikembalikan.
- **Menyusun semuanya di jalur.** Teks, gambar, dan video tampil sebagai balok di garis waktu, di atas atau di bawah
  rekaman. Geser ke waktu atau jalur lain, tarik ujungnya, atau potong di posisi putar. Ujung setiap bagian rekaman juga
  bisa ditarik.
- **Membuat ulang subtitle.** Seluruh rekaman atau satu bagian saja didengarkan lagi, misalnya dengan pilihan bahasa yang
  lain. Teks lama tetap ada sampai selesai, dan bisa dikembalikan.
- **Mengenali kutipan Al-Qur'an.** Aplikasi mengusulkan surah dan ayat dari bacaan yang ditemukannya. Setelah Anda
  setujui, kata-katanya diganti dengan teks Tanzil lengkap dengan harakat, beserta rujukannya jika diinginkan. Ayat juga
  bisa dicari dari kata-kata yang Anda pilih. Pencariannya berjalan di browser.
- **Membuat subtitle sepanjang yang Anda mau.** Atur jumlah kata atau karakter maksimal yang ditampilkan sekaligus, satu
  atau dua baris, dan di mana subtitle baru dimulai. Setiap subtitle bisa dipisah, digabung, dan diedit.
- **Menampilkan ayat seperti dalam mushaf.** Pilih salah satu dari enam teks Al-Qur'an dari Tanzil (Simple, Simple
  Plain, Simple Minimal, Simple Clean, Uthmani, dan Uthmani Minimal) atau teks IndoPak / Mushaf Standar Indonesia
  (Kemenag RI), dengan atau tanpa tanda waqaf; teks Uthmani dan tanda waqaf memakai font Mushaf Madinah (KFGQPC Hafs V3),
  teks IndoPak memakai LPMQ Isep Misbah, dan font lain yang mendukung semua tandanya (seperti DigitalKhatt IndoPak) juga
  bisa dipilih. Setiap ayat
  mendapat satu subtitle dengan nomornya, terjemahan Indonesia, Inggris, atau keduanya sekaligus (dengan salah satunya sebagai terjemahan utama), dan rujukannya; masing-masing bisa dimatikan.
  Waktu setiap katanya dicari langsung dalam suara bacaan, sehingga subtitle muncul begitu suara qari terdengar, tidak
  terpotong jeda napas, dan tampil sampai suaranya berhenti. Jika hanya sebagian ayat yang dibaca, misalnya karena
  rekamannya dimulai di tengah ayat, terjemahan yang tampil adalah terjemahan bagian itu. Ayat juga bisa dibagi menjadi
  subtitle yang lebih pendek, sedangkan terjemahannya tetap tampil sampai ayatnya selesai.
- **Melihat pratinjau dan mengatur gayanya** langsung di atas video: font untuk huruf Latin dan Arab (bawaan untuk Arab:
  KFGQPC Uthman Taha Naskh dari Kompleks Percetakan Al-Qur'an Raja Fahd di Madinah), ukuran, warna, garis tepi, bayangan, kotak beserta
  padding-nya, penanda pada kata yang sedang diucapkan, yang ikut mundur ketika qari mengulang bacaannya, serta subtitle yang
  muncul dan hilang perlahan (fade). Seret subtitle untuk memindahkannya. Jarak antara ayat dan terjemahannya bisa diatur, atau keduanya dipisah, misalnya ayat di
  tengah dan terjemahannya di bawah; rujukan ayat juga bisa dipisahkan dan digeser bebas, misalnya di bagian atas.
- **Menambahkan teks sendiri,** seperti judul kajian, nama ustadz, atau nama akun. Setiap teks punya font, ukuran, warna,
  jarak baris dan huruf, perataan, serta garis tepi, bayangan, atau kotaknya sendiri, dan kata Arab di dalamnya memakai
  font Arab. Seret teks di pratinjau untuk memindahkannya, tarik sudutnya untuk mengubah ukurannya dan sisinya untuk
  mengubah lebarnya, lalu tentukan kapan ia tampil.
- **Menambahkan latar, gambar, dan video.** Beri latar polos atau gradasi, lalu taruh logo, foto, dan video di depannya
  sebagai lapisan: seret untuk memindahkannya, tarik sudutnya untuk mengubah ukurannya, atur urutannya, dan tentukan kapan
  masing-masing tampil. Gradasi gelap di belakang subtitle menjaga teksnya tetap mudah dibaca di atas gambar yang terang.
  Rekaman video juga bisa ditaruh dalam bingkai 16:9, 9:16, atau 1:1. Semuanya ikut dalam video MP4 yang diekspor.
- **Memberi bacaan suara seperti murottal studio.** Di mode Murottal, pilih gaung studio, gaung masjid, atau gema, lalu
  atur kekuatannya. Efeknya terdengar di pratinjau dan ikut dalam video MP4. Rekaman aslinya tidak berubah.
- **Menerjemahkan dengan kunci API Gemini sendiri (BYOK).** Terjemahkan transkrip Arab, Indonesia, atau Inggris ke bahasa
  lain memakai kunci Google AI Studio gratis, lengkap dengan panduan langkah demi langkah di dalam aplikasi. Hasil
  terjemahan disimpan sebagai jalur terpisah yang dapat diedit, dipratinjau, dan diekspor ke semua format.
- **Menampilkan dua bahasa sekaligus.** Nyalakan "Dua bahasa" untuk menaruh terjemahan di bawah teks aslinya, atau
  sebaliknya. Keduanya dipasangkan per kalimat, tampil di pratinjau dan di daftar subtitle, bisa diedit di sana, dan ikut
  dalam semua ekspor: video, SRT, VTT, ASS, Word, dan teks. Ukuran dan warna teks kedua bisa diatur. Ayat Al-Qur'an tetap
  memakai terjemahannya sendiri.
- **Mendekatkan yang paling sering dipakai.** Pengaturan yang dipakai di hampir setiap video berkumpul di satu tab, dan
  pengaturan lain bisa ditambahkan ke sana dengan bintang. Pencarian menemukan semua pengaturan dan fitur, seperti
  mengekspor dan menerjemahkan, dengan nama Indonesia atau Inggrisnya dan kata lain yang semakna. Tekan `/` untuk mencari,
  dan `?` untuk melihat semua pintasan keyboard.
- **Mengurungkan dan mengulangi** setiap perubahan pada teks, subtitle dan gayanya, lapisan, serta potongan, sampai 200
  langkah selama transkripnya terbuka.
- **Mengekspor** video MP4 sampai 4K dengan subtitle bergaya yang menyatu dengan gambar (rekaman penuh atau klip, untuk
  file video maupun audio saja), juga SRT, VTT, ASS (dengan font, warna, dan posisi), dokumen Word yang juga dibuka oleh
  Google Docs, serta teks biasa dengan atau tanpa waktu. Rekaman yang kecil diperbesar ke 1080p, kecuali Anda memilih ukuran
  lain, agar subtitle di atasnya tajam.

Transkrip disimpan di browser. Rekamannya tidak disalin. Chrome dan Edge menyimpan tautan ke filenya, sehingga rekaman
terbuka lagi setelah halaman dimuat ulang, kadang setelah meminta izin. Di Safari dan Firefox, pilih kembali filenya.
Teks, gambar, dan video yang Anda tambahkan disimpan di browser bersama transkripnya.

Jika data browser dihapus, transkripnya ikut hilang. Karena itu, simpan cadangannya dari daftar transkrip atau dari menu
Ekspor. File `.kajian` itu berisi semuanya kecuali rekamannya: teks, terjemahan, subtitle dan gayanya, potongan, serta
gambar dan video yang Anda tambahkan. Buka di perangkat lain dengan "Buka cadangan", atau seret ke halaman awal, lalu
pilih lagi rekamannya di sana. Membuka cadangan tidak pernah menimpa transkrip yang sudah ada.

## Cara ketiga bahasa digabungkan

Sebuah model TinyASR hanya mengenal bahasanya sendiri, dan menuliskan *sesuatu* untuk ucapan apa pun yang didengarnya.
Karena itu ketiganya mendengarkan seluruh rekaman, lalu [`src/pipeline`](src/pipeline) memutuskan mana yang dipercaya:

1. **Mendengarkan.** Pendeteksi suara memotong rekaman pada jeda menjadi blok sekitar satu menit. Setiap model
   mentranskripsi setiap blok, dan melaporkan seberapa yakin ia pada setiap kata. Di antara kata Arab yang bunyinya
   mirip, seperti سارعوا dan سارقوا, dipilih yang cocok dengan kata-kata di sekitarnya, menurut model frasa Arab
   ([`phrases.rs`](engine/src/phrases.rs)) yang dibuat dari Al-Qur'an, kitab-kitab hadis, dan 65 kitab lain.
2. **Memilih** ([`fuse.ts`](src/pipeline/fuse.ts)). Kata yang diyakini dan ada di kamus suatu bahasa mendukung bahasa itu,
   sedangkan kata yang tidak dikenal melemahkannya. Model bahasa Arab menuliskan ucapan apa pun dengan huruf Arab:
   "kecuali" menjadi كاتشوالي. Karena itu setiap kata Arab dinilai dari seberapa yakin modelnya dan seberapa lazim kata
   itu di tempatnya ([`odds.ts`](src/pipeline/odds.ts)). Teks Indonesia dan Arab juga dibandingkan menurut bunyinya
   ([`sound.ts`](src/pipeline/sound.ts)): "illa zilluhu" dan إلا ظله memiliki konsonan yang sama dan bukan kata Indonesia,
   jadi itu kutipan. Berpindah bahasa ada harganya, sehingga pilihannya tidak berubah-ubah.
3. **Mendengarkan lagi** ([`second-look.ts`](src/pipeline/second-look.ts)). Frasa pendek berbahasa Arab atau Inggris sering
   hilang di dalam kalimat Indonesia. Di bagian yang ada suara orang tetapi teksnya kosong atau meragukan, setiap model
   mendengarkan potongan itu saja sekali lagi. Hasilnya mengisi yang kosong, tetapi tidak menggantikan kata yang
   sebenarnya, yang sudah didengar di dalam kalimatnya. Frasa yang dikarang model suara dari derau, seperti "Terima
   kasih", dibuang.
4. **Menyatukan** ([`pick.ts`](src/pipeline/pick.ts), [`polish.ts`](src/pipeline/polish.ts)). Di titik pergantian model,
   kata yang ditulis oleh keduanya disimpan sekali saja, dan kata yang jatuh di antaranya tidak hilang. Huruf besar dan
   titik di tengah kalimat dihapus, lalu teks dibagi menjadi paragraf.

## Yang bisa diharapkan

- **Kecepatan.** Satu jam kajian memerlukan sekitar 12 menit di server 4 inti. Komputer yang lebih cepat memerlukan waktu
  lebih singkat.
- **Memori.** Sampai sekitar 2 GB selama transkripsi, lebih sedikit jika bahasanya lebih sedikit.
- **Bahasa.** Aturannya disesuaikan dengan 96 menit kajian nyata (17 rekaman dari dua pembicara) yang memiliki transkrip
  tertulis, serta rekaman yang mencampur ketiga bahasa atau berbahasa Jawa. Dalam 103 menit dari 20 kajian yang tidak
  dipakai untuk penyetelan, 16 dari 13.069 kata Indonesia muncul sebagai kata Arab yang keliru, dan 86 dari 1.429 kata
  Arab tertulis (6%) tidak cocok dengan transkrip (salah, tidak ada di transkrip, atau keliru). Istilah agama yang terus
  muncul dalam aksara yang salah bisa ditambahkan ke [`kajian-words.ts`](src/pipeline/kajian-words.ts).
- **Kata.** Dalam kalimat yang dibacakan dari ketiga bahasa dan disambung menjadi satu, sekitar 7% kata Indonesia dan
  Inggris serta 11% kata Arab salah. Kajian lebih sulit daripada kalimat yang dibacakan: dalam 20 kajian yang belum
  dipakai untuk penyetelan di atas, 88% kata Indonesia cocok dengan transkrip tertulis (sisanya mencakup kata pengisi
  dan perubahan susunan kalimat yang tidak ditulis penyalin). Nama, judul kitab, dan kutipan hadis paling banyak perlu
  diperbaiki. Cocokkan ayat Al-Qur'an dan hadis dengan sumbernya sebelum diterbitkan.
- **Browser.** Diuji di Chromium, Firefox, dan WebKit, mesin yang dipakai Safari, di Linux. Belum diuji di Safari sendiri.
- **Kutipan Al-Qur'an.** Dalam uji dengan ayat yang hurufnya sengaja dirusak 6%, ayatnya ditemukan pada 97% kutipan
  sepanjang 6 sampai 9 kata, 77% kutipan 4 sampai 5 kata, dan 26% kutipan 3 kata. Batas kutipan kadang meleset satu atau
  dua kata, dan hadis yang kalimatnya mirip ayat bisa ikut diusulkan. Karena itu setiap usulan perlu Anda periksa. Teksnya
  mengikuti riwayat Hafs dari Ashim.
- **Murottal.** Dalam 20 bacaan dari delapan qari, semua ayat dikenali secara berurutan. Dalam 100 detik pertama setiap
  bacaan, separuh dari 186 ayat dimulai paling banyak 0,12 detik dari waktu yang dipublikasikan, dan sembilan dari sepuluh
  paling banyak 0,4 detik. Bagian ayat yang diulang qari tidak ditulis dua kali: subtitlenya ikut mundur bersama suaranya.
  Bacaan yang bising, dibaca beberapa orang, atau memakai riwayat selain Hafs hampir belum atau belum diuji, jadi periksa
  ayatnya sebelum diterbitkan. Periksa juga terjemahan ayat yang dibaca sebagian: bagian yang sesuai diperkirakan dari
  panjang dan tanda bacanya.
- **Waktu ayat.** Dalam enam bacaan murattal dengan waktu kata yang sudah dipublikasikan, separuh dari 532 kata meleset
  paling banyak 0,03 detik, dan sembilan dari sepuluh paling banyak 0,13 detik, setelah dikurangi selisih tetap waktu
  terbitan setiap qari (0,02 sampai 0,2 detik). Dengan gema buatan yang kuat, sekitar tiga perempat kata berada dalam
  0,2 detik. Bacaan yang sangat lambat dan bergema masih bisa meleset lebih dari satu detik. Modelnya dibuat untuk riwayat Hafs;
  riwayat Ad-Duri baru dicoba pada dua potongan bacaan. Dua menit bacaan memerlukan sekitar lima detik di server 4 inti.
  Ini hanya bekerja jika filenya terbuka dan ayatnya sudah dipasang.
- **Video hasil ekspor.** Pada 1080p dengan 30 gambar per detik, kualitas Tinggi memerlukan paling banyak sekitar 120 MB per
  menit dan Standar separuhnya, dan jauh lebih sedikit jika gambarnya jarang bergerak. Chrome dan Edge menyimpan langsung ke
  disk. Safari dan Firefox menahan filenya di memori, sehingga di sana video kualitas Tinggi yang lebih panjang dari sekitar
  16 menit, atau sekitar 6 menit di ponsel, mendapat bitrate yang lebih rendah.
- **Harakat.** Teks Arab ditulis tanpa harakat, kecuali ayat, yang memakai teks Al-Qur'an.

## Memasang di server

[Situsnya](https://srt.syameela.id/) berada di Cloudflare Pages, yang membangun dan menerbitkan setiap push ke `main`.
Untuk melakukan hal yang sama dengan salinan repositori ini, isi perintah build dengan `npm run build` dan direktori
keluaran dengan `dist`.

`npm run build` menulis situs statis ke `dist/` (sekitar 120 MB, hampir semuanya model) yang juga bisa dipasang di server
web lain, di akar sebuah domain. Tidak ada file yang lebih besar dari 17 MB. Sajikan lewat https: tanpanya, browser tidak
menyimpan model dan hanya bisa membaca sebagian format.

Halaman hasil build memiliki Content Security Policy yang hanya mengizinkannya berhubungan dengan servernya sendiri,
dengan server [Umami](https://umami.is) yang menghitung kunjungan ke situs (`analytics.ghozy.web.id`), dan, bila Anda
memilih menerjemahkan dengan kunci API Anda, dengan Google Gemini API (`generativelanguage.googleapis.com`). Rekaman tidak
pernah dikirim ke mana pun. Umami bekerja tanpa cookie, dan nama rekaman serta alamat transkrip tidak disampaikan
kepadanya.

Untuk salinan di server Anda sendiri, hapus baris Umami di `index.html`, `changelog.html`, dan `licenses.html`, atau ganti
dengan milik Anda, lalu sesuaikan alamatnya di `vite.config.ts`.

## Mengembangkan

| Folder                               | Isi                                                                       |
| ------------------------------------ | ------------------------------------------------------------------------- |
| `src/app`                            | Antarmuka                                                                 |
| `src/state`                          | Transkrip yang terbuka, urungkan, pemutaran, transkrip tersimpan          |
| `src/pipeline`                       | Penggabungan bahasa, subtitle, pencarian                                  |
| `src/asr`, `src/media`, `src/models` | Worker pengenal suara, pembacaan file, pengunduhan model                  |
| `src/quran`                          | Teks Al-Qur'an, terjemahannya, pencarian kutipan, pengenalan murottal     |
| `src/timing`                         | Pencarian waktu setiap kata ayat dalam suara bacaannya                    |
| `src/translate`                      | Segmentasi kalimat, klien REST Gemini (BYOK), dan konfigurasi terjemahan  |
| `src/style`, `src/export`            | Gaya dan font subtitle, format file                                       |
| `src/scene`                          | Latar belakang dan lapisan: tempat, ukuran, dan waktu tampilnya           |
| `engine`                             | Mesin WebAssembly: kode Rust TinyASR, dua patch, dan koreksi kata Arab    |

`npm test` menjalankan pengujian, `npm run typecheck` memeriksa tipe.

Untuk versi baru, ubah nomornya di `package.json` (`npm version --no-git-tag-version 1.4.0`) dan jelaskan isinya di bagian
atas [`src/app/releases.ts`](src/app/releases.ts), dalam kedua bahasa. Situs menampilkan keduanya; sebuah pengujian
memastikan nomornya cocok. Versi utama, seperti 1.4, juga punya gambar: tulis isi petaknya di sana, pilih ikonnya di
[`scripts/build-pictures.mjs`](scripts/build-pictures.mjs), lalu jalankan skrip itu. Skrip yang sama menggambar
`public/og.png`.

Mesin yang sudah dibangun termasuk dalam proyek ini (`public/engine`). Untuk membangunnya lagi, pasang
[Rust](https://rustup.rs), jalankan `rustup target add wasm32-unknown-unknown`, lalu `engine/build.sh`. Model waktu ayat
(`public/quran/aligner.bin`) dibuat oleh [`scripts/build-aligner.mjs`](scripts/build-aligner.mjs), dan model frasa Arab
(`public/arabic/phrases.bin`) oleh [`scripts/build-phrases.mjs`](scripts/build-phrases.mjs). File yang diperlukan
masing-masing disebutkan di bagian atasnya. Ungkapan Arab yang sering diucapkan dalam kajian tetapi masih salah ditulis
bisa ditambahkan ke [`arabic-formulas.txt`](scripts/arabic-formulas.txt) sebelum modelnya dibuat lagi.

## Lisensi

TinyASR berada di bawah Apache License 2.0, begitu juga
[mfa-quran-hafs](https://huggingface.co/Quran-Lab/mfa-quran-hafs) dari Quran-Lab, asal model waktu ayat. Daftar kata di `src/pipeline` berasal dari
[wordfreq](https://github.com/rspeer/wordfreq) dan berada di bawah CC BY-SA 4.0
([rincian](src/pipeline/words.LICENSE.md)). Model frasa Arab di `public/arabic` dibuat dari
[Wikisource berbahasa Arab](https://ar.wikisource.org), [hadith-api](https://github.com/fawazahmed0/hadith-api), teks
Tanzil, dan wordfreq, dan juga berada di bawah CC BY-SA 4.0 ([rincian](src/licenses/arabic-phrases.txt)). Teks Al-Qur'an Tanzil di `src/quran/quran-*.txt` (Simple hingga Uthmani Minimal) berasal dari
[Tanzil Project](https://tanzil.net), berada di bawah CC BY 3.0, dan tidak boleh diubah. Teks IndoPak di
`src/quran/quran-indopak.txt` bersumber dari Mushaf Standar Indonesia, Lajnah Pentashihan Mushaf Al-Qur'an, Kementerian
Agama RI ([rincian](src/licenses/kemenag-quran.txt)). Kedua terjemahannya, dari
Kementerian Agama RI dan Saheeh International, berasal dari [QuranEnc.com](https://quranenc.com). Isinya juga tidak boleh
diubah, dan versinya perlu mengikuti versi terbaru: ganti file CSV-nya, lalu sesuaikan nomor versi di
`src/quran/meaning.ts`, `src/app/works.ts`, dan `src/licenses/quranenc.txt`. Font KFGQPC Uthman Taha Naskh dan KFGQPC Hafs
V3 di `src/fonts` berasal dari [Kompleks Percetakan Al-Qur'an Raja Fahd](https://qurancomplex.gov.sa/fonts) dan boleh
dibagikan secara gratis, tetapi tidak boleh dijual atau diubah, termasuk dikompresi ke WOFF2
([Naskh](src/licenses/kfgqpc-naskh.txt), [Hafs](src/licenses/kfgqpc-hafs.txt)). Font LPMQ Isep
Misbah di `src/fonts` dibuat oleh Lajnah Pentashihan Mushaf Al-Qur'an dari kementerian yang sama, yang menyatakan bahwa pengembang
aplikasi Al-Qur'an dan masyarakat umum boleh memakainya secara gratis; font ini tidak disertai teks lisensi
([rincian](src/licenses/lpmq-isep-misbah.txt)). Font DigitalKhatt IndoPak di `src/fonts` dibuat oleh DigitalKhatt
(disponsori Tarteel AI / QUL) di bawah OFL 1.1 ([rincian](src/licenses/digital-khatt-indopak.txt)). Semua karya lain
yang dimuat aplikasi ini tercantum di [`src/app/works.ts`](src/app/works.ts) dan ditampilkan di [halaman lisensi](https://srt.syameela.id/licenses).
