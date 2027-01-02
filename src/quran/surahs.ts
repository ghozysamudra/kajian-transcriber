/** The names of the 114 surahs, as the Indonesian Ministry of Religious Affairs spells them. */
export const SURAH_NAMES: readonly string[] = `
  Al-Fatihah|Al-Baqarah|Ali ‘Imran|An-Nisa’|Al-Ma’idah|Al-An‘am|Al-A‘raf|Al-Anfal|At-Taubah|Yunus|Hud|Yusuf|Ar-Ra‘d|Ibrahim|Al-Hijr|An-Nahl|
  Al-Isra’|Al-Kahf|Maryam|Taha|Al-Anbiya’|Al-Hajj|Al-Mu’minun|An-Nur|Al-Furqan|Asy-Syu‘ara’|An-Naml|Al-Qasas|Al-‘Ankabut|Ar-Rum|Luqman|
  As-Sajdah|Al-Ahzab|Saba’|Fatir|Yasin|As-Saffat|Sad|Az-Zumar|Gafir|Fussilat|Asy-Syura|Az-Zukhruf|Ad-Dukhan|Al-Jasiyah|Al-Ahqaf|Muhammad|
  Al-Fath|Al-Hujurat|Qaf|Az-Zariyat|At-Tur|An-Najm|Al-Qamar|Ar-Rahman|Al-Waqi‘ah|Al-Hadid|Al-Mujadalah|Al-Hasyr|Al-Mumtahanah|As-Saff|
  Al-Jumu‘ah|Al-Munafiqun|At-Tagabun|At-Talaq|At-Tahrim|Al-Mulk|Al-Qalam|Al-Haqqah|Al-Ma‘arij|Nuh|Al-Jinn|Al-Muzzammil|Al-Muddassir|
  Al-Qiyamah|Al-Insan|Al-Mursalat|An-Naba’|An-Nazi‘at|‘Abasa|At-Takwir|Al-Infitar|Al-Mutaffifin|Al-Insyiqaq|Al-Buruj|At-Tariq|Al-A‘la|
  Al-Gasyiyah|Al-Fajr|Al-Balad|Asy-Syams|Al-Lail|Ad-Duha|Asy-Syarh|At-Tin|Al-‘Alaq|Al-Qadr|Al-Bayyinah|Az-Zalzalah|Al-‘Adiyat|Al-Qari‘ah|
  At-Takasur|Al-‘Asr|Al-Humazah|Al-Fil|Quraisy|Al-Ma‘un|Al-Kausar|Al-Kafirun|An-Nasr|Al-Lahab|Al-Ikhlas|Al-Falaq|An-Nas`
  .split("|")
  .map((name) => name.trim());

/** Spellings of surah names in English where they differ from the Indonesian Ministry of Religious Affairs. */
const ENGLISH_NAMES: Readonly<Record<number, string>> = {
  9: "At-Tawbah",
  26: "Ash-Shu‘ara’",
  40: "Ghafir",
  42: "Ash-Shura",
  45: "Al-Jathiyah",
  51: "Adh-Dhariyat",
  59: "Al-Hashr",
  64: "At-Taghabun",
  74: "Al-Muddaththir",
  84: "Al-Inshiqaq",
  88: "Al-Ghashiyah",
  91: "Ash-Shams",
  92: "Al-Layl",
  94: "Ash-Sharh",
  102: "At-Takathur",
  106: "Quraysh",
  108: "Al-Kawthar",
};

/** How many verses each of them has. */
export const SURAH_LENGTHS: readonly number[] = [
  ...[7, 286, 200, 176, 120, 165, 206, 75, 129, 109, 123, 111, 43, 52, 99, 128, 111, 110, 98, 135, 112, 78, 118, 64, 77, 227, 93, 88, 69],
  ...[60, 34, 30, 73, 54, 45, 83, 182, 88, 75, 85, 54, 53, 89, 59, 37, 35, 38, 29, 18, 45, 60, 49, 62, 55, 78, 96, 29, 22, 24, 13, 14, 11],
  ...[11, 18, 12, 12, 30, 52, 52, 44, 28, 28, 20, 56, 40, 31, 50, 40, 46, 42, 29, 19, 36, 25, 22, 17, 19, 26, 30, 20, 15, 21, 11, 8, 8],
  ...[19, 5, 8, 8, 11, 11, 8, 3, 9, 5, 4, 7, 3, 6, 3, 5, 4, 5, 6],
];

/** A stretch of a surah: verse `ayah`, or `ayah` to `last`. */
export interface Reference {
  surah: number;
  ayah: number;
  last: number;
}

const verses = ({ ayah, last }: Reference) => (last > ayah ? `${ayah}–${last}` : `${ayah}`);

/** The name of surah `surah` (1-indexed), in Indonesian or English spelling. */
export const surahName = (surah: number, lang: "id" | "en" = "id") => (lang === "en" && ENGLISH_NAMES[surah]) || SURAH_NAMES[surah - 1];

/** "Al-Baqarah: 183" */
export const nameOf = (r: Reference) => `${SURAH_NAMES[r.surah - 1]}: ${verses(r)}`;

/**
 * The reference as it stands in the text, after the verse. Its parts are joined by no-break spaces: it is one word of
 * the transcript, and never torn apart by the end of a line. There is no full stop in "QS", which would end a sentence.
 */
export const citation = (r: Reference, lang: "id" | "en") =>
  (lang === "id" ? `(QS ${nameOf(r)})` : `(Qur’an ${surahName(r.surah, "en")}: ${verses(r)})`).replace(/ /g, "\u00A0");
