import { beforeEach, describe, expect, test, vi } from "vitest";
import { attach, attachSound, clearFailed, currentTime, mediaDuration, playback, preservePlayback, resetPlayback, seek, setMuted, setRate, togglePlay } from "./playback.ts";

class FakeMedia extends EventTarget {
  currentTime = 0;
  duration = 2880;
  playbackRate = 1;
  muted = false;
  paused = true;
  readyState = 0;
  error: { code: number } | null = null;
  play = vi.fn(async () => {
    this.paused = false;
    this.dispatchEvent(new Event("play"));
  });
  pause = vi.fn(() => {
    this.paused = true;
    this.dispatchEvent(new Event("pause"));
  });
}

beforeEach(() => {
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("cancelAnimationFrame", () => {});
  attach(null);
  resetPlayback();
});

describe("playback across source swaps", () => {
  test("preserves position, rate, mute and playing state when replacing the audio source", async () => {
    const first = new FakeMedia();
    attach(first as unknown as HTMLMediaElement);
    setRate(2);
    setMuted(true);
    seek(1462);
    await first.play();
    expect(playback.get().playing).toBe(true);
    expect(mediaDuration()).toBe(2880);

    preservePlayback();
    attach(null);
    // Unmounting the old element during a swap must not drop the playing state.
    expect(playback.get().playing).toBe(true);

    const second = new FakeMedia();
    attach(second as unknown as HTMLMediaElement);
    second.readyState = 1;
    second.dispatchEvent(new Event("loadedmetadata"));

    expect(second.currentTime).toBe(1462);
    expect(second.playbackRate).toBe(2);
    expect(second.muted).toBe(true);
    expect(second.play).toHaveBeenCalledTimes(1);
    expect(currentTime()).toBe(1462);
  });

  test("clears failed state when a working source replaces an unplayable one", () => {
    const broken = new FakeMedia();
    attach(broken as unknown as HTMLMediaElement);
    broken.error = { code: 4 };
    broken.dispatchEvent(new Event("error"));
    expect(playback.get().failed).toBe(true);

    clearFailed();
    expect(playback.get().failed).toBe(false);
  });
});

describe("a video whose sound the browser cannot play", () => {
  /** As in Safari: it lists the tracks of a file, but not at once. */
  class SafariVideo extends FakeMedia {
    audioTracks: unknown[] = [];
    at(time: number) {
      this.currentTime = time;
      this.dispatchEvent(new Event("timeupdate"));
    }
  }
  const open = () => {
    vi.stubGlobal("HTMLVideoElement", SafariVideo);
    const video = new SafariVideo();
    attach(video as unknown as HTMLMediaElement);
    video.dispatchEvent(new Event("loadedmetadata"));
    return video;
  };
  const addSound = () => {
    const sound = new FakeMedia();
    attachSound(sound as unknown as HTMLMediaElement);
    return sound;
  };
  beforeEach(() => {
    attachSound(null);
    setMuted(false);
  });

  test("is not one that Safari has not listed the tracks of yet", async () => {
    const video = open();
    video.at(0);
    expect(playback.get().silent).toBe(false);
    await video.play();
    video.at(0.3);
    video.audioTracks = [{}];
    for (const time of [0.6, 2, 5]) video.at(time);
    expect(playback.get().silent).toBe(false);
    expect(video.muted).toBe(false);
  });

  test("gets the sound of the app, and is muted as soon as that plays", async () => {
    const video = open();
    togglePlay();
    video.at(2);
    expect(playback.get().silent).toBe(true);
    expect(video.muted).toBe(false);
    const sound = addSound();
    await vi.waitFor(() => expect(video.muted).toBe(true));
    expect(sound.paused).toBe(false);

    setMuted(true);
    expect(sound.muted).toBe(true);
    setMuted(false);
    expect([video.muted, sound.muted]).toEqual([true, false]);
  });

  test("keeps its own if the browser refuses to start the other", async () => {
    const video = open();
    togglePlay();
    video.at(2);
    const sound = new FakeMedia();
    sound.play.mockRejectedValue(new DOMException("A click is needed", "NotAllowedError"));
    attachSound(sound as unknown as HTMLMediaElement);
    await Promise.resolve();
    expect(sound.play).toHaveBeenCalled();
    expect(video.muted).toBe(false);
  });

  test("gets its own back when it turns out to have one", async () => {
    const video = open();
    togglePlay();
    video.at(2);
    const sound = addSound();
    await vi.waitFor(() => expect(video.muted).toBe(true));
    video.audioTracks = [{}];
    video.at(2.3);
    expect(playback.get().silent).toBe(false);
    expect([video.muted, sound.paused]).toEqual([false, true]);
  });

  test("is followed without a jump at every small difference", async () => {
    const video = open();
    togglePlay();
    video.at(2);
    const sound = addSound();
    await vi.waitFor(() => expect(video.muted).toBe(true));
    sound.currentTime = 2.1;
    video.at(2.25);
    expect(sound.currentTime).toBe(2.1);
    video.at(3);
    expect(sound.currentTime).toBe(3);
  });
});
