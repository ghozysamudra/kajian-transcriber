import { Button, cn, Loader, Tabs } from "@cloudflare/kumo";
import { ArrowDownIcon, MagnifyingGlassIcon, TranslateIcon, WaveformSlashIcon } from "@phosphor-icons/react";
import { type MouseEvent, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { search } from "../pipeline/search.ts";
import { LANGS } from "../pipeline/types.ts";
import { useActiveTrack, useWords } from "../state/cues.ts";
import type { TrackId } from "../state/library.ts";
import { seek } from "../state/playback.ts";
import { isUnfinished, setActiveTrack, useSession } from "../state/session.ts";
import { FindBar } from "./FindBar.tsx";
import { useT } from "./i18n.ts";
import { IconButton } from "./parts.tsx";
import { SelectionBar } from "./SelectionBar.tsx";
import { SubtitleList } from "./SubtitleList.tsx";
import { type Editing, Transcript } from "./Transcript.tsx";
import { follow, type Found, reveal, useLeftBehind, useSpokenWord } from "./Words.tsx";

export type TextView = "transcript" | "subtitles";

export function TextPanel({
  id,
  view,
  onView,
  onOpenTranslate,
  className,
}: {
  id?: string;
  view: TextView;
  onView?: (view: TextView) => void;
  onOpenTranslate?: () => void;
  className?: string;
}) {
  const words = useWords();
  const activeTrack = useActiveTrack();
  const translations = useSession((s) => s.project?.translations);
  const translatedLangs = useMemo(() => LANGS.filter((lang) => Boolean(translations?.[lang])), [translations]);
  const list = useRef<HTMLDivElement>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const leftBehind = useLeftBehind();
  const m = useT();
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
    <section id={id} aria-label={m.textRegion} className={cn("relative flex min-h-0 flex-col bg-kumo-base", className)}>
      <div className="flex h-13 shrink-0 items-center justify-between gap-2 px-4">
        {onView ? (
          <Tabs
            size="sm"
            aria-label={m.textRegion}
            tabs={[
              { value: "transcript", label: m.tabTranscript },
              { value: "subtitles", label: m.tabSubtitles },
            ]}
            value={view}
            onValueChange={(value) => onView(value as TextView)}
          />
        ) : null}
        <span className={cn("flex-1 text-xs text-kumo-subtle", onView && "text-end")}>{words.length > 0 && m.selectWordsHint}</span>
        <IconButton
          size="sm"
          label={m.findAndReplace}
          icon={MagnifyingGlassIcon}
          aria-expanded={query !== null}
          disabled={words.length === 0}
          onClick={() => setQuery(query === null ? "" : null)}
        />
      </div>
      {translatedLangs.length > 0 && (
        <div className="flex shrink-0 items-center justify-between gap-2 border-y border-kumo-hairline bg-kumo-tint/60 px-4 py-1.5">
          <Tabs
            size="sm"
            aria-label={m.trackAria}
            tabs={[
              { value: "original", label: m.trackOriginal },
              ...translatedLangs.map((lang) => ({ value: lang, label: m.langs[lang] })),
            ]}
            value={activeTrack}
            onValueChange={(value) => {
              setEditing(null);
              setActiveTrack(value as TrackId);
            }}
          />
          {onOpenTranslate && (
            <IconButton size="xs" label={m.translateBtn} icon={TranslateIcon} onClick={onOpenTranslate} />
          )}
        </div>
      )}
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
          {m.backToPlayback}
        </Button>
      )}
    </section>
  );
}

function NoWords() {
  const busy = useSession((s) => s.progress !== null);
  const stopped = useSession((s) => s.error !== null || (s.project !== null && isUnfinished(s.project)));
  const m = useT();
  if (busy) {
    return (
      <div className="flex flex-col items-center gap-3 px-8 py-16 text-center text-kumo-subtle">
        <Loader />
        <p className="text-pretty">{m.waitingFirstMinute}</p>
      </div>
    );
  }
  // The banner says why there is nothing.
  if (stopped) return null;
  return (
    <div className="flex flex-col items-center gap-2 px-8 py-16 text-center">
      <WaveformSlashIcon size={28} className="text-kumo-subtle" aria-hidden />
      <p className="font-medium">{m.noSpeechTitle}</p>
      <p className="text-pretty text-kumo-subtle">{m.noSpeechDesc}</p>
    </div>
  );
}
