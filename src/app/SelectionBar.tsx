import { Button } from "@cloudflare/kumo";
import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { isArabic } from "../pipeline/text.ts";
import { LANGS } from "../pipeline/types.ts";
import { activeWordsOf, useActiveTrack } from "../state/cues.ts";
import { seek } from "../state/playback.ts";
import { session, useSession } from "../state/session.ts";
import { hearAgain } from "./actions.ts";
import { useT } from "./i18n.ts";
import { BookIcon, EditIcon, HearIcon, PlayIcon } from "./icons.tsx";
import { IconButton } from "./parts.tsx";

interface Selected {
  from: number;
  to: number;
  box: DOMRect;
}

/** The words of a list that are selected with the mouse, the finger or the keyboard. */
function useSelectedWords(list: RefObject<HTMLElement | null>): [Selected | null, () => void] {
  const [selected, setSelected] = useState<Selected | null>(null);
  useEffect(() => {
    let held = false;
    const read = () => {
      const selection = document.getSelection();
      const range = selection && !selection.isCollapsed && selection.rangeCount ? selection.getRangeAt(0) : null;
      if (held || !range || !list.current?.contains(range.commonAncestorContainer)) return setSelected(null);
      const { commonAncestorContainer: node } = range;
      const element = node instanceof Element ? node : node.parentElement;
      const word = element?.closest<HTMLElement>("[data-i]");
      const words = word ? [word] : [...(element?.querySelectorAll<HTMLElement>("[data-i]") ?? [])].filter((e) => range.intersectsNode(e));
      if (!words.length) return setSelected(null);
      const at = words.map((e) => Number(e.dataset.i));
      const ends = words.map((e, i) => Number(e.dataset.end ?? at[i] + 1));
      setSelected({ from: Math.min(...at), to: Math.max(...ends), box: range.getBoundingClientRect() });
    };
    const down = (e: PointerEvent) => {
      if (e.target instanceof Element && e.target.closest("[data-selection-bar]")) return;
      held = true;
    };
    const up = () => {
      if (!held) return;
      held = false;
      // The browser updates the selection after this event.
      setTimeout(read);
    };
    const close = () => setSelected(null);
    document.addEventListener("selectionchange", read);
    document.addEventListener("pointerdown", down);
    document.addEventListener("pointerup", up);
    document.addEventListener("pointercancel", up);
    const root = list.current;
    root?.addEventListener("scroll", close, { passive: true });
    return () => {
      document.removeEventListener("selectionchange", read);
      document.removeEventListener("pointerdown", down);
      document.removeEventListener("pointerup", up);
      document.removeEventListener("pointercancel", up);
      root?.removeEventListener("scroll", close);
    };
  }, [list]);
  return [
    selected,
    () => {
      document.getSelection()?.removeAllRanges();
      setSelected(null);
    },
  ];
}

type Action = (from: number, to: number) => void;

/** What can be done with the selected words, right below them. */
export function SelectionBar({ list, onEdit, onFindVerse }: { list: RefObject<HTMLElement | null>; onEdit: Action; onFindVerse: Action }) {
  const [selected, clear] = useSelectedWords(list);
  const playable = useSession((s) => s.source !== null);
  const track = useActiveTrack();
  const recited = useSession((s) => s.project?.murottal !== undefined);
  const m = useT();
  const bar = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!selected || !bar.current) return;
    const { box } = selected;
    const { offsetWidth: width, offsetHeight: height } = bar.current;
    const below = box.bottom + 8 + height < innerHeight;
    bar.current.style.left = `${Math.max(8, Math.min(innerWidth - width - 8, box.left + box.width / 2 - width / 2))}px`;
    bar.current.style.top = `${below ? box.bottom + 8 : Math.max(8, box.top - height - 8)}px`;
    bar.current.style.setProperty("--from", below ? "-0.25rem" : "0.25rem");
  }, [selected]);
  if (!selected) return null;
  const { from, to } = selected;
  const arabic = track === "original" && activeWordsOf(session.get().project).slice(from, to).some((w) => isArabic(w.text));

  return (
    <div
      ref={bar}
      data-selection-bar
      role="toolbar"
      aria-label={to - from === 1 ? m.selectedOneWord : m.selectedWords(to - from)}
      className="appear fixed z-20 flex max-w-[calc(100vw-1rem)] flex-wrap items-center gap-1 rounded-lg bg-kumo-base p-1 shadow-lg ring ring-kumo-line"
      onPointerDown={(e) => e.preventDefault()}
    >
      <Button
        size="sm"
        variant="ghost"
        icon={EditIcon}
        onClick={() => {
          clear();
          onEdit(from, to);
        }}
      >
        {m.edit}
      </Button>
      <IconButton size="sm" label={m.playFromHere} icon={PlayIcon} disabled={!playable} onClick={() => seek(activeWordsOf(session.get().project)[from]?.start ?? 0, true)} />
      {arabic && (
        <IconButton
          size="sm"
          label={m.findVerse}
          icon={BookIcon}
          onClick={() => {
            clear();
            onFindVerse(from, to);
          }}
        />
      )}
      {/* There is no other language in a recitation. */}
      {track === "original" && !recited && (
        <>
          <span className="ms-1 flex items-center gap-1.5 border-s border-kumo-hairline ps-2 text-xs text-kumo-subtle">
            <HearIcon size={14} aria-hidden />
            <span className="max-sm:sr-only">{m.listenAgainAs}</span>
          </span>
          {LANGS.map((lang) => (
            <Button
              key={lang}
              size="sm"
              variant="ghost"
              disabled={!playable}
              onClick={() => {
                clear();
                hearAgain(from, to, lang);
              }}
            >
              {m.langs[lang]}
            </Button>
          ))}
        </>
      )}
    </div>
  );
}
