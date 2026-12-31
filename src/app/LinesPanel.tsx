import { Button, Slider, Tabs } from "@cloudflare/kumo";
import { GaugeIcon } from "@phosphor-icons/react";
import { useDeferredValue, useMemo } from "react";
import { cueStats, FAST, readingSpeed } from "../pipeline/cues.ts";
import { useCueOptions, useSubtitles } from "../state/cues.ts";
import { currentTime, seek } from "../state/playback.ts";
import { resetBreaks, setCueOptions } from "../state/session.ts";
import { Row, Section, Toggle } from "./parts.tsx";

const seconds = { style: "unit", unit: "second", unitDisplay: "narrow", minimumFractionDigits: 1 } as const;

/** How much text a subtitle holds, and where the next one starts. */
export function LinesPanel() {
  const options = useCueOptions();
  const byWords = options.limit === "words";
  return (
    <>
      <Section title="Shown at a time">
        <Tabs
          aria-label="What limits a subtitle"
          tabs={[
            { value: "words", label: "Words" },
            { value: "characters", label: "Characters" },
          ]}
          value={options.limit}
          onValueChange={(limit) => setCueOptions({ limit: limit as "words" | "characters" })}
        />
        {byWords ? (
          <Slider key="words" label="At most" min={1} max={16} step={1} value={options.maxWords} format={{ maximumFractionDigits: 0 }} getAriaLabel={() => "At most this many words at a time"} onValueChange={(maxWords) => setCueOptions({ maxWords })} />
        ) : (
          <Slider key="characters" label="At most" min={10} max={100} step={1} value={options.maxCharacters} getAriaLabel={() => "At most this many characters at a time"} onValueChange={(maxCharacters) => setCueOptions({ maxCharacters })} />
        )}
        <Row label="Long subtitles">
          <Tabs
            size="sm"
            aria-label="Lines of long subtitles"
            tabs={[
              { value: "1", label: "One line" },
              { value: "2", label: "Two lines" },
            ]}
            value={String(options.lines)}
            onValueChange={(lines) => setCueOptions({ lines: lines === "2" ? 2 : 1 })}
          />
        </Row>
      </Section>
      <Section title="New subtitle">
        <Toggle label="After every sentence" checked={options.sentences} onChange={(sentences) => setCueOptions({ sentences })} />
        <Toggle label="For Arabic phrases" checked={options.arabic} onChange={(arabic) => setCueOptions({ arabic })} />
        <Slider label="After a pause of" min={0.2} max={3} step={0.1} value={options.pause} format={seconds} getAriaLabel={() => "After a pause of this many seconds"} onValueChange={(pause) => setCueOptions({ pause })} />
      </Section>
      <Section title="Time on screen">
        <Slider label="At least" min={0.3} max={3} step={0.1} value={options.minDuration} format={seconds} getAriaLabel={() => "At least this many seconds on screen"} onValueChange={(minDuration) => setCueOptions({ minDuration })} />
      </Section>
      <Result />
    </>
  );
}

function Result() {
  const { words, cues } = useDeferredValue(useSubtitles());
  const stats = useMemo(() => cueStats(words, cues), [words, cues]);
  const byHand = useMemo(() => words.some((w) => w.cue), [words]);
  if (!stats.count) return null;
  const nextFast = () => {
    const fast = cues.filter((c) => readingSpeed(words, c) > FAST);
    const next = fast.find((c) => c.start > currentTime() + 0.01) ?? fast[0];
    if (next) seek(next.start);
  };
  const facts = [
    ["Subtitles", stats.count.toLocaleString("en")],
    ["Words in each", stats.words.toFixed(1)],
    ["Characters a second", stats.speed.toFixed(0)],
  ];
  return (
    <Section title="Result">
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
            {stats.fast.toLocaleString("en")} hard to read in time
          </span>
          <Button size="sm" onClick={nextFast}>
            Show next
          </Button>
        </div>
      )}
      {byHand && (
        <Button size="sm" className="self-start" onClick={resetBreaks}>
          Undo breaks set by hand
        </Button>
      )}
    </Section>
  );
}
