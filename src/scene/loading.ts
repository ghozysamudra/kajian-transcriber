import type { Stretch } from "../pipeline/types.ts";

// Browsers can have only a few videos open at a time, and a timeline can have any number: each is loaded a while before it's
// seen, and let go when it's over.

/** A video on the timeline: when it's seen, and whether it can be heard too. */
export interface Coming extends Stretch {
  id: string;
  isHeard: boolean;
}

/** So long before it's seen a video is loaded, and so long after that it's still there (s). */
const AHEAD = 10;
const BEHIND = 2;
/** At most so many are loaded ahead. */
const MOST = 4;

/**
 * The videos that have to be there at this time. Those that are heard are there sooner, as many as are loaded ahead: Safari
 * only lets a video be heard that was there when somebody pressed play.
 */
export function loadedAt(videos: readonly Coming[], time: number): string[] {
  const coming = videos.filter(({ start }) => start > time).sort((a, b) => a.start - b.start);
  const ahead = [coming.filter(({ start }) => start <= time + AHEAD), coming.filter(({ isHeard }) => isHeard)].flatMap((some) => some.slice(0, MOST));
  return videos.filter((video) => ahead.includes(video) || (video.start <= time && video.end > time - BEHIND)).map(({ id }) => id);
}
