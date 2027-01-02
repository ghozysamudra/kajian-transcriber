import { cn } from "@cloudflare/kumo";
import { Fragment, type RefObject, useEffect, useMemo } from "react";
import { hostOf } from "../pipeline/cues.ts";
import { type Saying, sayingsOf } from "../pipeline/repeats.ts";
import { isUnsure, readsRightToLeft, scriptRuns } from "../pipeline/text.ts";
import type { Word } from "../pipeline/types.ts";
import { currentTime, onTick, playback, usePlayback } from "../state/playback.ts";
import { createStore, useStore } from "../state/store.ts";
import { useQuranFont } from "../state/cues.ts";
import { HAFS_FONT, QURAN_FONT, writtenIn } from "../style/fonts.ts";
import { useT } from "./i18n.ts";

/** Ranges of words the search found; `current` is the one that is being looked at. */
export interface Found {
  ranges: { from: number; to: number }[];
  current: number;
}

/**
 * A piece of the transcript. Every word knows its index, so that clicks and selections can find it; one that is shown for
 * several also knows where they end.
 */
export function Words({ words, from, found, numbers }: { words: Word[]; from: number; found?: Found; /** Of verses, each after the word at its place. */ numbers?: { word: number; text: string }[] }) {
  const m = useT();
  const font = useQuranFont();
  const quran = font === QURAN_FONT ? "quran" : font === HAFS_FONT ? "quran-uthmani" : "quran-indopak";
  const mark = (i: number, end: number) => {
    const at = found?.ranges.findIndex((r) => end > r.from && i < r.to) ?? -1;
    return at < 0 ? undefined : at === found?.current ? "bg-kumo-brand/45" : "bg-kumo-brand/20";
  };
  let index = from;
  return scriptRuns(words).map((run, r) => {
    const spans = run.words.map((w, k) => {
      const i = index++;
      if (w.written === "") return null;
      let count = 1;
      while (run.words[k + count]?.written === "") count++;
      const end = i + count;
      const number = numbers?.find(({ word }) => word >= i && word < end);
      const isVerse = w.quran !== undefined && run.arabic;
      const unsure = run.words.slice(k, k + count).some(isUnsure);
      return (
        <Fragment key={i}>
          {k > 0 && " "}
          <span
            data-i={i}
            data-end={count > 1 ? end : undefined}
            title={unsure ? m.unsureWordTitle : undefined}
            className={cn(
              "rounded-xs data-on:bg-kumo-brand/25",
              isVerse && quran,
              unsure && "underline decoration-kumo-warning decoration-dotted decoration-from-font underline-offset-4",
              mark(i, end),
            )}
          >
            {isVerse ? writtenIn(font, w.written ?? w.text) : w.text}
          </span>
          {number && <span className={quran}> {writtenIn(font, number.text)}</span>}
        </Fragment>
      );
    });
    return (
      <span key={index}>
        {r > 0 && " "}
        {run.arabic ? (
          <span lang="ar" dir="rtl" className="arabic">
            {spans}
          </span>
        ) : (
          spans
        )}
      </span>
    );
  });
}

export const directionOf = (words: Word[]) => (readsRightToLeft(words) ? "rtl" : "ltr");

/** Whether two pieces of the transcript would look the same. */
export const sameWords = (a: Word[], b: Word[]) => a.length === b.length && a.every((w, i) => w === b[i]);

/** The part of the search that lies in words[from..to), if any. */
export function foundIn(found: Found | null, from: number, to: number): Found | undefined {
  if (!found) return undefined;
  const ranges = found.ranges.filter((r) => r.from < to && r.to > from);
  return ranges.length ? { ranges, current: ranges.indexOf(found.ranges[found.current]) } : undefined;
}

export const sameFound = (a?: Found, b?: Found) =>
  a === b || (a !== undefined && b !== undefined && a.current === b.current && a.ranges.length === b.ranges.length && a.ranges.every((r, i) => r === b.ranges[i]));

// The text follows the player until somebody scrolls it.
const following = createStore({ on: true });
export const follow = () => following.set({ on: true });
const unfollow = () => {
  if (playback.get().playing) following.set({ on: false });
};
export const useLeftBehind = () => {
  const on = useStore(following, (s) => s.on);
  return usePlayback((s) => s.playing) && !on;
};

/** The word that was started last, or -1. */
function wordAt(said: Saying[], time: number): number {
  let [low, high] = [0, said.length];
  while (low < high) {
    const mid = (low + high) >> 1;
    if (said[mid].start <= time) low = mid + 1;
    else high = mid;
  }
  return said[low - 1]?.index ?? -1;
}

/** Marks the word being spoken in a list of `Words`, and keeps it in view while playing. */
export function useSpokenWord(list: RefObject<HTMLElement | null>, words: Word[]) {
  const said = useMemo(() => sayingsOf(words), [words]);
  useEffect(() => {
    const root = list.current;
    if (!root) return;
    let last = -1;
    let element: Element | null = null;
    const update = () => {
      const at = hostOf(words, wordAt(said, currentTime()));
      if (at === last && element?.isConnected) return;
      last = at;
      element?.removeAttribute("data-on");
      element = root.querySelector(`[data-i="${at}"]`);
      element?.setAttribute("data-on", "");
      if (element && playback.get().playing && following.get().on) reveal(root, element);
    };
    for (const old of root.querySelectorAll("[data-on]")) old.removeAttribute("data-on");
    update();
    const stop = onTick(update);
    const caughtUp = following.subscribe(() => {
      if (following.get().on && element) reveal(root, element);
    });
    root.addEventListener("wheel", unfollow, { passive: true });
    root.addEventListener("touchmove", unfollow, { passive: true });
    return () => {
      stop();
      caughtUp();
      root.removeEventListener("wheel", unfollow);
      root.removeEventListener("touchmove", unfollow);
    };
  });
}

/** Scrolls a list so that something in it is comfortably in view. */
export function reveal(list: HTMLElement, element: Element) {
  const [box, own] = [list.getBoundingClientRect(), element.getBoundingClientRect()];
  if (own.top > box.top + 24 && own.bottom < box.top + box.height * 0.72) return;
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  list.scrollBy({ top: own.top - box.top - box.height * 0.3, behavior: calm ? "auto" : "smooth" });
}
