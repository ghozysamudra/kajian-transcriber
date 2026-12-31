import { Button, cn, Loader, Tabs } from "@cloudflare/kumo";
import { ArrowDownIcon, MagnifyingGlassIcon, WaveformSlashIcon } from "@phosphor-icons/react";
import { type MouseEvent, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { search } from "../pipeline/search.ts";
import { useWords } from "../state/cues.ts";
import { seek } from "../state/playback.ts";
import { isUnfinished, useSession } from "../state/session.ts";
import { FindBar } from "./FindBar.tsx";
import { IconButton } from "./parts.tsx";
import { SelectionBar } from "./SelectionBar.tsx";
import { SubtitleList } from "./SubtitleList.tsx";
import { type Editing, Transcript } from "./Transcript.tsx";
import { follow, type Found, reveal, useLeftBehind, useSpokenWord } from "./Words.tsx";

export type TextView = "transcript" | "subtitles";

export function TextPanel({ view, onView, className }: { view: TextView; onView?: (view: TextView) => void; className?: string }) {
  const words = useWords();
  const list = useRef<HTMLDivElement>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const leftBehind = useLeftBehind();
  // An hour of text takes a moment to lay out: the tab itself does not wait for it.
  const shown = useDeferredValue(view);
  useSpokenWord(list, words);

  const [query, setQuery] = useState<string | null>(null);
  const [current, setCurrent] = useState(0);
  const wanted = useDeferredValue(query ?? "");
  const ranges = useMemo(() => search(words, wanted), [words, wanted]);
  const at = Math.min(current, Math.max(0, ranges.length - 1));
  const found = useMemo<Found | null>(() => (ranges.length ? { ranges, current: at } : null), [ranges, at]);
  const place = found?.ranges[at].from;
  useEffect(() => {
    const word = place !== undefined && list.current?.querySelector(`[data-i="${place}"]`);
    if (word && list.current) reveal(list.current, word);
  }, [place]);

  const onClick = (e: MouseEvent) => {
    const word = (e.target as Element).closest<HTMLElement>("[data-i]");
    if (!word || !document.getSelection()?.isCollapsed) return;
    follow();
    seek(words[Number(word.dataset.i)].start);
  };
  const onEdit = useCallback((next: Editing | null) => setEditing(next), []);

  return (
    <section aria-label="Text" className={cn("relative flex min-h-0 flex-col bg-kumo-base", className)}>
      <div className="flex h-13 shrink-0 items-center justify-between gap-2 px-4">
        {onView ? (
          <Tabs
            size="sm"
            aria-label="Text"
            tabs={[
              { value: "transcript", label: "Transcript" },
              { value: "subtitles", label: "Subtitles" },
            ]}
            value={view}
            onValueChange={(value) => onView(value as TextView)}
          />
        ) : null}
        <span className={cn("flex-1 text-xs text-kumo-subtle", onView && "text-end")}>{words.length > 0 && "Select words to fix them"}</span>
        <IconButton
          size="sm"
          label="Find and replace"
          icon={MagnifyingGlassIcon}
          aria-expanded={query !== null}
          disabled={words.length === 0}
          onClick={() => setQuery(query === null ? "" : null)}
        />
      </div>
      {query !== null && (
        <FindBar
          query={query}
          onQuery={(q) => {
            setQuery(q);
            setCurrent(0);
          }}
          found={found}
          onStep={(by) => setCurrent(ranges.length ? (at + by + ranges.length) % ranges.length : 0)}
          onClose={() => setQuery(null)}
        />
      )}
      <div ref={list} className={cn("scroll-area min-h-0 flex-1 pb-16 transition-opacity delay-100", shown !== view && "opacity-40")} aria-busy={shown !== view} onClick={onClick}>
        {words.length === 0 ? (
          <NoWords />
        ) : shown === "transcript" ? (
          <Transcript found={found} editing={editing} onEdit={onEdit} />
        ) : (
          <SubtitleList found={found} editing={editing} onEdit={onEdit} />
        )}
      </div>
      <SelectionBar list={list} onEdit={(from, to) => setEditing({ from, selected: [from, to] })} />
      {leftBehind && (
        <Button size="sm" icon={ArrowDownIcon} className="absolute bottom-4 left-1/2 -translate-x-1/2 shadow-lg" onClick={follow}>
          Back to playback
        </Button>
      )}
    </section>
  );
}

function NoWords() {
  const busy = useSession((s) => s.progress !== null);
  const stopped = useSession((s) => s.error !== null || (s.project !== null && isUnfinished(s.project)));
  if (busy) {
    return (
      <div className="flex flex-col items-center gap-3 px-8 py-16 text-center text-kumo-subtle">
        <Loader />
        <p className="text-pretty">The first minute of text appears here shortly. You can already set up the subtitles.</p>
      </div>
    );
  }
  // The banner says why there is nothing.
  if (stopped) return null;
  return (
    <div className="flex flex-col items-center gap-2 px-8 py-16 text-center">
      <WaveformSlashIcon size={28} className="text-kumo-subtle" aria-hidden />
      <p className="font-medium">No speech found</p>
      <p className="text-pretty text-kumo-subtle">Nobody seems to be speaking in this recording, or it is too quiet to understand.</p>
    </div>
  );
}
