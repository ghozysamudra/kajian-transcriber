import { Button, cn } from "@cloudflare/kumo";
import { memo, type RefObject, useDeferredValue, useEffect, useMemo, useState } from "react";
import { clock } from "../export/plain.ts";
import { numberOf } from "../pipeline/ayahs.ts";
import { isReference } from "../pipeline/text.ts";
import type { Word } from "../pipeline/types.ts";
import { filledIn, type Row, rowsOf, summaryOf } from "../quran/rows.ts";
import { nameOf, type Reference } from "../quran/surahs.ts";
import { commentaryOf, useShownWords, useWords } from "../state/cues.ts";
import { facts } from "../state/facts.ts";
import { placeAgain, placement, textsOf } from "../state/murottal.ts";
import { currentTime, seek } from "../state/playback.ts";
import { editText, isLocked, replaceOriginal, session, useSession } from "../state/session.ts";
import { useStore } from "../state/store.ts";
import { AyahEditor } from "./AyahEditor.tsx";
import { Editor } from "./Editor.tsx";
import { t, useT } from "./i18n.ts";
import { BookIcon, BookmarkIcon, CheckIcon, EditIcon, PlayIcon, PlusIcon, WarningIcon } from "./icons.tsx";
import { IconButton, showError, toasts, undoable, undoButton } from "./parts.tsx";
import { SurahPicker } from "./SurahPicker.tsx";
import type { Editing } from "./Transcript.tsx";
import { directionOf, follow, type Found, foundIn, reveal, sameFound, sameWords, Words } from "./Words.tsx";

/** Says how it went once the verses of a recitation are in place. */
export function usePlacementToast() {
  useEffect(
    () =>
      placement.subscribe(() => {
        const { latest } = placement.get();
        if (!latest) return;
        const m = t();
        if ("error" in latest) return showError(m.placeFailedTitle, latest.error);
        const { passages, count, unsure } = summaryOf(rowsOf(latest.words));
        if (count === 0) return void toasts.add({ title: m.nonePlacedTitle, description: m.nonePlacedDesc });
        toasts.add({
          title: passages.join(", "),
          description: m.placedDesc(count, unsure),
          actions: [undoButton()],
        });
      }),
    [],
  );
}


/** Which surah is recited, what was found of it, and what somebody has to look at. */
export function RecitationStrip({ list }: { list: RefObject<HTMLElement | null> }) {
  const words = useWords();
  const surah = useSession((s) => s.project?.murottal?.surah);
  const hasHeard = useSession((s) => Boolean(s.project?.murottal?.heard.length));
  const locked = useSession((s) => isLocked(s.project));
  const [placing, setPlacing] = useState(false);
  const rows = useMemo(() => rowsOf(words), [words]);
  const { passages, count, unsure } = useMemo(() => summaryOf(rows), [rows]);
  const m = useT();

  const place = (chosen: number | undefined) => {
    setPlacing(true);
    placeAgain(chosen)
      .catch((error) => showError(m.placeFailedTitle, error))
      .finally(() => setPlacing(false));
  };
  const showNext = () => {
    const wanted = rows.filter((row) => row.unsure);
    const next = wanted.find((row) => words[row.from].start > currentTime() + 0.05) ?? wanted[0];
    if (!next) return;
    follow();
    seek(words[next.from].start);
    const element = list.current?.querySelector(`[data-row="${next.from}"]`);
    if (element && list.current) reveal(list.current, element);
  };

  return (
    <div className="flex shrink-0 flex-col gap-1.5 border-y border-kumo-hairline bg-kumo-tint/60 px-4 py-1.5">
      <div className="flex min-h-6.5 items-center gap-2">
        <BookIcon size={16} className="shrink-0 text-kumo-subtle" aria-hidden />
        <p className="min-w-0 flex-1 truncate text-xs" title={passages.join(", ")}>
          {count > 0 ? (
            <>
              <span className="font-medium">{passages.join(", ")}</span>
              <span className="text-kumo-subtle"> · {m.ayahCount(count)}</span>
            </>
          ) : (
            m.noAyahs
          )}
        </p>
        {count === 0 && hasHeard && !locked && (
          <Button size="sm" variant="primary" loading={placing} onClick={() => place(surah)}>
            {m.placeAyahs}
          </Button>
        )}
        <SurahPicker any size="sm" className="w-36 shrink-0" label={m.surahLabel} value={surah} disabled={locked || placing || !hasHeard} onChange={place} />
      </div>
      {locked ? (
        <p className="text-xs text-pretty text-kumo-subtle">{m.ayahsLive}</p>
      ) : (
        unsure > 0 && (
          <div className="flex items-center gap-2">
            <WarningIcon size={16} className="shrink-0 text-kumo-warning" aria-hidden />
            <span className="flex-1 text-xs">{m.unsureAyahs(unsure)}</span>
            <Button size="xs" onClick={showNext}>
              {m.showNext}
            </Button>
          </div>
        )
      )}
    </div>
  );
}

interface ListProps {
  found: Found | null;
  editing: Editing | null;
  onEdit: (editing: Editing | null) => void;
}

/** A recitation, verse by verse. */
export function AyahList({ found, editing, onEdit }: ListProps) {
  const words = useDeferredValue(useShownWords());
  const rows = useMemo(() => rowsOf(words), [words]);
  const locked = useSession((s) => isLocked(s.project));
  const meaningKey = useSession((s) => {
    if (!s.project) return null;
    const { lang, secondLang, translated } = commentaryOf(s.project);
    return translated ? (secondLang ? `${lang}+${secondLang}` : lang) : null;
  });
  const [mainLang, secondLang] = meaningKey ? (meaningKey.split("+") as ["id" | "en", ("id" | "en") | undefined]) : [undefined, undefined];
  const known = useStore(facts, (s) => s.ayahs);
  return rows.map((row) => {
    const meaningOf = row.surah !== undefined ? known.get(`${row.surah}:${row.ayah}`)?.meaning : undefined;
    return (
      <Item
        key={row.from}
        row={row}
        words={words.slice(row.from, row.to)}
        meaning={mainLang ? meaningOf?.[mainLang] : undefined}
        meaningLang={mainLang}
        secondMeaning={secondLang ? meaningOf?.[secondLang] : undefined}
        secondMeaningLang={secondLang}
        found={foundIn(found, row.from, row.to)}
        editing={editing && editing.from >= row.from && editing.from < row.to ? editing : null}
        onEdit={onEdit}
        locked={locked}
      />
    );
  });
}

interface ItemProps {
  row: Row;
  words: Word[];
  meaning?: string;
  meaningLang?: "id" | "en";
  secondMeaning?: string;
  secondMeaningLang?: "id" | "en";
  found?: Found;
  editing: Editing | null;
  onEdit: (editing: Editing | null) => void;
  /** It can't be edited yet. */
  locked: boolean;
}

/** Says that somebody has looked at these words, and that they are right. */
function approve(from: number, to: number) {
  const words = session.get().project?.words.slice(from, to) ?? [];
  replaceOriginal(from, to, words.map((w) => (w.conf < 0 ? { ...w, conf: 0 } : w)));
}

const sameMissing = (a?: Reference, b?: Reference) => a?.surah === b?.surah && a?.ayah === b?.ayah && a?.last === b?.last;

const Item = memo(
  function Item({ row, words, meaning, meaningLang, secondMeaning, secondMeaningLang, found, editing, onEdit, locked }: ItemProps) {
    const { from, to, surah, ayah, unsure, missing } = row;
    const playable = useSession((s) => s.source !== null);
    const m = useT();
    const isVerse = surah !== undefined && ayah !== undefined;
    const name = isVerse ? (ayah === 0 ? m.basmalahOf(nameOf({ surah, ayah: 1, last: 1 }).replace(/: 1$/, "")) : nameOf({ surah, ayah, last: ayah })) : m.notAnAyah;
    const last = words.findLastIndex((w) => !isReference(w));
    const go = (play: boolean) => {
      follow();
      seek(words[0].start, play);
    };
    return (
      <>
        {missing && <Missing row={row} missing={missing} locked={locked} />}
        <div
          data-row={from}
          className={cn("group row-lazy flex flex-col gap-1 border-b border-kumo-hairline px-4 py-2.5 has-data-on:bg-kumo-tint", !isVerse && "text-kumo-subtle")}
          style={{ "--row": "7rem" } as object}
        >
          <div className="flex h-6 items-center gap-2">
            <button
              type="button"
              className="-ms-1 cursor-pointer rounded px-1 text-xs tabular-nums text-kumo-subtle outline-kumo-focus hover:text-kumo-default focus-visible:outline-2"
              aria-label={m.goToTime(clock(words[0].start))}
              onClick={() => go(false)}
            >
              {clock(words[0].start)}
            </button>
            <h3 className={cn("min-w-0 flex-1 truncate text-xs", isVerse && "font-medium")}>{name}</h3>
            {!locked && !editing && (
              <div className="flex opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100 pointer-coarse:*:size-8">
                <IconButton size="xs" label={m.playFromHere} icon={PlayIcon} disabled={!playable} onClick={() => go(true)} />
                {!isVerse && <IconButton size="xs" label={m.makeAyah} icon={BookmarkIcon} onClick={() => onEdit({ from, verse: true })} />}
                <IconButton size="xs" label={isVerse ? m.editAyah(name) : m.edit} icon={EditIcon} onClick={() => onEdit({ from })} />
              </div>
            )}
          </div>
          {editing && !isVerse && !editing.verse ? (
            <Editor
              words={words}
              label={m.paragraphTextLabel}
              selected={editing.selected && [editing.selected[0] - from, editing.selected[1] - from]}
              onDone={(text) => {
                if (text !== null) editText(from, to, text);
                onEdit(null);
              }}
            />
          ) : (
            <p dir={directionOf(words)} className={cn("text-start text-base", isVerse ? "leading-[2.1]" : "leading-[1.85]")}>
              <Words words={words} from={from} found={found} numbers={ayah ? [{ word: from + last, text: numberOf(ayah) }] : undefined} />
            </p>
          )}
          {meaning && (
            <p lang={meaningLang} className="text-xs text-pretty text-kumo-subtle">
              {meaning}
            </p>
          )}
          {secondMeaning && (
            <p lang={secondMeaningLang} className="text-xs italic text-pretty text-kumo-subtle/80">
              {secondMeaning}
            </p>
          )}
          {unsure && !locked && !editing && (
            <div className="mt-1 flex items-start gap-2 rounded-md bg-kumo-warning/10 py-1.5 ps-2.5 pe-1.5">
              <p className="flex-1 text-xs text-pretty">{m.unsureAyah}</p>
              <Button size="xs" icon={CheckIcon} className="shrink-0" onClick={() => approve(from, to)}>
                {m.ayahIsRight}
              </Button>
            </div>
          )}
          {editing && (isVerse || editing.verse) && (
            <AyahEditor
              row={row}
              name={name}
              onDone={() => onEdit(null)}
              onDelete={() => {
                replaceOriginal(from, to, []);
                onEdit(null);
                undoable(m.ayahDeleted(name));
              }}
            />
          )}
        </div>
      </>
    );
  },
  (a, b) =>
    a.row.from === b.row.from &&
    a.row.surah === b.row.surah &&
    a.row.ayah === b.row.ayah &&
    a.meaning === b.meaning &&
    a.meaningLang === b.meaningLang &&
    a.secondMeaning === b.secondMeaning &&
    a.secondMeaningLang === b.secondMeaningLang &&
    a.editing === b.editing &&
    a.onEdit === b.onEdit &&
    a.locked === b.locked &&
    sameMissing(a.row.missing, b.row.missing) &&
    sameFound(a.found, b.found) &&
    sameWords(a.words, b.words),
);

/** More verses than this were left out on purpose. */
const MOST = 20;

/** Verses that nobody heard, between two that were. */
function Missing({ row, missing, locked }: { row: Row; missing: Reference; locked: boolean }) {
  const m = useT();
  const { surah, ayah, last } = missing;
  const add = async () => {
    const refs = Array.from({ length: last - ayah + 1 }, (_, i) => `${surah}:${ayah + i}`);
    try {
      const { project } = session.get();
      const texts = await textsOf(refs);
      if (!project || session.get().project?.words !== project.words) return;
      const { from, to, next } = filledIn(project.words, row, refs, texts);
      replaceOriginal(from, to, next);
    } catch (error) {
      showError(m.placeFailedTitle, error);
    }
  };
  return (
    <div className="flex min-h-9 items-center gap-2 border-b border-kumo-hairline bg-kumo-tint/40 px-4 py-1.5">
      <span className="flex-1 text-xs text-kumo-subtle">{m.missingAyahs(last > ayah ? `${ayah}–${last}` : `${ayah}`)}</span>
      {!locked && last - ayah < MOST && (
        <Button size="xs" icon={PlusIcon} onClick={() => void add()}>
          {m.addMissing}
        </Button>
      )}
    </div>
  );
}
