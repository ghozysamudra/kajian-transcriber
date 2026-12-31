import { Button, Select, Slider, Tabs } from "@cloudflare/kumo";
import { GaugeIcon } from "@phosphor-icons/react";
import { useDeferredValue, useMemo } from "react";
import { type CueOptions, cueStats, FAST, readingSpeed } from "../pipeline/cues.ts";
import { EDITIONS } from "../quran/meaning.ts";
import { commentaryOf, useCueOptions, useSubtitles, useWords } from "../state/cues.ts";
import { currentTime, seek } from "../state/playback.ts";
import { resetBreaks, setCueOptions, useSession } from "../state/session.ts";
import { useT } from "./i18n.ts";
import { Row, Section, Toggle } from "./parts.tsx";

const seconds = { style: "unit", unit: "second", unitDisplay: "narrow", minimumFractionDigits: 1 } as const;

/** How much text a subtitle holds, and where the next one starts. */
export function LinesPanel() {
  const options = useCueOptions();
  const words = useWords();
  const verses = useMemo(() => words.some((w) => w.quran), [words]);
  const recited = useSession((s) => s.project?.murottal !== undefined);
  const m = useT();
  return (
    <>
      {recited && <AyahSection options={options} />}
      {!(recited && options.ayahs) && <WordSections options={options} verses={verses} />}
      {verses && !recited && <AyahSection options={options} />}
      <Section title={m.timeOnScreen}>
        <Slider label={m.atLeast} min={0.3} max={3} step={0.1} value={options.minDuration} format={seconds} locale={m.langTag} getAriaLabel={() => m.atLeastAria} onValueChange={(minDuration) => setCueOptions({ minDuration })} />
      </Section>
      <Result />
    </>
  );
}

/** What subtitles of ordinary words hold, which a recitation with a subtitle for every verse has next to none of. */
function WordSections({ options, verses }: { options: CueOptions; verses: boolean }) {
  const byWords = options.limit === "words";
  const m = useT();
  return (
    <>
      <Section title={m.shownAtATime}>
        <Tabs
          aria-label={m.subtitleLimitLabel}
          tabs={[
            { value: "words", label: m.wordsTab },
            { value: "characters", label: m.charactersTab },
          ]}
          value={options.limit}
          onValueChange={(limit) => setCueOptions({ limit: limit as "words" | "characters" })}
        />
        {byWords ? (
          <Slider key="words" label={m.atMost} min={1} max={16} step={1} value={options.maxWords} format={{ maximumFractionDigits: 0 }} getAriaLabel={() => m.atMostWordsAria} onValueChange={(maxWords) => setCueOptions({ maxWords })} />
        ) : (
          <Slider key="characters" label={m.atMost} min={10} max={100} step={1} value={options.maxCharacters} getAriaLabel={() => m.atMostCharsAria} onValueChange={(maxCharacters) => setCueOptions({ maxCharacters })} />
        )}
        <Row label={m.longSubtitles}>
          <Tabs
            size="sm"
            aria-label={m.linesAria}
            tabs={[
              { value: "1", label: m.oneLine },
              { value: "2", label: m.twoLines },
            ]}
            value={String(options.lines)}
            onValueChange={(lines) => setCueOptions({ lines: lines === "2" ? 2 : 1 })}
          />
        </Row>
      </Section>
      <Section title={m.newSubtitle}>
        <Toggle label={m.afterEverySentence} checked={options.sentences} onChange={(sentences) => setCueOptions({ sentences })} />
        <Toggle label={m.forArabicPhrases} checked={options.arabic} onChange={(arabic) => setCueOptions({ arabic })} />
        <Slider label={m.afterPauseOf} min={0.2} max={3} step={0.1} value={options.pause} format={seconds} locale={m.langTag} getAriaLabel={() => m.afterPauseAria} onValueChange={(pause) => setCueOptions({ pause })} />
        {verses && !options.ayahs && <p className="text-sm text-pretty text-kumo-subtle">{m.pauseInVerse}</p>}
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
    <Section title={m.ayahSection}>
      <Toggle label={m.onePerAyah} checked={options.ayahs} onChange={(ayahs) => setCueOptions({ ayahs })} />
      {options.ayahs && (
        <>
          <p className="text-sm text-pretty text-kumo-subtle">{recited ? m.longAyahs : m.ayahLimits}</p>
          <Toggle label={m.ayahNumbers} checked={options.numbers} onChange={(numbers) => setCueOptions({ numbers })} />
          <Toggle label={m.ayahReferences} checked={options.references} onChange={(references) => setCueOptions({ references })} />
          <Row label={m.ayahMeaning}>
            <Select
              aria-label={m.ayahMeaning}
              size="sm"
              className="w-40"
              items={m.ayahMeanings}
              value={meaning}
              onValueChange={(value) => value && setCueOptions({ meaning: value as CueOptions["meaning"] })}
            />
          </Row>
          {meaning !== "none" && <p className="text-sm text-pretty text-kumo-subtle">{m.meaningSource(EDITIONS[meaning].name, EDITIONS[meaning].version)}</p>}
        </>
      )}
    </Section>
  );
}

function Result() {
  const { words, cues } = useDeferredValue(useSubtitles());
  const stats = useMemo(() => cueStats(words, cues), [words, cues]);
  const byHand = useMemo(() => words.some((w) => w.cue), [words]);
  const m = useT();
  if (!stats.count) return null;
  const nextFast = () => {
    const fast = cues.filter((c) => readingSpeed(words, c) > FAST);
    const next = fast.find((c) => c.start > currentTime() + 0.01) ?? fast[0];
    if (next) seek(next.start);
  };
  const facts = [
    [m.statSubtitles, stats.count.toLocaleString(m.langTag)],
    [m.statWordsEach, stats.words.toFixed(1)],
    [m.statCharsPerSec, stats.speed.toFixed(0)],
  ];
  return (
    <Section title={m.resultSection}>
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
            <GaugeIcon aria-hidden />
            {m.hardToRead(stats.fast.toLocaleString(m.langTag))}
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
    </Section>
  );
}
