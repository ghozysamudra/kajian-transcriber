import { Button, Tooltip } from "@cloudflare/kumo";
import { memo, useDeferredValue, useMemo, useState } from "react";
import { clock } from "../export/plain.ts";
import { type Cue, FAST, readingSpeed, withoutReturns } from "../pipeline/cues.ts";
import type { Second } from "../pipeline/pairs.ts";
import { asWritten, isReference } from "../pipeline/text.ts";
import type { Word } from "../pipeline/types.ts";
import { useSecondTrack, useSubtitles } from "../state/cues.ts";
import type { TrackId } from "../state/library.ts";
import { seek } from "../state/playback.ts";
import { editText, isLocked, joinSubtitles, useSession } from "../state/session.ts";
import { Editor } from "./Editor.tsx";
import { useT } from "./i18n.ts";
import { EditIcon, GaugeIcon, MergeIcon } from "./icons.tsx";
import { useMedia } from "./parts.tsx";
import type { Editing } from "./Transcript.tsx";
import { directionOf, follow, type Found, foundIn, sameFound, sameWords, Words } from "./Words.tsx";

/** Every subtitle with its time, as it will be in the file; only that one which a reciter goes back to is there once. */
export function SubtitleList({ found, editing, onEdit }: { found: Found | null; editing: Editing | null; onEdit: (editing: Editing | null) => void }) {
  // More than a thousand rows change when a limit does; the number itself and the preview go first.
  const { words, cues } = useDeferredValue(useSubtitles());
  const list = useMemo(() => withoutReturns(cues), [cues]);
  const locked = useSession((s) => isLocked(s.project));
  const second = useSecondTrack();
  const coarse = useMedia("(pointer: coarse)");
  return list.map((cue, i) => (
    <Row
      key={i}
      number={i + 1}
      cue={cue}
      next={list[i + 1]}
      goesOn={cue.verse !== undefined && cue.verse === list[i - 1]?.verse}
      speed={readingSpeed(words, cue)}
      words={words.slice(cue.from, cue.to)}
      found={foundIn(found, cue.from, cue.to)}
      editing={editing && editing.from >= cue.from && editing.from < cue.to ? editing : null}
      onEdit={onEdit}
      locked={locked}
      second={second}
      coarse={coarse}
    />
  ));
}

/** Whether two subtitles say the same about a verse. */
const sameVerse = ({ verse: a }: Cue, { verse: b }: Cue) =>
  a?.below === b?.below &&
  a?.secondMeaning === b?.secondMeaning &&
  a?.reference === b?.reference &&
  a?.numbers.map((n) => n.text).join() === b?.numbers.map((n) => n.text).join();

/** Whether two subtitles have the same below them in the second language. */
const sameSecond = ({ second: a }: Cue, { second: b }: Cue) => a?.from === b?.from && sameWords(a?.words ?? [], b?.words ?? []);

interface RowProps {
  number: number;
  cue: Cue;
  next?: Cue;
  /** What stands below its verse is still there from the one before. */
  goesOn: boolean;
  /** Characters a second. */
  speed: number;
  words: Word[];
  found?: Found;
  editing: Editing | null;
  onEdit: (editing: Editing | null) => void;
  /** It can't be edited yet. */
  locked: boolean;
  /** The track that the second language is in. */
  second: TrackId | null;
  /** Touch devices keep row actions visible without hover. */
  coarse: boolean;
}

const Row = memo(
  function Row({ number, cue, next, goesOn, speed, words, found, editing, onEdit, locked, second, coarse }: RowProps) {
    const line2 = cue.line2 === undefined ? undefined : cue.line2 - cue.from;
    // The subtitle of a verse has a reference of its own, not that of the transcript.
    const shown = cue.verse && isReference(words[words.length - 1]) ? words.slice(0, -1) : words;
    // The buttons only come with the pointer or the focus: thousands of them would take a second to make.
    const [near, setNear] = useState(false);
    const m = useT();
    return (
      <div
        className="group row-lazy relative flex gap-3 border-b border-kumo-hairline px-4 py-2 has-data-on:bg-kumo-tint"
        style={{ "--row": "2.75rem" } as object}
        onPointerEnter={() => setNear(true)}
        onFocus={() => setNear(true)}
      >
        <button
          type="button"
          aria-label={m.goToSubtitle(number, clock(cue.start))}
          className="flex w-12 shrink-0 cursor-pointer flex-col items-start rounded text-xs leading-6 tabular-nums text-kumo-subtle outline-kumo-focus hover:text-kumo-default focus-visible:outline-2"
          onClick={() => {
            follow();
            seek(cue.start);
          }}
        >
          {clock(cue.start)}
        </button>
        <div className="min-w-0 flex-1">
          {editing ? (
            <>
              <Editor
                words={words}
                label={m.subtitleTextLabel(number)}
                selected={editing.selected && [editing.selected[0] - cue.from, editing.selected[1] - cue.from]}
                onDone={(text) => {
                  if (text !== null) editText(cue.from, cue.to, text);
                  onEdit(null);
                }}
                onEnter={(text, before) => {
                  editText(cue.from, cue.to, text, before);
                  onEdit(null);
                }}
              />
              <p className="mt-1.5 text-xs text-kumo-subtle">{m.splitHint}</p>
            </>
          ) : (
            <>
              <p dir={directionOf(words)} className="text-start leading-6">
                {line2 === undefined ? (
                  <Words words={shown} from={cue.from} found={found} numbers={cue.verse?.numbers} />
                ) : (
                  <>
                    <Words words={shown.slice(0, line2)} from={cue.from} found={found} numbers={cue.verse?.numbers} />
                    <br />
                    <Words words={shown.slice(line2)} from={cue.from + line2} found={found} numbers={cue.verse?.numbers} />
                  </>
                )}
              </p>
              {cue.verse?.below && (
                <p lang={cue.verse.lang} className={`text-xs text-kumo-subtle ${goesOn ? "truncate" : "text-pretty"}`}>
                  {cue.verse.below}
                </p>
              )}
              {cue.verse?.secondMeaning && (
                <p lang={cue.verse.secondLang} className={`text-xs italic text-kumo-subtle/80 ${goesOn ? "truncate" : "text-pretty"}`}>
                  {cue.verse.secondMeaning}
                </p>
              )}
            </>
          )}
          {cue.second && second && <SecondText key={`${second} ${cue.second.from}`} number={number} track={second} {...cue.second} locked={locked} />}
        </div>
        {!editing && (
          <>
            {speed > FAST && (
              <div className="flex h-6 shrink-0 items-center">
                <Tooltip
                  content={m.fastToRead(Math.round(speed))}
                  render={
                    <button
                      type="button"
                      aria-label={m.fastToRead(Math.round(speed))}
                      className="rounded p-1 text-kumo-warning outline-kumo-focus focus-visible:outline-2"
                    >
                      <GaugeIcon size={14} />
                    </button>
                  }
                />
              </div>
            )}
            {(near || coarse) && !locked && (
              <div
                className={`absolute top-1.5 flex rounded-md bg-kumo-base/95 opacity-0 shadow-xs backdrop-blur-xs group-focus-within:opacity-100 group-hover:opacity-100 pointer-coarse:static pointer-coarse:h-8 pointer-coarse:shrink-0 pointer-coarse:items-center pointer-coarse:bg-transparent pointer-coarse:opacity-100 pointer-coarse:shadow-none pointer-coarse:backdrop-blur-none pointer-coarse:*:size-8 ${speed > FAST ? "end-10" : "end-2"}`}
              >
                <Tooltip
                  content={m.edit}
                  render={
                    <Button variant="ghost" size="xs" shape="square" icon={EditIcon} aria-label={m.editSubtitle(number)} onClick={() => onEdit({ from: cue.from })} />
                  }
                />
                {next && (
                  <Tooltip
                    content={m.joinWithNext}
                    render={
                      <Button
                        variant="ghost"
                        size="xs"
                        shape="square"
                        icon={MergeIcon}
                        aria-label={m.joinSubtitleAria(number)}
                        onClick={() => joinSubtitles(cue.from, next.to)}
                      />
                    }
                  />
                )}
              </div>
            )}
          </>
        )}
      </div>
    );
  },
  (a, b) =>
    a.number === b.number &&
    a.cue.from === b.cue.from &&
    a.cue.line2 === b.cue.line2 &&
    a.cue.start === b.cue.start &&
    a.speed === b.speed &&
    a.goesOn === b.goesOn &&
    sameVerse(a.cue, b.cue) &&
    a.next?.to === b.next?.to &&
    a.editing === b.editing &&
    a.onEdit === b.onEdit &&
    a.locked === b.locked &&
    a.second === b.second &&
    a.coarse === b.coarse &&
    sameSecond(a.cue, b.cue) &&
    sameFound(a.found, b.found) &&
    sameWords(a.words, b.words),
);

/** What stands below a subtitle in the second language. It can be edited right there, without showing that language above. */
function SecondText({ number, track, from, words, locked }: Second & { number: number; track: TrackId; locked: boolean }) {
  const [editing, setEditing] = useState(false);
  const m = useT();
  if (editing) {
    const done = (text: string | null) => {
      setEditing(false);
      if (text !== null) editText(from, from + words.length, text, undefined, track);
    };
    return (
      <div className="mt-1.5 text-sm">
        <Editor words={words} label={m.editSecondText(number)} onDone={done} onEnter={done} />
      </div>
    );
  }
  return (
    <button
      type="button"
      dir={directionOf(words)}
      disabled={locked}
      title={m.edit}
      style={{ fontFamily: "var(--font-sans), var(--font-arabic)" }}
      className="-mx-1 block w-[calc(100%+0.5rem)] cursor-text rounded px-1 text-start text-sm text-pretty text-kumo-subtle outline-kumo-focus hover:bg-kumo-fill hover:text-kumo-default focus-visible:outline-2"
      onClick={() => setEditing(true)}
    >
      {asWritten(words).map((w) => w.text).join(" ")}
    </button>
  );
}
