import { currentTime, onStart, onTick, playback } from "./playback.ts";

// Videos that were added to a recording play along with it.

export interface Part {
  /** Where the video is at a time of the player; null while it isn't seen. */
  positionAt: (time: number) => number | null;
  /** How long it is, if it starts again when it's over (s). */
  loop?: number;
  /** From 0 to 1. */
  volume: number;
}

/** How far a video may be from where it belongs while it plays. Every jump is seen, so one that only repeats has more (s). */
const SLACK = { once: 0.2, loop: 0.75 };

/** Keeps a video in step with the player, until the function that it returns is called. */
export function accompany(video: HTMLVideoElement, { positionAt, loop, volume }: Part): () => void {
  /** Without a click, the browser plays it only if it can't be heard. */
  let isMute = false;
  const play = () =>
    void video.play().catch((error: unknown) => {
      if (isMute || !(error instanceof DOMException) || error.name !== "NotAllowedError") return;
      isMute = true;
      step();
    });

  const step = (isStart = false) => {
    const { playing, rate, muted } = playback.get();
    const at = positionAt(currentTime());
    if (isStart) isMute = false;
    video.muted = muted || isMute || volume === 0;
    video.volume = volume;
    if (video.playbackRate !== rate) video.playbackRate = rate;
    if (at === null) {
      // Safari only lets it be heard later if it was started in a click before.
      if (isStart) void video.play().catch(() => {});
      if (!video.paused) video.pause();
      return;
    }
    const off = Math.abs(video.currentTime - at);
    if (!playing && !isStart) {
      if (!video.paused) video.pause();
      if (off > 0.01 && !video.seeking) video.currentTime = at;
      return;
    }
    const isApart = Math.min(off, loop ? Math.abs(loop - off) : off) > (loop ? SLACK.loop : SLACK.once);
    if (!video.seeking && (isApart || (video.paused && off > 0.05))) video.currentTime = at;
    if (video.paused) play();
  };

  const follow = () => step();
  const stops = [onTick(follow), playback.subscribe(follow), onStart(() => step(true))];
  const events = ["loadedmetadata", "seeked"] as const;
  for (const name of events) video.addEventListener(name, follow);
  step();
  return () => {
    for (const stop of stops) stop();
    for (const name of events) video.removeEventListener(name, follow);
  };
}
