import { Button, Select } from "@cloudflare/kumo";
import { useDeferredValue, useMemo } from "react";
import { type CueOptions, cueStats, FAST, readingSpeed, withoutReturns } from "../pipeline/cues.ts";
import { LANGS } from "../pipeline/types.ts";
import { EDITIONS } from "../quran/meaning.ts";
import type { QuranText } from "../quran/writing.ts";
import { commentaryOf, useActiveTrack, useCueOptions, useSecondTrack, useSubtitles, useWords } from "../state/cues.ts";
import type { TrackId } from "../state/library.ts";
import { currentTime, seek } from "../state/playback.ts";
import { resetBreaks, setCueOptions, setSecondTrack, useSession } from "../state/session.ts";
import { useT } from "./i18n.ts";
import { BookIcon, ChartIcon, GaugeIcon, RowsIcon, SubtitlesIcon, TimerIcon, TranslateIcon } from "./icons.tsx";
import { NumberField } from "./NumberField.tsx";
import { FOR_FINGERS, Row, Segments, Toggle } from "./parts.tsx";
import { Section, Setting } from "./settings.tsx";
import { trackName } from "./tracks.ts";

const SECONDS = { style: "unit", unit: "second", unitDisplay: "narrow", minimumFractionDigits: 1 } as const;

/** How much text a subtitle holds, and where the next one starts. */
export function LinesPanel() {
  const options = useCueOptions();
  const words = useWords();
  const verses = useMemo(() => words.some((w) => w.quran), [words]);
  const recited = useSession((s) => s.project?.murottal !== undefined);
  const m = useT();
  return (
    <>
      <LanguagesSection verses={verses} />
      {recited && <AyahSection options={options} />}
      {!(recited && options.ayahs) && <WordSections options={options} verses={verses} />}
      {verses && !recited && <AyahSection options={options} />}
      <Section id="time" icon={TimerIcon} title={m.timeOnScreen} summary={options.minDuration.toLocaleString(m.langTag, SECONDS)}>
        <NumberField id="minDuration" label={m.atLeast} fullLabel={m.atLeastAria} min={0.3} max={3} step={0.1} value={options.minDuration} format={SECONDS} onChange={(minDuration) => setCueOptions({ minDuration })} />
      </Section>
      <Result />
    </>
  );
}

/** Which text stands below the other, once there is a translation. */
function LanguagesSection({ verses }: { verses: boolean }) {
  const translations = useSession((s) => s.project?.translations);
  const [active, second] = [useActiveTrack(), useSecondTrack()];
  const m = useT();
  const others = (["original", ...LANGS] as const).filter((track) => track !== active && (track === "original" || translations?.[track]));
  if (!translations) return null;
  return (
    <Section id="languages" icon={TranslateIcon} title={m.languagesSection} summary={[active, ...(second ? [second] : [])].map((track) => trackName(track, m)).join(" + ")}>
      <Setting id="bilingual" label={m.secondText}>
        <Row label={m.secondText}>
          <Select
            aria-label={m.secondText}
            size="sm"
            className={`w-40 ${FOR_FINGERS}`}
            items={{ none: m.none, ...Object.fromEntries(others.map((track) => [track, trackName(track, m)])) }}
            value={second ?? "none"}
            onValueChange={(value) => value && setSecondTrack(value === "none" ? null : (value as TrackId))}
          />
        </Row>
        {second && (
          <p className="text-sm text-pretty text-kumo-subtle">
            {m.secondTextHint(trackName(active, m), trackName(second, m))} {verses && m.secondTextVerses}
          </p>
        )}
      </Setting>
    </Section>
  );
}

/** What subtitles of ordinary words hold, which a recitation with a subtitle for every verse has next to none of. */
function WordSections({ options, verses }: { options: CueOptions; verses: boolean }) {
  const byWords = options.limit === "words";
  const m = useT();
  return (
    <>
      <Section id="amount" icon={SubtitlesIcon} title={m.shownAtATime} summary={byWords ? m.savedWords(String(options.maxWords)) : m.characters(options.maxCharacters)}>
        <Setting id="amount" label={m.subtitleLimitLabel} also={`${m.wordsTab} ${m.charactersTab}`}>
          <Segments
            isAlone
            label={m.subtitleLimitLabel}
            options={[
              ["words", m.wordsTab],
              ["characters", m.charactersTab],
            ]}
            value={options.limit}
            onChange={(limit) => setCueOptions({ limit })}
          />
          {byWords ? (
            <NumberField key="words" label={m.atMost} fullLabel={m.atMostWordsAria} min={1} max={16} step={1} value={options.maxWords} onChange={(maxWords) => setCueOptions({ maxWords })} />
          ) : (
            <NumberField key="characters" label={m.atMost} fullLabel={m.atMostCharsAria} min={10} max={100} step={1} value={options.maxCharacters} onChange={(maxCharacters) => setCueOptions({ maxCharacters })} />
          )}
        </Setting>
        <Row id="lines" label={m.longSubtitles} also={`${m.oneLine} ${m.twoLines}`}>
          <Segments
            label={m.linesAria}
            options={[
              ["1", m.oneLine],
              ["2", m.twoLines],
            ]}
            value={`${options.lines}`}
            onChange={(lines) => setCueOptions({ lines: lines === "2" ? 2 : 1 })}
          />
        </Row>
      </Section>
      <Section id="breaks" icon={RowsIcon} title={m.newSubtitle}>
        <Toggle id="sentences" label={m.afterEverySentence} checked={options.sentences} onChange={(sentences) => setCueOptions({ sentences })} />
        <Toggle id="arabicPhrases" label={m.forArabicPhrases} checked={options.arabic} onChange={(arabic) => setCueOptions({ arabic })} />
        <Setting id="pause" label={m.afterPauseOf}>
          <NumberField label={m.afterPauseOf} fullLabel={m.afterPauseAria} min={0.2} max={3} step={0.1} value={options.pause} format={SECONDS} onChange={(pause) => setCueOptions({ pause })} />
          {verses && !options.ayahs && <p className="text-sm text-pretty text-kumo-subtle">{m.pauseInVerse}</p>}
        </Setting>
      </Section>
    </>
  );
}

/** What subtitles of verses hold. */
function AyahSection({ options }: { options: CueOptions }) {
  const lang = useSession((s) => (s.project ? commentaryOf(s.project).lang : "id"));
  const recited = useSession((s) => s.project?.murottal !== undefined);
  const meaning = options.meaning === "none" ? "none" : lang;
  const m = useT();
  return (
    <Section id="ayahs" icon={BookIcon} title={m.ayahSection}>
      <Setting id="ayahs" label={m.onePerAyah}>
        <Toggle label={m.onePerAyah} checked={options.ayahs} onChange={(ayahs) => setCueOptions({ ayahs })} />
        <p className="text-sm text-pretty text-kumo-subtle">{!options.ayahs ? m.dividedAyahs : recited ? m.longAyahs : m.ayahLimits}</p>
      </Setting>
      <Setting id="quranText" label={m.quranTextLabel} also={Object.values(m.quranTexts).join(" ")}>
        <Row label={m.quranTextLabel}>
          <Select
            aria-label={m.quranTextLabel}
            size="sm"
            className={`w-40 ${FOR_FINGERS}`}
            items={m.quranTexts}
            value={options.quranText}
            onValueChange={(value) => value && setCueOptions({ quranText: value as QuranText })}
          />
        </Row>
        <p className="text-sm text-pretty text-kumo-subtle">
          {m.quranTextHints[options.quranText]} {options.quranText !== "simple" && m.quranTextKept}
        </p>
      </Setting>
      <Toggle id="pauseMarks" label={m.pauseMarks} checked={options.pauseMarks} onChange={(pauseMarks) => setCueOptions({ pauseMarks })} />
      <Toggle id="numbers" label={m.ayahNumbers} checked={options.numbers} onChange={(numbers) => setCueOptions({ numbers })} />
      <Toggle id="references" label={m.ayahReferences} checked={options.references} onChange={(references) => setCueOptions({ references })} />
      <Setting id="meaning" label={m.ayahMeaning}>
        <Row label={m.ayahMeaning}>
          <Select
            aria-label={m.ayahMeaning}
            size="sm"
            className={`w-40 ${FOR_FINGERS}`}
            items={m.ayahMeanings}
            value={meaning}
            onValueChange={(value) => value && setCueOptions({ meaning: value as CueOptions["meaning"] })}
          />
        </Row>
        {meaning !== "none" && <p className="text-sm text-pretty text-kumo-subtle">{m.meaningSource(EDITIONS[meaning].name, EDITIONS[meaning].version)}</p>}
      </Setting>
    </Section>
  );
}

function Result() {
  const { words, cues } = useDeferredValue(useSubtitles());
  const stats = useMemo(() => cueStats(words, cues), [words, cues]);
  const kept = useWords();
  const byHand = useMemo(() => kept.some((w) => w.cue), [kept]);
  const m = useT();
  if (!stats.count) return null;
  const nextFast = () => {
    const fast = withoutReturns(cues).filter((c) => readingSpeed(words, c) > FAST);
    const next = fast.find((c) => c.start > currentTime() + 0.01) ?? fast[0];
    if (next) seek(next.start);
  };
  const number = (value: number, digits = 0) => value.toLocaleString(m.langTag, { minimumFractionDigits: digits, maximumFractionDigits: digits });
  const facts = [
    [m.statSubtitles, number(stats.count)],
    [m.statWordsEach, number(stats.words, 1)],
    [m.statCharsPerSec, number(stats.speed)],
  ];
  return (
    <Section id="result" icon={ChartIcon} title={m.resultSection} summary={`${m.statSubtitles}: ${number(stats.count)}`}>
      <Setting id="result" label={m.resultSection} also={`${m.statWordsEach} ${m.statCharsPerSec} ${m.undoManualBreaks}`}>
        <dl className="flex flex-col gap-1.5">
          {facts.map(([name, value]) => (
            <div key={name} className="flex justify-between">
              <dt className="text-kumo-subtle">{name}</dt>
              <dd className="tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
        {stats.fast > 0 && (
          <div className="flex items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 text-kumo-warning">
              <GaugeIcon />
              {m.hardToRead(number(stats.fast))}
            </span>
            <Button size="sm" onClick={nextFast}>
              {m.showNext}
            </Button>
          </div>
        )}
        {byHand && (
          <Button size="sm" className="self-start" onClick={resetBreaks}>
            {m.undoManualBreaks}
          </Button>
        )}
      </Setting>
    </Section>
  );
}
