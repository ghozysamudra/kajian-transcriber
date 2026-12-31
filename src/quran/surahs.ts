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

/** A stretch of a surah: verse `ayah`, or `ayah` to `last`. */
export interface Reference {
  surah: number;
  ayah: number;
  last: number;
}

const verses = ({ ayah, last }: Reference) => (last > ayah ? `${ayah}–${last}` : `${ayah}`);

/** "Al-Baqarah: 183" */
export const nameOf = (r: Reference) => `${SURAH_NAMES[r.surah - 1]}: ${verses(r)}`;

/**
 * The reference as it stands in the text, after the verse. Its parts are joined by no-break spaces: it is one word of
 * the transcript, and never torn apart by the end of a line. There is no full stop in "QS", which would end a sentence.
 */
export const citation = (r: Reference, lang: "id" | "en") =>
  (lang === "id" ? `(QS ${nameOf(r)})` : `(Qur’an ${r.surah}:${verses(r)})`).replace(/ /g, "\u00A0");
