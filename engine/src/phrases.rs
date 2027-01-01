//! Which word pieces of Arabic usually follow one another (public/arabic/phrases.bin, scripts/build-phrases.mjs).
//!
//! Some words sound so alike that only the words around them tell which one was said: سارعوا and سارقوا, عرضها and أرضها.
//! So the sound is heard once and read twice: plainly, as the recognizer alone would write it, and with this model having
//! a say. Where the two readings have different words that sound alike, those of the second one are taken. It corrects
//! words and nothing else: it can't add any or leave any out, which a model of the language does when it has the only say.
//!
//! It also tells how expected a word is after the words before it ([`W::lm`]). The app uses that to find out whether a word
//! of the Arabic recognizer is Arabic at all, or another language written in Arabic letters.

use alloc::sync::Arc;
use alloc::vec::Vec;

use crate::text::W;

/// One step of the probabilities in the file, in natural log units.
const STEP: f32 = 1.0 / 16.0;
/// The most pieces that can be looked back on.
const PAST: usize = 7;
/// How much the model counts in the second reading, where what was heard counts 1.
const WEIGHT: f32 = 0.3;
/// Given back for every piece, about what the model takes: otherwise the second reading would leave out words.
const EACH: f32 = 0.8;
/// A piece the model doesn't have, in natural log units.
const UNKNOWN: f32 = -12.0;
/// How much two groups of words have to sound alike for the one to be written instead of the other, from 0 to 1.
const ALIKE: f32 = 0.5;
/// Seconds by which the times of the same word can differ between the readings.
const APART: f64 = 0.6;

/// The runs of pieces of one length, in the order of the shorter runs they continue.
struct Level {
    /// What is left for the pieces that never followed a shorter run, and where those that did start.
    left: Vec<u8>,
    start: Vec<u32>,
    piece: Vec<u16>,
    p: Vec<u8>,
}

pub struct Phrases {
    /// The model's own number of a piece of the recognizer; 0: it doesn't have it.
    number: Vec<u16>,
    alone: Vec<f32>,
    levels: Vec<Level>,
}

/// The latest pieces of a text, by the model's own numbers.
#[derive(Clone, Copy, Default)]
pub struct Past {
    pieces: [u16; PAST],
    len: usize,
}

impl Past {
    fn all(&self) -> &[u16] {
        &self.pieces[..self.len]
    }
}

/// Reads the file piece by piece; None where it ends too early.
struct Reader<'a>(&'a [u8]);

impl Reader<'_> {
    fn bytes(&mut self, n: usize) -> Option<&[u8]> {
        let (head, rest) = self.0.split_at_checked(n)?;
        self.0 = rest;
        Some(head)
    }
    fn u16s(&mut self, n: usize) -> Option<Vec<u16>> {
        Some(self.bytes(n.checked_mul(2)?)?.chunks_exact(2).map(|c| u16::from_le_bytes([c[0], c[1]])).collect())
    }
    fn u32(&mut self) -> Option<u32> {
        self.bytes(4).map(|c| u32::from_le_bytes([c[0], c[1], c[2], c[3]]))
    }
}

impl Phrases {
    /// None if it isn't such a file, or a damaged one.
    pub fn from_bytes(file: &[u8]) -> Option<Phrases> {
        let mut r = Reader(file);
        if r.bytes(4)? != b"KTLM" {
            return None;
        }
        let head = r.u16s(4)?;
        let (version, longest, count) = (head[0], head[1] as usize, head[2] as usize);
        if version != 1 || !(2..=PAST + 1).contains(&longest) || count == 0 {
            return None;
        }
        let pieces = r.u16s(count)?;
        let mut number = vec![0; *pieces.iter().max()? as usize + 1];
        for (i, &p) in pieces.iter().enumerate() {
            number[p as usize] = i as u16 + 1;
        }
        let mut alone = vec![0.0];
        alone.extend(r.bytes(count)?.iter().map(|&q| -(q as f32) * STEP));
        let mut levels: Vec<Level> = Vec::new();
        for _ in 2..=longest {
            let (shorter, longer) = (r.u32()? as usize, r.u32()? as usize);
            if shorter != levels.last().map_or(count + 1, |l| l.piece.len()) {
                return None;
            }
            let left = r.bytes(shorter)?.to_vec();
            let mut start = Vec::with_capacity(shorter + 1);
            let mut at = 0u32;
            start.push(0);
            for n in r.u16s(shorter)? {
                at += n as u32;
                start.push(at);
            }
            let piece = r.u16s(longer)?;
            if at as usize != longer || piece.iter().any(|&w| w as usize > count) {
                return None;
            }
            levels.push(Level { left, start, piece, p: r.bytes(longer)?.to_vec() });
        }
        Some(Phrases { number, alone, levels })
    }

    fn number(&self, id: u32) -> u16 {
        self.number.get(id as usize).copied().unwrap_or(0)
    }

    /// The text goes on with this piece of the recognizer.
    pub(crate) fn then(&self, past: Past, id: u32) -> Past {
        let n = self.number(id);
        if n == 0 {
            return Past::default();
        }
        let mut next = past;
        let most = self.levels.len();
        if next.len == most {
            next.pieces.copy_within(1..most, 0);
            next.len -= 1;
        }
        next.pieces[next.len] = n;
        next.len += 1;
        next
    }

    /// The place of a run of pieces among those of its length.
    fn find(&self, run: &[u16]) -> Option<usize> {
        let mut at = *run.first()? as usize;
        for (l, w) in self.levels.iter().zip(&run[1..]) {
            let (from, to) = (l.start[at] as usize, l.start[at + 1] as usize);
            at = from + l.piece[from..to].binary_search(w).ok()?;
        }
        Some(at)
    }

    /// The log-probability of every piece that can come next, by the model's own numbers.
    fn next(&self, past: &Past) -> Vec<f32> {
        let past = past.all();
        let mut out = self.alone.clone();
        for n in 1..=past.len() {
            let Some(at) = self.find(&past[past.len() - n..]) else { break };
            let l = &self.levels[n - 1];
            let left = -(l.left[at] as f32) * STEP;
            out.iter_mut().for_each(|v| *v += left);
            for i in l.start[at] as usize..l.start[at + 1] as usize {
                out[l.piece[i] as usize] = -(l.p[i] as f32) * STEP;
            }
        }
        out
    }

    /// What the second reading adds to the log-probability of each of these outputs of the recognizer.
    pub(crate) fn say(&self, past: &Past, ids: &[u32]) -> Arc<Vec<f32>> {
        let next = self.next(past);
        Arc::new(
            ids.iter()
                .map(|&id| match self.number(id) {
                    0 => 0.0,
                    n => WEIGHT * next[n as usize] + EACH,
                })
                .collect(),
        )
    }

    /// Tells every word how expected it is after those before it.
    pub(crate) fn expect(&self, words: &mut [W], past: &mut Past) {
        for w in words {
            let mut sum = 0.0;
            for &id in &w.ids {
                let n = self.number(id);
                sum += if n == 0 { UNKNOWN } else { self.next(past)[n as usize] };
                *past = self.then(*past, id);
            }
            w.lm = Some(sum);
        }
    }
}

/// The letters of a word, without vowel signs and punctuation.
fn letters(word: &str) -> impl Iterator<Item = char> {
    word.chars().filter(|c| ('\u{0621}'..='\u{064a}').contains(c) && *c != '\u{0640}')
}

/// Letters that are easily taken for one another are the same here.
fn sound(words: &[W]) -> Vec<char> {
    words
        .iter()
        .flat_map(|w| letters(&w.w))
        .filter_map(|c| match c {
            'ء' => None,
            'أ' | 'إ' | 'آ' | 'ى' | 'ع' => Some('ا'),
            'ة' | 'ح' => Some('ه'),
            'ئ' => Some('ي'),
            'ؤ' => Some('و'),
            'خ' | 'ق' | 'غ' => Some('ك'),
            'ص' | 'ث' | 'ش' => Some('س'),
            'ذ' | 'ظ' | 'ج' => Some('ز'),
            'ط' => Some('ت'),
            'ض' => Some('د'),
            c => Some(c),
        })
        .collect()
}

/// How much two groups of words sound alike, from 0 to 1.
fn alike(a: &[W], b: &[W]) -> f32 {
    let (a, b) = (sound(a), sound(b));
    let mut row: Vec<usize> = (0..=b.len()).collect();
    for (i, x) in a.iter().enumerate() {
        let mut corner = row[0];
        row[0] = i + 1;
        for (j, y) in b.iter().enumerate() {
            let change = corner + (x != y) as usize;
            corner = row[j + 1];
            row[j + 1] = change.min(corner + 1).min(row[j] + 1);
        }
    }
    1.0 - row[b.len()] as f32 / a.len().max(b.len()).max(1) as f32
}

/// The punctuation after a word.
fn marks(word: &str) -> &str {
    &word[word.trim_end_matches(|c: char| !c.is_alphanumeric()).len()..]
}

/// The plain reading, with the words of the second one where it has others that sound alike.
pub(crate) fn corrected(plain: Vec<W>, second: &[W]) -> Vec<W> {
    let (n, m) = (plain.len(), second.len());
    let same = |i: usize, j: usize| (plain[i].t - second[j].t).abs() < APART && letters(&plain[i].w).eq(letters(&second[j].w));
    // how many words the readings share from here on
    let mut shared = vec![0u16; (n + 1) * (m + 1)];
    let at = |i: usize, j: usize| i * (m + 1) + j;
    for i in (0..n).rev() {
        for j in (0..m).rev() {
            shared[at(i, j)] = if same(i, j) { shared[at(i + 1, j + 1)] + 1 } else { shared[at(i + 1, j)].max(shared[at(i, j + 1)]) };
        }
    }
    let mut out = Vec::with_capacity(n);
    let (mut i, mut j) = (0, 0);
    while i < n {
        let (from, other) = (i, j);
        while i < n && j < m && !same(i, j) {
            if shared[at(i + 1, j)] >= shared[at(i, j + 1)] { i += 1 } else { j += 1 }
        }
        if i == n || j == m {
            (i, j) = (n, m);
        }
        replace(&plain[from..i], &second[other..j], &mut out);
        if i < n {
            out.push(plain[i].clone());
            (i, j) = (i + 1, j + 1);
        }
    }
    out
}

/// Words between two that the readings share: those of the second one, if they sound like those of the first.
fn replace(plain: &[W], second: &[W], out: &mut Vec<W>) {
    let (Some(first), Some(last)) = (second.first(), second.last()) else {
        return out.extend_from_slice(plain);
    };
    // what lies beside the other words in time stays as it is
    let from = plain.iter().position(|w| w.tw > first.t - APART / 2.0).unwrap_or(plain.len());
    let to = plain.iter().rposition(|w| w.t < last.tw + APART / 2.0).map_or(from, |i| (i + 1).max(from));
    out.extend_from_slice(&plain[..from]);
    let old = &plain[from..to];
    if !old.is_empty() && alike(old, second) >= ALIKE {
        // how sure the plain reading was says more about whether this is Arabic at all
        let (ls, ln) = old.iter().fold((0.0, 0), |(ls, ln), w| (ls + w.ls, ln + w.ln));
        out.extend(second.iter().map(|w| W { ls, ln, ..w.clone() }));
        // the sentence goes on, or ends, as it did
        if let (Some(new), Some(old)) = (out.last_mut(), old.last()) {
            new.w.truncate(new.w.len() - marks(&new.w).len());
            new.w.push_str(marks(&old.w));
            new.tw = new.tw.max(old.tw);
        }
    } else {
        out.extend_from_slice(old);
    }
    out.extend_from_slice(&plain[to..]);
}

#[cfg(test)]
mod tests {
    use super::*;
    use alloc::string::String;

    fn words(text: &str) -> Vec<W> {
        text.split(' ').enumerate().map(|(i, w)| W { w: String::from(w), t: i as f64, tw: i as f64 + 0.4, ..W::default() }).collect()
    }
    fn text(words: &[W]) -> String {
        words.iter().map(|w| w.w.as_str()).collect::<Vec<_>>().join(" ")
    }

    #[test]
    fn takes_words_that_sound_alike() {
        let plain = words("وسارقوا إلى مغفرة من ربكم وجنة أرضها السماوات والأرض.");
        let second = words("وسارعوا إلى مغفرة من ربكم وجنة عرضها السماوات والأرض");
        assert_eq!(text(&corrected(plain, &second)), "وسارعوا إلى مغفرة من ربكم وجنة عرضها السماوات والأرض.");
    }

    #[test]
    fn keeps_what_sounds_different_and_what_only_one_has() {
        let plain = words("قال رسول الله من صام رمضان");
        let mut second = words("قال رسول الله من كتاب رمضان كله");
        assert_eq!(text(&corrected(plain.clone(), &second)), "قال رسول الله من صام رمضان");
        second.truncate(3);
        assert_eq!(text(&corrected(plain.clone(), &second)), text(&plain));
        assert_eq!(text(&corrected(plain.clone(), &[])), text(&plain));
        assert!(corrected(Vec::new(), &second).is_empty());
    }

    #[test]
    fn keeps_the_punctuation_of_the_plain_reading() {
        assert_eq!(text(&corrected(words("إن الله غفور رحيب."), &words("إن الله غفور رحيم،"))), "إن الله غفور رحيم.");
    }

    #[test]
    fn rates_the_corrected_word_with_the_plain_readings_certainty() {
        let mut plain = words("سارقوا");
        plain[0].ls = -0.6;
        plain[0].ln = 2;
        plain[0].ids = vec![7];
        let mut second = words("سارعوا");
        second[0].ls = -0.1;
        second[0].ln = 1;
        second[0].ids = vec![3, 5];
        let mut out = corrected(plain, &second);
        model().expect(&mut out, &mut Past::default());
        assert_eq!((out[0].w.as_str(), out[0].ls, out[0].ln, out[0].lm), ("سارعوا", -0.6, 2, Some(-2.5)));
    }

    /// Three pieces: 5 mostly comes after 3, and 9 after 3 and 5.
    fn model() -> Phrases {
        let mut f = b"KTLM".to_vec();
        for v in [1u16, 3, 3, 0, 3, 5, 9] {
            f.extend(v.to_le_bytes());
        }
        f.extend([32, 32, 32]); // each alone: -2
        let level = |f: &mut Vec<u8>, left: &[u8], counts: &[u16], pieces: &[u16], p: &[u8]| {
            f.extend((left.len() as u32).to_le_bytes());
            f.extend((pieces.len() as u32).to_le_bytes());
            f.extend(left);
            f.extend(counts.iter().chain(pieces).flat_map(|v| v.to_le_bytes()));
            f.extend(p);
        };
        level(&mut f, &[0, 16, 0, 0], &[0, 1, 0, 0], &[2], &[8]); // after 3: 5 at -0.5, the others 1 less
        level(&mut f, &[0], &[1], &[3], &[4]); // after 3 and 5: 9 at -0.25
        Phrases::from_bytes(&f).unwrap()
    }

    #[test]
    fn knows_what_follows() {
        let m = model();
        let word = |ids: &[u32]| W { ids: ids.to_vec(), ..W::default() };
        let mut past = Past::default();
        let mut w = [word(&[3, 5]), word(&[9]), word(&[3]), word(&[9]), word(&[7])];
        m.expect(&mut w, &mut past);
        let lm: Vec<f32> = w.iter().map(|w| w.lm.unwrap()).collect();
        assert_eq!(lm, [-2.5, -0.25, -2.0, -3.0, UNKNOWN]);
        assert_eq!(past.len, 0);
        assert_eq!(*m.say(&m.then(past, 3), &[0, 5, 9]), [0.0, WEIGHT * -0.5 + EACH, WEIGHT * -3.0 + EACH]);
    }

    #[test]
    fn punctuation_says_nothing_about_a_word() {
        let pieces = ["▁حر", "ام", "،"].map(String::from);
        let heard: Vec<_> = (0..3).map(|id| crate::model::Token { id, frame: id, logp: 0.0 }).collect();
        let words = crate::text::words(&pieces, &heard, 0.0);
        assert_eq!((words[0].w.as_str(), &words[0].ids[..]), ("حرام،", &[0, 1][..]));
    }

    #[test]
    fn refuses_damaged_files() {
        assert!(Phrases::from_bytes(b"").is_none());
        assert!(Phrases::from_bytes(b"KTLM\x01\x00\x05\x00\xff\xff\x00\x00 and no more").is_none());
    }
}
