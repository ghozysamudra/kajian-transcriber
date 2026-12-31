import { useSyncExternalStore } from "react";
import { createStore, useStore } from "./store.ts";

// Where the player is. It changes with every frame while playing, so components pick what they need from it with
// useTime and only render when that changes.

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
/** Where playing started. */
let since = 0;
let frame = 0;
/** Keeps playing across a swap of the underlying audio source (e.g. raw MP3 -> indexed MP4/WAV). */
let resume = false;
const ticks = new Set<() => void>();

function tick() {
  if (media) now = media.currentTime;
  for (const listener of ticks) listener();
}

function loop() {
  tick();
  frame = requestAnimationFrame(loop);
}

/** Whether the video that is playing should be heard, but is not. Every browser has its own way to tell. */
function isSilent(): boolean {
  if (!(media instanceof HTMLVideoElement)) return false;
  const { mozHasAudio, audioTracks, webkitAudioDecodedByteCount: decoded } = media as HTMLVideoElement & {
    mozHasAudio?: boolean;
    audioTracks?: { length: number };
    webkitAudioDecodedByteCount?: number;
  };
  return mozHasAudio === false || audioTracks?.length === 0 || (decoded === 0 && !media.paused && media.currentTime - since > 0.4);
}

const keepInStep = () => {
  if (sound && media && Math.abs(sound.currentTime - media.currentTime) > 0.12) sound.currentTime = media.currentTime;
};

const syncLoaded = () => {
  if (!media) return;
  const { rate, muted, silent } = playback.get();
  media.playbackRate = rate;
  media.muted = muted || silent;
  if (Number.isFinite(media.duration)) now = Math.min(now, media.duration);
  media.currentTime = now;
  if (resume) {
    resume = false;
    void media.play().catch(() => playback.set({ playing: false }));
  }
};

const events: Record<string, () => void> = {
  play: () => {
    since = media?.currentTime ?? 0;
    keepInStep();
    void sound?.play().catch(() => {});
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
    if (sound) keepInStep();
    else if (!playback.get().silent && isSilent()) {
      playback.set({ silent: true });
      if (media) media.muted = true;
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
  if (!sound) return;
  const { playing, rate, muted } = playback.get();
  sound.playbackRate = rate;
  sound.muted = muted;
  sound.currentTime = now;
  if (playing) void sound.play().catch(() => {});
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
  if (media) {
    if (Number.isFinite(media.duration)) now = Math.min(now, media.duration);
    media.currentTime = now;
    if (play) void media.play().catch(() => {});
  }
  for (const listener of ticks) listener();
}

export function togglePlay() {
  if (!media) return;
  if (media.paused) void media.play().catch(() => {});
  else media.pause();
}

export function setRate(rate: number) {
  playback.set({ rate });
  for (const element of [media, sound]) if (element) element.playbackRate = rate;
}

export function setMuted(muted: boolean) {
  playback.set({ muted });
  if (media) media.muted = muted || playback.get().silent;
  if (sound) sound.muted = muted;
}

export function onTick(listener: () => void) {
  ticks.add(listener);
  return () => {
    ticks.delete(listener);
  };
}

/** Something that depends on the time of the player; renders only when it changes. */
export function useTime<S extends string | number | boolean>(select: (time: number) => S): S {
  return useSyncExternalStore(onTick, () => select(now));
}

export const usePlayback = <S>(select: (state: ReturnType<typeof playback.get>) => S) => useStore(playback, select);
