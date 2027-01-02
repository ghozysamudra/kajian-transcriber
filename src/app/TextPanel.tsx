import { Button, cn, Loader } from "@cloudflare/kumo";
import { type MouseEvent, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { hostOf } from "../pipeline/cues.ts";
import { search } from "../pipeline/search.ts";
import { LANGS } from "../pipeline/types.ts";
import { useActiveTrack, useSecondTrack, useShownWords, useWords } from "../state/cues.ts";
import type { TrackId } from "../state/library.ts";
import { heardOf, lengthOf } from "../state/cut.ts";
import { seek } from "../state/playback.ts";
import { pickVerses, useVerses } from "../state/quran.ts";
import { isLocked, isUnfinished, setActiveTrack, setBilingual, useSession } from "../state/session.ts";
import { useStore } from "../state/store.ts";
import { AyahList, RecitationStrip } from "./AyahList.tsx";
import { FindBar, finder, findInText } from "./FindBar.tsx";
import { t, useT } from "./i18n.ts";
import { DownIcon, NoSpeechIcon, SearchIcon, SubtitlesIcon, TranslateIcon } from "./icons.tsx";
import { IconButton, Segments, showError, toasts } from "./parts.tsx";
import { SelectionBar } from "./SelectionBar.tsx";
import { SubtitleList } from "./SubtitleList.tsx";
import { type Editing, Transcript } from "./Transcript.tsx";
import { VerseCard, VerseStrip } from "./VerseCard.tsx";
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
  const written = useShownWords();
  const activeTrack = useActiveTrack();
  const isBilingual = useSecondTrack() !== null;
  const translations = useSession((s) => s.project?.translations);
  /** The verses of a recitation take the place of its transcript. */
  const recited = useSession((s) => s.project?.murottal !== undefined) && activeTrack === "original";
  const locked = useSession((s) => isLocked(s.project));
  const translatedLangs = useMemo(() => LANGS.filter((lang) => Boolean(translations?.[lang])), [translations]);
  const list = useRef<HTMLDivElement>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const leftBehind = useLeftBehind();
  const m = useT();
  // An hour of text takes a moment to lay out: the tab itself does not wait for it.
  const shown = useDeferredValue(view);
  useSpokenWord(list, written);

  const query = useStore(finder, (s) => s.query);
  const [current, setCurrent] = useState(0);
  const wanted = useDeferredValue(query ?? "");
  const ranges = useMemo(() => search(words, wanted), [words, wanted]);
  const at = Math.min(current, Math.max(0, ranges.length - 1));
  const found = useMemo<Found | null>(() => (ranges.length ? { ranges, current: at } : null), [ranges, at]);

  // Quotations from the Qur'an are reviewed one after the other, by the time at which they start.
  const [review, setReview] = useState<"found" | "picked" | null>(null);
  const [since, setSince] = useState(0);
  const suggested = useVerses("found");
  const picked = useVerses("picked");
  const verses = activeTrack !== "original" ? [] : review === "picked" ? picked : suggested;
  const next = verses.findIndex((v) => words[v.from].start >= since);
  const verseAt = Math.max(0, next);
  const verse = review ? verses[verseAt] : undefined;
  const reviewed = useMemo<Found | null>(() => (verse ? { ranges: [verse], current: 0 } : null), [verse]);
  const searchButton = useRef<HTMLButtonElement>(null);
  const reviewButton = useRef<HTMLButtonElement>(null);
  const startReview = (which: "found" | "picked") => {
    findInText(null);
    setEditing(null);
    setSince(0);
    setReview(which);
  };
  const endReview = () => {
    setReview(null);
    // The strip with the button takes the place of the card, if there is anything left to review.
    setTimeout(() => (reviewButton.current ?? searchButton.current)?.focus());
  };
  const findVerse = async (from: number, to: number) => {
    const m = t();
    try {
      if (await pickVerses(from, to)) startReview("picked");
      else toasts.add({ title: m.noVerseTitle, description: m.noVerseDesc });
    } catch (error) {
      showError(m.verseFailedTitle, error);
    }
  };

  const marked = reviewed ?? found;
  const place = marked && hostOf(written, marked.ranges[marked.current].from);
  useEffect(() => {
    const word = place !== null && list.current?.querySelector(`[data-i="${place}"]`);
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
          <Segments
            label={m.textRegion}
            options={[
              ["transcript", recited ? m.tabAyahs : m.tabTranscript],
              ["subtitles", m.tabSubtitles],
            ]}
            value={view}
            onChange={onView}
          />
        ) : null}
        <span
          title={words.length > 0 && !recited ? m.selectWordsHint : undefined}
          className={cn("min-w-0 flex-1 truncate text-xs text-kumo-subtle", onView && "text-end")}
        >
          {words.length > 0 && !recited && m.selectWordsHint}
        </span>
        <IconButton
          ref={searchButton}
          size="sm"
          label={m.findAndReplace}
          icon={SearchIcon}
          aria-expanded={query !== null}
          disabled={words.length === 0 || locked}
          onClick={() => {
            setReview(null);
            findInText(query === null ? "" : null);
          }}
        />
      </div>
      {translatedLangs.length > 0 && (
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-y border-kumo-hairline bg-kumo-tint/60 px-4 py-1.5">
          <Segments<TrackId>
            label={m.trackAria}
            options={[["original", m.trackOriginal], ...translatedLangs.map((lang) => [lang, m.langs[lang]] as const)]}
            value={activeTrack}
            onChange={(track) => {
              setEditing(null);
              setActiveTrack(track);
            }}
          />
          <div className="flex items-center gap-1">
            <Button
              size="xs"
              icon={SubtitlesIcon}
              aria-pressed={isBilingual}
              className="aria-pressed:ring-2 aria-pressed:ring-kumo-brand"
              onClick={() => {
                setEditing(null);
                setBilingual(!isBilingual);
              }}
            >
              {m.bilingualToggle}
            </Button>
            {onOpenTranslate && <IconButton size="xs" label={m.translateBtn} icon={TranslateIcon} onClick={onOpenTranslate} />}
          </div>
        </div>
      )}
      {recited && words.length > 0 && <RecitationStrip list={list} />}
      {verse ? (
        <VerseCard
          verses={verses}
          at={verseAt}
          picked={review === "picked"}
          onStep={(by) => setSince(words[verses[(verseAt + by + verses.length) % verses.length].from].start)}
          onClose={endReview}
        />
      ) : (
        query === null && activeTrack === "original" && suggested.length > 0 && <VerseStrip count={suggested.length} button={reviewButton} onReview={() => startReview("found")} />
      )}
      {query !== null && (
        <FindBar
          query={query}
          onQuery={(q) => {
            findInText(q);
            setCurrent(0);
          }}
          found={found}
          onStep={(by) => setCurrent(ranges.length ? (at + by + ranges.length) % ranges.length : 0)}
          onClose={() => findInText(null)}
        />
      )}
      <div ref={list} className={cn("scroll-area min-h-0 flex-1 pb-16 transition-opacity delay-100", shown !== view && "opacity-40")} aria-busy={shown !== view} onClick={onClick}>
        {words.length === 0 ? (
          <NoWords />
        ) : shown === "transcript" ? (
          recited ? (
            <AyahList found={marked} editing={editing} onEdit={onEdit} />
          ) : (
            <Transcript found={marked} editing={editing} onEdit={onEdit} />
          )
        ) : (
          <SubtitleList found={marked} editing={editing} onEdit={onEdit} />
        )}
      </div>
      {!locked && <SelectionBar list={list} onEdit={(from, to) => setEditing({ from, selected: [from, to] })} onFindVerse={(from, to) => void findVerse(from, to)} />}
      {leftBehind && (
        <Button size="sm" icon={DownIcon} className="appear absolute bottom-4 left-1/2 -translate-x-1/2 shadow-lg [--from:0.5rem]" onClick={follow}>
          {m.backToPlayback}
        </Button>
      )}
    </section>
  );
}

function NoWords() {
  const busy = useSession((s) => s.progress !== null);
  const stopped = useSession((s) => s.error !== null || (s.project !== null && isUnfinished({ heard: heardOf(s.project), duration: lengthOf(s.project) })));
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
      <NoSpeechIcon size={28} className="text-kumo-subtle" aria-hidden />
      <p className="font-medium">{m.noSpeechTitle}</p>
      <p className="text-pretty text-kumo-subtle">{m.noSpeechDesc}</p>
    </div>
  );
}
