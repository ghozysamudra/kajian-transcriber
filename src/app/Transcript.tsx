import { Button, DropdownMenu } from "@cloudflare/kumo";
import { ArrowLineUpIcon, CopyIcon, DotsThreeIcon, EarIcon, PencilSimpleIcon } from "@phosphor-icons/react";
import { memo, useMemo } from "react";
import { clock, paragraphs } from "../export/plain.ts";
import { lineText } from "../pipeline/text.ts";
import { LANGS, type Word } from "../pipeline/types.ts";
import { useActiveTrack, useWords } from "../state/cues.ts";
import { seek } from "../state/playback.ts";
import { editText, setParagraph } from "../state/session.ts";
import { hearAgain } from "./actions.ts";
import { Editor } from "./Editor.tsx";
import { useT } from "./i18n.ts";
import { copyText } from "./parts.tsx";
import { directionOf, follow, type Found, foundIn, sameFound, sameWords, Words } from "./Words.tsx";

/** What is being edited: the words from `from` on, with some of them selected. */
export interface Editing {
  from: number;
  selected?: [number, number];
  /** What is no verse is to become one. */
  verse?: boolean;
}

interface ListProps {
  found: Found | null;
  editing: Editing | null;
  onEdit: (editing: Editing | null) => void;
}

/** The whole text in paragraphs. */
export function Transcript({ found, editing, onEdit }: ListProps) {
  const words = useWords();
  const parts = useMemo(() => paragraphs(words), [words]);
  return parts.map(({ from, to }, i) => (
    <Paragraph
      key={i}
      from={from}
      words={words.slice(from, to)}
      found={foundIn(found, from, to)}
      editing={editing && editing.from >= from && editing.from < to ? editing : null}
      onEdit={onEdit}
    />
  ));
}

interface ParagraphProps {
  from: number;
  words: Word[];
  found?: Found;
  editing: Editing | null;
  onEdit: (editing: Editing | null) => void;
}

const Paragraph = memo(
  function Paragraph({ from, words, found, editing, onEdit }: ParagraphProps) {
    const to = from + words.length;
    const selected = editing?.selected && ([editing.selected[0] - from, editing.selected[1] - from] as [number, number]);
    const m = useT();
    return (
      <div className="group row-lazy px-4 py-2.5" style={{ "--row": "11rem" } as object}>
        <div className="mb-0.5 flex h-6 items-center justify-between">
          <button
            type="button"
            className="-ms-1 cursor-pointer rounded px-1 text-xs tabular-nums text-kumo-subtle outline-kumo-focus group-has-data-on:text-kumo-default hover:text-kumo-default focus-visible:outline-2"
            aria-label={m.goToTime(clock(words[0].start))}
            onClick={() => {
              follow();
              seek(words[0].start);
            }}
          >
            {clock(words[0].start)}
          </button>
          <ParagraphMenu from={from} words={words} onEdit={() => onEdit({ from })} />
        </div>
        {editing ? (
          <Editor
            words={words}
            label={m.paragraphTextLabel}
            selected={selected}
            onDone={(text) => {
              if (text !== null) editText(from, to, text);
              onEdit(null);
            }}
          />
        ) : (
          <p dir={directionOf(words)} className="leading-[1.85] text-pretty">
            <Words words={words} from={from} found={found} />
          </p>
        )}
      </div>
    );
  },
  (a, b) => a.from === b.from && a.editing === b.editing && a.onEdit === b.onEdit && sameFound(a.found, b.found) && sameWords(a.words, b.words),
);

function ParagraphMenu({ from, words, onEdit }: { from: number; words: Word[]; onEdit: () => void }) {
  const track = useActiveTrack();
  const m = useT();
  return (
    <div className="flex items-center opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 has-data-popup-open:opacity-100 pointer-coarse:opacity-100">
      <Button variant="ghost" size="xs" shape="square" icon={PencilSimpleIcon} aria-label={m.editParagraph} onClick={onEdit} />
      <DropdownMenu>
        <DropdownMenu.Trigger render={<Button variant="ghost" size="xs" shape="square" icon={DotsThreeIcon} aria-label={m.moreForParagraph} />} />
        <DropdownMenu.Content align="end">
          <DropdownMenu.Item icon={CopyIcon} onClick={() => void copyText(lineText(words), m.paragraphCopied)}>
            {m.copy}
          </DropdownMenu.Item>
          {from > 0 && (
            <DropdownMenu.Item icon={ArrowLineUpIcon} onClick={() => setParagraph(from, false)}>
              {m.joinAbove}
            </DropdownMenu.Item>
          )}
          {track === "original" && (
            <>
              <DropdownMenu.Separator />
              <DropdownMenu.Group>
                <DropdownMenu.Label>{m.listenAgainAs}</DropdownMenu.Label>
                {LANGS.map((lang) => (
                  <DropdownMenu.Item key={lang} icon={EarIcon} onClick={() => hearAgain(from, from + words.length, lang)}>
                    {m.langs[lang]}
                  </DropdownMenu.Item>
                ))}
              </DropdownMenu.Group>
            </>
          )}
        </DropdownMenu.Content>
      </DropdownMenu>
    </div>
  );
}
