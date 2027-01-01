import { useSyncExternalStore } from "react";
import { type Clip, fromFile, secondsOf, toFile } from "../pipeline/clips.ts";
import { createStore, useStore } from "./store.ts";

// Where the player is. It changes with every frame while playing, so components pick what they need from it with
// useTime and only render when that changes. Its time is that of what comes out: parts that were cut away are skipped.

export const playback = createStore({
  playing: false,
  rate: 1,
  muted: false,
  /** The browser cannot play the file; the app then plays the sound it decoded itself. */
  failed: false,
  /** The browser shows the picture but does not know the format of the sound; the app adds the sound. */
  silent: false,
});

let media: HTMLMediaElement | null = null;
/** The sound that is added to a silent video. */
let sound: HTMLMediaElement | null = null;
let now = 0;
/** The parts of the file that are played; none: all of it. */
let clips: readonly Clip[] | undefined;
/** Where playing started. */
let since = 0;
let frame = 0;
/** Keeps playing across a swap of the underlying audio source (e.g. raw MP3 -> indexed MP4/WAV). */
let resume = false;
const ticks = new Set<() => void>();
const starts = new Set<() => void>();

/** What is heard: the player itself, and the sound that is added to it. */
export const players = () => [media, sound].filter((element) => element !== null);

const inFile = (time: number) => (clips ? toFile(clips, time) : time);

/** How long it plays; undefined while that isn't known. */
function length(): number | undefined {
  if (clips) return secondsOf(clips);
  return media && Number.isFinite(media.duration) ? media.duration : undefined;
}

/** Goes on with the next part where one is over, and stops after the last one. */
function skip(element: HTMLMediaElement) {
  if (!clips || element.paused || element.seeking) return;
  const time = element.currentTime;
  const next = clips.find(({ end }) => end > time + 0.01);
  if (!next) element.pause();
  else if (next.start > time + 0.02) element.currentTime = next.start;
}

function tick() {
  if (media) {
    skip(media);
    now = clips ? fromFile(clips, media.currentTime) : media.currentTime;
  }
  for (const listener of ticks) listener();
}

/** Plays only these parts of the file. The player stays where it is, or goes where that was cut away. */
export function playOnly(next: readonly Clip[] | undefined) {
  if (next === clips) return;
  const at = media ? media.currentTime : inFile(now);
  clips = next;
  now = clips ? fromFile(clips, at) : at;
  const to = inFile(now);
  if (media && Math.abs(media.currentTime - to) > 0.02) media.currentTime = to;
  for (const listener of ticks) listener();
}

function loop() {
  tick();
  frame = requestAnimationFrame(loop);
}

/** Whether the browser plays the sound of the video; undefined while it is not certain. Every browser has its own way to tell. */
function isHeard(): boolean | undefined {
  if (!(media instanceof HTMLVideoElement)) return true;
  const { mozHasAudio, audioTracks, webkitAudioDecodedByteCount: decoded } = media as HTMLVideoElement & {
    mozHasAudio?: boolean;
    audioTracks?: { length: number };
    webkitAudioDecodedByteCount?: number;
  };
  if (mozHasAudio !== undefined) return mozHasAudio;
  if (decoded || audioTracks?.length) return true;
  const played = media.paused ? 0 : media.currentTime - since;
  // Safari only fills its list of tracks some time after it knows the rest about a file: an empty one means nothing yet.
  return (decoded === 0 && played > 0.4) || (audioTracks && played > 1.5) ? false : undefined;
}

/** Puts the added sound where the video is, unless it is nearly there. */
function keepInStep(within = 0.02) {
  if (sound && media && Math.abs(sound.currentTime - media.currentTime) > within) sound.currentTime = media.currentTime;
}

/** The video is muted only while the added sound really plays. */
function mute() {
  const { muted, silent } = playback.get();
  if (media) media.muted = muted || (silent && sound !== null && !sound.paused);
  if (sound) sound.muted = muted;
}

/** Starts the added sound. Safari can refuse that outside of a click. */
async function playSound() {
  if (!sound || !media || media.paused || !playback.get().silent) return;
  keepInStep();
  await sound.play().catch(() => {});
  mute();
}

const syncLoaded = () => {
  if (!media) return;
  media.playbackRate = playback.get().rate;
  mute();
  now = Math.min(now, length() ?? now);
  media.currentTime = inFile(now);
  if (resume) {
    resume = false;
    void media.play().catch(() => playback.set({ playing: false }));
  }
};

const events: Record<string, () => void> = {
  play: () => {
    since = media?.currentTime ?? 0;
    void playSound();
    playback.set({ playing: true });
    cancelAnimationFrame(frame);
    loop();
  },
  pause: () => {
    sound?.pause();
    playback.set({ playing: false });
    cancelAnimationFrame(frame);
    tick();
  },
  seeking: () => {
    since = media?.currentTime ?? 0;
    keepInStep();
    tick();
  },
  seeked: () => {
    since = media?.currentTime ?? 0;
    keepInStep();
    tick();
  },
  timeupdate: () => {
    tick();
    const heard = isHeard();
    if (heard === playback.get().silent) {
      playback.set({ silent: !heard });
      if (heard) sound?.pause();
      mute();
    } else if (!sound?.seeking) {
      // Every jump is heard, so small differences are left alone.
      keepInStep(0.2);
    }
  },
  loadedmetadata: syncLoaded,
  error: () => {
    resume = false;
    if (media?.error) playback.set({ failed: true, playing: false });
  },
};

/** For the ref of the player's media element. */
export function attach(element: HTMLMediaElement | null) {
  if (media) for (const [name, handler] of Object.entries(events)) media.removeEventListener(name, handler);
  cancelAnimationFrame(frame);
  media = element;
  if (media) {
    for (const [name, handler] of Object.entries(events)) media.addEventListener(name, handler);
    if (media.readyState >= 1) syncLoaded();
  } else if (!resume) {
    playback.set({ playing: false });
  }
}

/** For the ref of the element that adds the sound to a silent video. */
export function attachSound(element: HTMLMediaElement | null) {
  sound = element;
  if (sound) {
    sound.playbackRate = playback.get().rate;
    sound.currentTime = inFile(now);
  }
  mute();
  void playSound();
}

export function preservePlayback() {
  resume = playback.get().playing;
}

export function clearFailed() {
  if (playback.get().failed) playback.set({ failed: false });
}

export function mediaDuration() {
  return media?.duration ?? Number.NaN;
}

export function resetPlayback() {
  now = 0;
  resume = false;
  playback.set({ playing: false, failed: false, silent: false });
}

export const currentTime = () => now;

export function seek(time: number, play = false) {
  now = Math.max(0, time);
  now = Math.min(now, length() ?? now);
  if (media) {
    media.currentTime = inFile(now);
    if (play) start(media);
  }
  for (const listener of ticks) listener();
}

/** Plays the video, and in the same click the sound that is added to it. */
function start(element: HTMLMediaElement) {
  // At the end of the file it starts again by itself, but the last part may end before.
  if (clips && now >= secondsOf(clips) - 0.02) element.currentTime = clips[0].start;
  void element.play().catch(tick);
  void playSound();
  for (const listener of starts) listener();
}

export function togglePlay() {
  if (!media) return;
  if (media.paused) start(media);
  else media.pause();
}

export function setRate(rate: number) {
  playback.set({ rate });
  for (const element of [media, sound]) if (element) element.playbackRate = rate;
}

export function setMuted(muted: boolean) {
  playback.set({ muted });
  mute();
}

export function onTick(listener: () => void) {
  ticks.add(listener);
  return () => {
    ticks.delete(listener);
  };
}

/** Calls this in the very click that starts the player: some browsers let other sound start only then. */
export function onStart(listener: () => void) {
  starts.add(listener);
  return () => {
    starts.delete(listener);
  };
}

/** Something that depends on the time of the player; renders only when it changes. */
export function useTime<S extends string | number | boolean>(select: (time: number) => S): S {
  return useSyncExternalStore(onTick, () => select(now));
}

export const usePlayback = <S>(select: (state: ReturnType<typeof playback.get>) => S) => useStore(playback, select);
