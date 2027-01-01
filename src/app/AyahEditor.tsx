import { Button, Input, Select } from "@cloudflare/kumo";
import { CrosshairSimpleIcon, MinusIcon, PlayIcon, PlusIcon, TrashIcon } from "@phosphor-icons/react";
import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import { parseClock } from "../export/draw.ts";
import { exact } from "../export/plain.ts";
import { limitsOf, retimed, type Row, versed, withTimes } from "../quran/rows.ts";
import { SURAH_LENGTHS } from "../quran/surahs.ts";
import { lengthOf } from "../state/cut.ts";
import { textsOf } from "../state/murottal.ts";
import { currentTime, seek } from "../state/playback.ts";
import { replaceOriginal, session, useSession } from "../state/session.ts";
import { useT } from "./i18n.ts";
import { IconButton, showError } from "./parts.tsx";
import { SurahPicker } from "./SurahPicker.tsx";
import { follow } from "./Words.tsx";

const STEP = 0.1;

interface Props {
  row: Row;
  name: string;
  onDone: () => void;
  onDelete: () => void;
}

/** Which verse it is, and when it is recited. Its text is that of the Qur'an, so there is nothing to type. */
export function AyahEditor({ row, name, onDone, onDelete }: Props) {
  const words = useSession((s) => s.project?.words ?? []);
  const duration = useSession((s) => (s.project ? lengthOf(s.project) : 0));
  const playable = useSession((s) => s.source !== null);
  const [first, last] = [words[row.from], words[row.to - 1]];
  const [was] = useState({ start: exact(first?.start ?? 0), end: exact(last?.end ?? 0) });
  const [surah, setSurah] = useState(row.surah ?? session.get().project?.murottal?.surah ?? 1);
  const [ayah, setAyah] = useState(row.ayah ?? 1);
  const [start, setStart] = useState(was.start);
  const [end, setEnd] = useState(was.end);
  const form = useRef<HTMLFormElement>(null);
  const problemId = useId();
  const m = useT();
  useEffect(() => form.current?.querySelector("input")?.focus(), []);
  if (!first || !last) return null;

  const { min, max } = limitsOf(words, row, duration);
  // Unless they are changed, the times stay as exact as they are.
  const from = start === was.start ? first.start : parseClock(start);
  const to = end === was.end ? last.end : parseClock(end);
  const problem = from === null || to === null ? m.timeUnreadable : from >= to ? m.timeOrder : from < min - STEP || to > max + STEP ? m.timeOutside(exact(min), exact(max)) : null;

  const save = async () => {
    if (problem || from === null || to === null) return;
    const [a, b] = [Math.max(min, from), Math.min(max, to)];
    const byHand = start !== was.start || end !== was.end;
    try {
      const own = words.slice(row.from, row.to);
      const isSame = surah === row.surah && ayah === row.ayah;
      if (isSame && !byHand) return onDone();
      const ref = `${surah}:${ayah}`;
      const texts = isSame ? [] : (await textsOf([ref]))[0];
      if (session.get().project?.words !== words) return onDone();
      const verse = isSame ? own : versed(texts, ref, a, b);
      const next = byHand ? withTimes(words, row, a, b, isSame ? own : retimed(verse, a, b)) : { from: row.from, to: row.to, next: verse };
      replaceOriginal(next.from, next.to, next.next);
      onDone();
    } catch (error) {
      showError(m.placeFailedTitle, error);
    }
  };

  return (
    <form
      ref={form}
      aria-label={m.editAyah(name)}
      className="mt-1 flex flex-col gap-3 rounded-lg bg-kumo-base p-3 ring ring-kumo-line"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape" && !e.defaultPrevented) onDone();
      }}
    >
      <div className="flex gap-2">
        <SurahPicker
          size="sm"
          className="flex-1"
          label={m.surahLabel}
          value={surah}
          onChange={(chosen = 1) => {
            setSurah(chosen);
            if (chosen !== surah) setAyah(1);
          }}
        />
        <Select
          aria-label={m.ayahLabel}
          size="sm"
          className="w-28"
          value={String(ayah)}
          items={Object.fromEntries([
            // The first surah starts with it, and the ninth without.
            ...(surah === 1 || surah === 9 ? [] : [[0, m.basmalah]]),
            ...Array.from({ length: SURAH_LENGTHS[surah - 1] }, (_, i) => [i + 1, m.ayahNumber(i + 1)]),
          ])}
          onValueChange={(value) => value && setAyah(Number(value))}
        />
      </div>
      <TimeField label={m.startLabel} value={start} onChange={setStart} problemId={problem ? problemId : undefined} />
      <TimeField label={m.endLabel} value={end} onChange={setEnd} problemId={problem ? problemId : undefined} />
      {problem && (
        <p id={problemId} className="text-xs text-pretty text-kumo-danger">
          {problem}
        </p>
      )}
      <div className="flex items-center gap-2">
        <IconButton
          size="sm"
          label={m.playFromHere}
          icon={PlayIcon}
          disabled={!playable || from === null}
          onClick={() => {
            follow();
            seek(from ?? first.start, true);
          }}
        />
        <IconButton size="sm" label={m.deleteAyah} icon={TrashIcon} onClick={onDelete} />
        <span className="flex-1" />
        <Button size="sm" onClick={onDone}>
          {m.cancel}
        </Button>
        <Button size="sm" variant="primary" type="submit" disabled={problem !== null}>
          {m.save}
        </Button>
      </div>
    </form>
  );
}

interface TimeFieldProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** A time that isn't written, but comes from one of the buttons. */
  onPick?: (time: number) => void;
  problemId?: string;
}

export function TimeField({ label, value, onChange, onPick = (time) => onChange(exact(time)), problemId }: TimeFieldProps) {
  const m = useT();
  const step = (by: number) => {
    const time = parseClock(value);
    if (time !== null) onPick(Math.max(0, time + by));
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
    e.preventDefault();
    step(e.key === "ArrowUp" ? STEP : -STEP);
  };
  return (
    <div className="flex items-center gap-1">
      <span className="flex-1 text-xs">{label}</span>
      <IconButton size="sm" label={m.earlier(label)} icon={MinusIcon} onClick={() => step(-STEP)} />
      <Input size="sm" aria-label={label} aria-invalid={problemId !== undefined} aria-describedby={problemId} className="w-20 text-center tabular-nums" value={value} onChange={(e) => onChange(e.target.value)} onKeyDown={onKeyDown} />
      <IconButton size="sm" label={m.later(label)} icon={PlusIcon} onClick={() => step(STEP)} />
      <IconButton size="sm" label={m.atPlayhead(label)} icon={CrosshairSimpleIcon} onClick={() => onPick(currentTime())} />
    </div>
  );
}
