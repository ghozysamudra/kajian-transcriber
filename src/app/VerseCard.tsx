import { Button, Select, Switch } from "@cloudflare/kumo";
import { type Ref, useEffect, useRef, useState } from "react";
import type { Verse } from "../quran/find.ts";
import { citationLang } from "../quran/quote.ts";
import { citation, nameOf } from "../quran/surahs.ts";
import { useOriginalWords } from "../state/cues.ts";
import { loadSettings, saveSettings } from "../state/library.ts";
import { seek } from "../state/playback.ts";
import { leaveAsHeard, placeVerse, useSession } from "../state/session.ts";
import { useLocale, useT } from "./i18n.ts";
import { BookIcon, CaretDownIcon, CaretUpIcon, CloseIcon, PlayIcon } from "./icons.tsx";
import { IconButton, toasts } from "./parts.tsx";
import { follow } from "./Words.tsx";

/** Says that quotations from the Qur'an were found. */
export function VerseStrip({ count, button, onReview }: { count: number; button: Ref<HTMLButtonElement>; onReview: () => void }) {
  const m = useT();
  return (
    <div className="appear flex shrink-0 items-center gap-2 border-y border-kumo-hairline bg-kumo-tint/60 px-4 py-1.5 [--from:-0.25rem]">
      <BookIcon size={16} className="shrink-0 text-kumo-subtle" aria-hidden />
      <span className="flex-1 text-xs">{m.versesFound(count)}</span>
      <Button ref={button} size="xs" onClick={onReview}>
        {m.reviewVerses}
      </Button>
    </div>
  );
}

interface Props {
  verses: Verse[];
  at: number;
  /** These are in words that were selected, not found by looking through the transcript. */
  picked: boolean;
  onStep: (by: 1 | -1) => void;
  onClose: () => void;
}

/** One quotation at a time: the verse as it is written, where it stands, and whether it takes the place of what was heard. */
export function VerseCard({ verses, at, picked, onStep, onClose }: Props) {
  const words = useOriginalWords();
  const playable = useSession((s) => s.source !== null);
  const locale = useLocale();
  const m = useT();
  const [cite, setCite] = useState(() => loadSettings().cite);
  /** The place that was chosen for a quotation, which is known by the time at which it starts. */
  const [chosen, setChosen] = useState<{ start: number; first: number } | null>(null);
  const card = useRef<HTMLElement>(null);
  useEffect(() => card.current?.focus(), []);

  const verse = verses[at];
  const { start } = words[verse.from];
  const { end } = words[verse.to - 1];
  const place = (chosen?.start === start && verse.places.find((p) => p.first === chosen.first)) || verse.places[0];
  /** In a list of verses, each has its reference already. */
  const recited = useSession((s) => s.project?.murottal !== undefined);
  const lang = cite && !recited ? citationLang(words, locale) : null;

  const decide = (decision: () => void) => {
    const last = verses.length === 1;
    decision();
    if (!last) return;
    onClose();
    if (!picked) toasts.add({ title: m.versesReviewed });
  };

  return (
    <section
      ref={card}
      tabIndex={-1}
      aria-label={m.verseRegion}
      className="appear flex shrink-0 flex-col gap-2 border-y border-kumo-hairline bg-kumo-tint/60 px-4 py-3 outline-none [--from:-0.25rem]"
      onKeyDown={(e) => {
        if (e.key === "Escape" && !e.defaultPrevented) onClose();
      }}
    >
      <div className="flex items-center gap-1">
        <BookIcon size={16} className="me-1 shrink-0 text-kumo-subtle" aria-hidden />
        {verse.places.length > 1 ? (
          <Select
            aria-label={m.versePlace}
            size="sm"
            className="min-w-0"
            value={String(place.first)}
            items={verse.places.map((p) => ({ value: String(p.first), label: nameOf(p) }))}
            onValueChange={(first) => first && setChosen({ start, first: Number(first) })}
          />
        ) : (
          <h3 className="min-w-0 truncate font-medium">{nameOf(place)}</h3>
        )}
        <span className="flex-1 px-1 text-end text-xs whitespace-nowrap tabular-nums text-kumo-subtle" role="status">
          <span className="sr-only">{nameOf(place)}, </span>
          {m.matchOf(at + 1, verses.length)}
        </span>
        {verses.length > 1 && (
          <>
            <IconButton size="sm" label={m.prevVerse} icon={CaretUpIcon} onClick={() => onStep(-1)} />
            <IconButton size="sm" label={m.nextVerse} icon={CaretDownIcon} onClick={() => onStep(1)} />
          </>
        )}
        <IconButton size="sm" label={m.closeVerses} icon={CloseIcon} onClick={onClose} />
      </div>
      {verse.places.length > 1 && <p className="text-xs text-pretty text-kumo-subtle">{m.versePlaces(verse.places.length)}</p>}
      <p dir="rtl" className="scroll-area max-h-28 text-lg leading-loose sm:max-h-40">
        <span lang="ar" className="arabic quran leading-[inherit]">
          {place.words.map((w) => w.text).join(" ")}
        </span>
        {lang && <span className="text-sm whitespace-nowrap text-kumo-subtle"> {citation(place, lang)}</span>}
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <IconButton
          size="sm"
          label={m.playVerse}
          icon={PlayIcon}
          disabled={!playable}
          onClick={() => {
            follow();
            seek(start, true);
          }}
        />
        <div className="flex-1">
          {!recited && (
            <Switch
              size="sm"
              label={m.citeVerse}
              checked={cite}
              onCheckedChange={(on) => {
                setCite(on);
                saveSettings({ cite: on });
              }}
            />
          )}
        </div>
        {!picked && (
          <Button size="sm" onClick={() => decide(() => leaveAsHeard(start, end))}>
            {m.ignoreVerse}
          </Button>
        )}
        <Button size="sm" variant="primary" onClick={() => decide(() => placeVerse(verse, place, lang))}>
          {m.replaceOne}
        </Button>
      </div>
    </section>
  );
}
