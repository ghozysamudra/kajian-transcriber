import { answerOf, type Effect, type EffectKind, levelsOf } from "../media/effect.ts";
import { onStart, playback, players } from "./playback.ts";

// A recitation with an effect, as it's heard in the player. The browser does the work: what the player says goes through a hall,
// which answers to it. A player that was led into one can't get out again, and is silent while the hall is closed. So it's only
// led there for an effect, and once the hall is known to be open. Until then, and if that fails, it sounds as it always did.

interface Hall {
  context: AudioContext;
  /** Where players come in, with sound for two ears. */
  entry: GainNode;
  voice: GainNode;
  /** Where all that is heard goes out. */
  exit: GainNode;
  /** What answers now. */
  room: { kind: EffectKind; walls: ConvolverNode; level: GainNode } | null;
  answers: Map<EffectKind, AudioBuffer>;
  inside: WeakSet<HTMLMediaElement>;
}

/** How fast something gets louder or softer. At once, it would click (s). */
const GLIDE = 0.02;
/** A room that nothing is heard of any more is taken away after this time (ms). */
const GONE = 500;
/** Every answer is over this long after the last word. A hall that is open for nothing keeps a computer awake (ms). */
const REST = 8000;

let effect: Effect | null = null;
let hall: Hall | null = null;
let rest: ReturnType<typeof setTimeout> | undefined;

function build(): Hall {
  const context = new AudioContext();
  const entry = new GainNode(context, { channelCount: 2, channelCountMode: "explicit" });
  const voice = new GainNode(context);
  const exit = new GainNode(context);
  entry.connect(voice).connect(exit).connect(context.destination);
  // An iPhone with its switch on silent still plays videos, but not this, unless it's told that this is the same.
  const { audioSession } = navigator as Navigator & { audioSession?: { type: string } };
  if (audioSession) audioSession.type = "playback";
  return { context, entry, voice, exit, room: null, answers: new Map(), inside: new WeakSet() };
}

/** What a room answers. It takes a moment to work that out, so it's kept. */
function answerIn({ context, answers }: Hall, kind: Exclude<EffectKind, "none">): AudioBuffer {
  const known = answers.get(kind);
  if (known) return known;
  const ears = answerOf(kind, context.sampleRate);
  const buffer = new AudioBuffer({ numberOfChannels: ears.length, length: ears[0].length, sampleRate: context.sampleRate });
  for (const [i, ear] of ears.entries()) buffer.copyToChannel(ear, i);
  answers.set(kind, buffer);
  return buffer;
}

/** Makes the hall sound like this. From one room to another, one fades out while the other fades in. */
function furnish(hall: Hall, effect: Effect) {
  const { context, entry, voice, exit } = hall;
  const turn = ({ gain }: GainNode, to: number) => gain.setTargetAtTime(to, context.currentTime, GLIDE);
  const { kind } = effect;
  if (hall.room && hall.room.kind !== kind) {
    const { walls, level } = hall.room;
    hall.room = null;
    turn(level, 0);
    setTimeout(() => {
      entry.disconnect(walls);
      level.disconnect();
    }, GONE);
  }
  if (!hall.room && kind !== "none") {
    const walls = new ConvolverNode(context, { buffer: answerIn(hall, kind), disableNormalization: true, channelCount: 1, channelCountMode: "explicit" });
    const level = new GainNode(context, { gain: 0 });
    entry.connect(walls).connect(level).connect(exit);
    hall.room = { kind, walls, level };
  }
  const levels = levelsOf(effect);
  turn(voice, levels.voice);
  if (hall.room) turn(hall.room.level, levels.answer);
  turn(exit, playback.get().muted ? 0 : 1);
}

/** Opens the hall, if there is an effect or the player is in there already, and leads the player in. */
async function enter() {
  if (!effect || (effect.kind === "none" && !hall)) return;
  hall ??= build();
  const { context, entry, inside } = hall;
  furnish(hall, effect);
  await context.resume();
  if (context.state !== "running") return;
  for (const player of players()) {
    if (inside.has(player)) continue;
    context.createMediaElementSource(player).connect(entry);
    inside.add(player);
  }
}

const open = () => void enter().catch(() => {});

function follow() {
  const { playing } = playback.get();
  clearTimeout(rest);
  if (playing || hall) open();
  if (hall && !playing) rest = setTimeout(() => void hall?.context.suspend().catch(() => {}), REST);
}

playback.subscribe(follow);
// Some browsers only open it in a click.
onStart(open);

/** How the player sounds from now on; null: there is nothing to play. */
export function soundLike(next: Effect | null) {
  if (next === effect) return;
  const isChosen = effect !== null && next !== null;
  effect = next;
  if (isChosen) {
    // Also while nothing plays: this is a click, and when the player starts, it's already in there.
    open();
    follow();
  } else if (!next) {
    clearTimeout(rest);
    void hall?.context.close().catch(() => {});
    hall = null;
  }
}
