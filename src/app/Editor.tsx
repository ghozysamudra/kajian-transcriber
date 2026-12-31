import { type KeyboardEvent, useLayoutEffect, useRef } from "react";
import { tokensOf } from "../pipeline/text.ts";
import type { Word } from "../pipeline/types.ts";
import { directionOf } from "./Words.tsx";

function nearestGap(text: string, at: number): number {
  const left = at - (/\S*$/.exec(text.slice(0, at))?.[0].length ?? 0);
  const right = at + (/^\S*/.exec(text.slice(at))?.[0].length ?? 0);
  return at - left < right - at ? left : right;
}

/** Edits a piece of the transcript as text. Leaving the field keeps the text, Escape does not. */
export function Editor({
  words,
  label,
  selected,
  onDone,
  onEnter,
}: {
  words: Word[];
  label: string;
  /** Words to select at the start, counted from the first one here. */
  selected?: [number, number];
  onDone: (text: string | null) => void;
  /** What Enter does with the text before and after the cursor; without it, Enter starts a new line. */
  onEnter?: (text: string, wordsBefore: number) => void;
}) {
  const field = useRef<HTMLTextAreaElement>(null);
  const done = useRef(false);
  const text = words.map((w) => w.text).join(" ");

  useLayoutEffect(() => {
    const area = field.current;
    if (!area) return;
    area.focus();
    const until = (n: number) => words.slice(0, n).reduce((sum, w) => sum + w.text.length + 1, 0);
    if (selected) area.setSelectionRange(until(selected[0]), until(selected[1]) - 1);
    else area.setSelectionRange(text.length, text.length);
  }, []);

  const finish = (result: string | null) => {
    if (done.current) return;
    done.current = true;
    onDone(result);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    e.stopPropagation();
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Escape") finish(null);
    if (e.key !== "Enter") return;
    const { value, selectionStart, selectionEnd } = e.currentTarget;
    if (e.ctrlKey || e.metaKey) return finish(value);
    if (!onEnter || e.shiftKey) return;
    e.preventDefault();
    done.current = true;
    // Inside a word, the cut goes to the nearer end of it.
    const [start, end] = selectionStart === selectionEnd ? [nearestGap(value, selectionStart), nearestGap(value, selectionStart)] : [selectionStart, selectionEnd];
    onEnter(`${value.slice(0, start)} ${value.slice(end)}`, tokensOf(value.slice(0, start)).length);
  };

  return (
    <textarea
      ref={field}
      aria-label={label}
      defaultValue={text}
      dir={directionOf(words)}
      rows={Math.ceil(text.length / 42) + 1}
      spellCheck={false}
      className="-mx-2 -my-1 block w-[calc(100%+1rem)] resize-none rounded-md bg-kumo-control px-2 py-1 leading-relaxed text-kumo-default outline-2 outline-kumo-focus field-sizing-content"
      style={{ fontFamily: "var(--font-sans), var(--font-arabic)" }}
      onKeyDown={onKeyDown}
      onBlur={(e) => finish(e.currentTarget.value)}
    />
  );
}
