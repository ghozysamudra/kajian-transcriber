import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { type Effect, levelsOf, NO_EFFECT } from "../media/effect.ts";
import { soundLike } from "./hall.ts";
import { attach, attachSound, playback, resetPlayback, setMuted, togglePlay } from "./playback.ts";

class FakeMedia extends EventTarget {
  currentTime = 0;
  duration = 60;
  playbackRate = 1;
  muted = false;
  paused = true;
  readyState = 1;
  error = null;
  play = async () => {
    this.paused = false;
    this.dispatchEvent(new Event("play"));
  };
  pause = () => {
    this.paused = true;
    this.dispatchEvent(new Event("pause"));
  };
}

/** A part of the browser's sound. It's at once as loud as it's going to be. */
class FakeNode {
  to = new Set<FakeNode>();
  gain = { value: 1, setTargetAtTime: (value: number) => void (this.gain.value = value) };
  options: { gain?: number; buffer?: FakeBuffer };
  constructor(_context?: unknown, options: FakeNode["options"] = {}) {
    this.options = options;
    if (options.gain !== undefined) this.gain.value = options.gain;
  }
  connect(node: FakeNode) {
    this.to.add(node);
    return node;
  }
  disconnect(node?: FakeNode) {
    if (node) this.to.delete(node);
    else this.to.clear();
  }
}
class FakeConvolver extends FakeNode {}
class FakeBuffer {
  length: number;
  copyToChannel = vi.fn();
  constructor({ length }: { length: number }) {
    this.length = length;
  }
}

let contexts: FakeContext[];
/** Whether the browser lets sound start. */
let allows: boolean;
class FakeContext {
  state = "suspended";
  currentTime = 0;
  sampleRate = 8000;
  destination = new FakeNode();
  sources: [FakeMedia, FakeNode][] = [];
  constructor() {
    contexts.push(this);
  }
  resume = vi.fn(async () => {
    if (allows) this.state = "running";
  });
  suspend = vi.fn(async () => {
    this.state = "suspended";
  });
  close = vi.fn(async () => {
    this.state = "closed";
  });
  createMediaElementSource(player: FakeMedia) {
    if (this.state !== "running") throw new Error("It would be silent");
    const source = new FakeNode();
    this.sources.push([player, source]);
    return source;
  }
}

/** How loud what comes out of the player is, on its way through the rooms that answer (by how long that takes), and on its way past them. */
function ways({ sources, destination }: FakeContext) {
  const found: { room: number | null; level: number }[] = [];
  const follow = (node: FakeNode, level: number, room: number | null) => {
    if (node === destination) return void found.push({ room, level });
    const through = node instanceof FakeConvolver ? (node.options.buffer?.length ?? 0) : room;
    for (const next of node.to) follow(next, level * node.gain.value, through);
  };
  follow(sources[0][1], 1, null);
  return found.sort((a, b) => (a.room ?? 0) - (b.room ?? 0));
}
const settled = () => vi.advanceTimersByTimeAsync(0);
const studio: Effect = { kind: "studio", amount: 0.5 };
const { voice, answer } = levelsOf(studio);

let player: FakeMedia;
beforeEach(() => {
  vi.useFakeTimers();
  for (const [name, part] of Object.entries({ AudioContext: FakeContext, GainNode: FakeNode, ConvolverNode: FakeConvolver, AudioBuffer: FakeBuffer })) vi.stubGlobal(name, part);
  vi.stubGlobal("requestAnimationFrame", () => 1);
  vi.stubGlobal("cancelAnimationFrame", () => {});
  contexts = [];
  allows = true;
  player = new FakeMedia();
  attach(player as unknown as HTMLMediaElement);
});
afterEach(() => {
  soundLike(null);
  attach(null);
  attachSound(null);
  resetPlayback();
  setMuted(false);
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("a recitation with an effect", () => {
  test("is heard as it always was without one", async () => {
    soundLike(NO_EFFECT);
    togglePlay();
    await settled();
    togglePlay();
    soundLike({ ...NO_EFFECT, amount: 0.5 });
    await settled();
    expect(contexts).toEqual([]);
  });

  test("is answered from the moment it starts, which is when browsers allow that", async () => {
    soundLike(studio);
    await settled();
    expect(contexts).toEqual([]);
    togglePlay();
    await settled();
    expect(contexts).toHaveLength(1);
    expect(contexts[0].sources.map(([from]) => from)).toEqual([player]);
    expect(ways(contexts[0])).toEqual([{ room: null, level: voice }, { room: expect.any(Number), level: answer }]);

    // A player can be led in there only once.
    togglePlay();
    togglePlay();
    await settled();
    expect(contexts[0].sources).toHaveLength(1);
  });

  test("keeps its own sound as long as the browser doesn't allow another", async () => {
    allows = false;
    soundLike(studio);
    togglePlay();
    await settled();
    expect(playback.get().playing).toBe(true);
    expect(contexts[0].sources).toEqual([]);
    allows = true;
    soundLike({ ...studio, amount: 0.6 });
    await settled();
    expect(contexts[0].sources).toHaveLength(1);
  });

  test("goes from one room to another, and out of it", async () => {
    soundLike(NO_EFFECT);
    togglePlay();
    await settled();
    soundLike(studio);
    await settled();
    const [{ room: first }] = ways(contexts[0]).slice(1);
    soundLike({ ...studio, kind: "mosque" });
    await settled();
    expect(ways(contexts[0])).toEqual([{ room: null, level: voice }, { room: first, level: 0 }, { room: expect.any(Number), level: answer }]);
    await vi.advanceTimersByTimeAsync(1000);
    expect(ways(contexts[0])).toHaveLength(2);
    soundLike({ ...studio, kind: "none" });
    await vi.advanceTimersByTimeAsync(1000);
    expect(ways(contexts[0])).toEqual([{ room: null, level: 1 }]);
  });

  test("is silent at once when it's muted, also what is still answered", async () => {
    soundLike(studio);
    togglePlay();
    setMuted(true);
    await settled();
    expect(ways(contexts[0]).map(({ level }) => level)).toEqual([0, 0]);
    setMuted(false);
    expect(ways(contexts[0]).map(({ level }) => level)).toEqual([voice, answer]);
  });

  test("is led there too if its sound is added by the app, or comes from another file later", async () => {
    soundLike(studio);
    togglePlay();
    await settled();
    const [added, next] = [new FakeMedia(), new FakeMedia()];
    attachSound(added as unknown as HTMLMediaElement);
    attach(next as unknown as HTMLMediaElement);
    await next.play();
    await settled();
    expect(contexts[0].sources.map(([from]) => from)).toEqual([player, next, added]);
  });

  test("lets the computer rest some time after the last word, until it goes on", async () => {
    soundLike(studio);
    togglePlay();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(contexts[0].state).toBe("running");
    togglePlay();
    await vi.advanceTimersByTimeAsync(5000);
    expect(contexts[0].state).toBe("running");
    await vi.advanceTimersByTimeAsync(5000);
    expect(contexts[0].state).toBe("suspended");
    togglePlay();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(contexts[0].state).toBe("running");
  });

  test("leaves nothing behind when it's closed", async () => {
    soundLike(studio);
    togglePlay();
    await settled();
    soundLike(null);
    await settled();
    expect(contexts[0].state).toBe("closed");
    await vi.advanceTimersByTimeAsync(60_000);
    expect(contexts[0].suspend).not.toHaveBeenCalled();
  });
});
