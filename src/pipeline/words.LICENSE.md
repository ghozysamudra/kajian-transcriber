`words.id.txt` and `words.en.txt` are derived from the Indonesian and English word frequency lists of
[wordfreq](https://github.com/rspeer/wordfreq) by Robyn Speer, whose data files are licensed under
[CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/). They were filtered and split with
`scripts/build-lexicon.mjs`, which also adds the everyday Indonesian roots in `scripts/indonesian-roots.txt`. The two
resulting lists are available under the same license.

wordfreq's lists draw on, among others, Wikipedia, ParaCrawl, the Leeds Internet Corpus, OPUS OpenSubtitles 2018
(<http://www.opensubtitles.org/>), Google Books Ngrams (<http://books.google.com/ngrams>) and the freely available SUBTLEX
word lists by Marc Brysbaert et al. (<http://crr.ugent.be/programs-data/subtitle-frequencies>).
