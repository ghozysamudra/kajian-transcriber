import { beforeEach, describe, expect, test, vi } from "vitest";
import { attach, clearFailed, currentTime, mediaDuration, playback, preservePlayback, resetPlayback, seek, setMuted, setRate } from "./playback.ts";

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
