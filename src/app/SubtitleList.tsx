import { Button, Tooltip } from "@cloudflare/kumo";
import { ArrowsMergeIcon, GaugeIcon, PencilSimpleIcon } from "@phosphor-icons/react";
import { memo, useDeferredValue, useState } from "react";
import { clock } from "../export/plain.ts";
import { type Cue, FAST, readingSpeed } from "../pipeline/cues.ts";
import type { Word } from "../pipeline/types.ts";
import { useSubtitles } from "../state/cues.ts";
import { seek } from "../state/playback.ts";
import { editText, joinSubtitles } from "../state/session.ts";
import { Editor } from "./Editor.tsx";
import type { Editing } from "./Transcript.tsx";
import { directionOf, follow, type Found, foundIn, sameFound, sameWords, Words } from "./Words.tsx";

/** Every subtitle with its time, as it will be in the file. */
export function SubtitleList({ found, editing, onEdit }: { found: Found | null; editing: Editing | null; onEdit: (editing: Editing | null) => void }) {
  // More than a thousand rows change when a limit does; the sliders and the preview go first.
  const { words, cues } = useDeferredValue(useSubtitles());
  return cues.map((cue, i) => (
    <Row
      key={i}
      number={i + 1}
      cue={cue}
      next={cues[i + 1]}
      speed={readingSpeed(words, cue)}
      words={words.slice(cue.from, cue.to)}
      found={foundIn(found, cue.from, cue.to)}
      editing={editing && editing.from >= cue.from && editing.from < cue.to ? editing : null}
      onEdit={onEdit}
    />
  ));
}

interface RowProps {
  number: number;
  cue: Cue;
  next?: Cue;
  /** Characters a second. */
  speed: number;
  words: Word[];
  found?: Found;
  editing: Editing | null;
  onEdit: (editing: Editing | null) => void;
}

const Row = memo(
  function Row({ number, cue, next, speed, words, found, editing, onEdit }: RowProps) {
    const line2 = cue.line2 === undefined ? undefined : cue.line2 - cue.from;
    // The buttons only come with the pointer or the focus: thousands of them would take a second to make.
    const [near, setNear] = useState(false);
    return (
      <div
        className="group row-lazy relative flex gap-3 border-b border-kumo-hairline px-4 py-2 has-data-on:bg-kumo-tint"
        style={{ "--row": "2.75rem" } as object}
        onPointerEnter={() => setNear(true)}
        onFocus={() => setNear(true)}
      >
        <button
          type="button"
          aria-label={`Go to subtitle ${number}, at ${clock(cue.start)}`}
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
                label={`Text of subtitle ${number}`}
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
              <p className="mt-1.5 text-xs text-kumo-subtle">Enter splits the subtitle at the cursor. Escape cancels.</p>
            </>
          ) : (
            <p dir={directionOf(words)} className="text-left leading-6">
              {line2 === undefined ? (
                <Words words={words} from={cue.from} found={found} />
              ) : (
                <>
                  <Words words={words.slice(0, line2)} from={cue.from} found={found} />
                  <br />
                  <Words words={words.slice(line2)} from={cue.from + line2} found={found} />
                </>
              )}
            </p>
          )}
        </div>
        {!editing && (
          <div className="flex h-6 shrink-0 items-center">
            {speed > FAST && (
              <Tooltip
                content={`Fast to read: ${Math.round(speed)} characters a second`}
                render={
                  <button type="button" aria-label={`Fast to read: ${Math.round(speed)} characters a second`} className="p-1 text-kumo-warning group-focus-within:hidden group-hover:hidden">
                    <GaugeIcon size={14} />
                  </button>
                }
              />
            )}
            {near && (
              <div className="absolute end-3 flex rounded-md bg-kumo-tint opacity-0 group-focus-within:opacity-100 group-hover:opacity-100 pointer-coarse:group-has-data-on:opacity-100">
                <Tooltip
                  content="Edit"
                  render={
                    <Button variant="ghost" size="xs" shape="square" icon={PencilSimpleIcon} aria-label={`Edit subtitle ${number}`} onClick={() => onEdit({ from: cue.from })} />
                  }
                />
                {next && (
                  <Tooltip
                    content="Join with next"
                    render={
                      <Button
                        variant="ghost"
                        size="xs"
                        shape="square"
                        icon={ArrowsMergeIcon}
                        aria-label={`Join subtitle ${number} with the next one`}
                        onClick={() => joinSubtitles(cue.from, next.to)}
                      />
                    }
                  />
                )}
              </div>
            )}
          </div>
        )}
      </div>
    );
  },
  (a, b) =>
    a.number === b.number &&
    a.cue.from === b.cue.from &&
    a.cue.line2 === b.cue.line2 &&
    a.cue.start === b.cue.start &&
    a.cue.end === b.cue.end &&
    a.next?.to === b.next?.to &&
    a.editing === b.editing &&
    a.onEdit === b.onEdit &&
    sameFound(a.found, b.found) &&
    sameWords(a.words, b.words),
);
