import { SHORTEST } from "../scene/bars.ts";
import { shifted } from "../scene/rows.ts";
import type { Layer } from "../scene/scene.ts";
import { inFile, slid, splitLayer, type Target, trackOf, tracksOf, withLayer, withTrackAt } from "../scene/tracks.ts";
import { keepFile } from "./files.ts";
import { layersOf, RECORDING, timingOf } from "./scene.ts";
import { newId, revise, session } from "./session.ts";

// Changes to the layers on the picture. Each is a step to undo.

const all = () => {
  const { project } = session.get();
  return project ? layersOf(project) : [];
};

/** What goes in front of what: shades make text easier to read, so they are between that and the pictures. */
const RANKS: Record<Layer["kind"], number> = { recording: 0, image: 0, video: 0, shade: 1, text: 2 };

/**
 * Puts a layer in front of the others, except for those that are to be in front of all of its kind, or on the track that is
 * said. `kept` fails when the file can't be kept; the layer is there all the same.
 */
export function addLayer(layer: Omit<Layer, "id" | "file">, blob?: Blob, target?: Target): { id: string; kept: Promise<void> } | undefined {
  const { project } = session.get();
  if (!project) return;
  const added: Layer = { ...layer, id: newId(), ...(blob && { file: newId() }) };
  // The file first: a layer without one would seem to have lost it.
  const kept = blob ? keepFile(project.id, added.file as string, blob) : Promise.resolve();
  const behind = tracksOf(all()).findLast(({ layers }) => layers.some(({ kind }) => RANKS[kind] <= RANKS[layer.kind]));
  revise({ layers: withLayer(all(), added, target ?? { above: behind?.id ?? null }, timingOf(project), newId()) });
  return { id: added.id, kept };
}

/** With any of these, a layer is seen at other times, when something else on its track may be seen too. */
const TIMES: readonly (keyof Layer)[] = ["start", "end", "from", "duration", "loop"];

/** Changes a layer. With a key, this goes on with the last change, see `revise`. */
export function setLayer(id: string, part: Partial<Layer>, key?: string, pause?: number) {
  const { project } = session.get();
  const layer = all().find((layer) => layer.id === id);
  if (!project || !layer) return;
  const next = { ...layer, ...part };
  const layers = TIMES.some((name) => name in part) ? withLayer(all(), next, { track: trackOf(layer) }, timingOf(project), newId()) : all().map((other) => (other === layer ? next : other));
  revise({ layers }, key && `${id} ${key}`, pause);
}

/** Puts another one like it on a track right in front of that of a layer. What both show is the same file. */
export function copyLayer(id: string, part: Partial<Layer>): string | undefined {
  const { project } = session.get();
  const layer = all().find((layer) => layer.id === id);
  if (!project || !layer || id === RECORDING) return;
  const copy: Layer = { ...layer, ...part, id: newId(), track: undefined };
  revise({ layers: withLayer(all(), copy, { above: trackOf(layer) }, timingOf(project), newId()) });
  return copy.id;
}

/** Splits a layer in two at a time of what comes out, and tells what the second one is called; none: it isn't seen on both sides of that. */
export function splitLayerAt(id: string, time: number): string | undefined {
  const { project } = session.get();
  const layer = all().find((layer) => layer.id === id);
  const second = newId();
  const layers = project && layer && id !== RECORDING ? splitLayer(all(), layer, time, timingOf(project), second) : null;
  if (!layers) return;
  revise({ layers });
  return second;
}

/** Gives a layer another file, in the same place. */
export async function replaceFile(id: string, part: Pick<Layer, "name" | "width" | "height" | "duration" | "volume">, blob: Blob) {
  const { project } = session.get();
  if (!project) return;
  const file = newId();
  const kept = keepFile(project.id, file, blob);
  const from = all().find((layer) => layer.id === id)?.from ?? 0;
  // A shorter video may be over before the place where the last one started.
  setLayer(id, { ...part, file, ...(from > (part.duration ?? 0) - SHORTEST && { from: undefined }) });
  await kept;
}

/** Puts the layers as they are while something is dragged on the timeline, which is one step to undo for each `key`. */
export const putLayers = (layers: Layer[] | undefined, key: string) => revise({ layers }, key, Infinity);

/** Moves a layer to later by this much (s), or to earlier, unless there is no room for that on its track. */
export function nudgeLayer(id: string, by: number) {
  const { project } = session.get();
  const layer = all().find((layer) => layer.id === id);
  if (!project || !layer) return;
  const [timing, fresh] = [timingOf(project), newId()];
  const layers = withLayer(all(), slid(all(), layer, 0, by, timing), { track: trackOf(layer) }, timing, fresh);
  if (layers.every(({ track }) => track !== fresh)) revise({ layers }, `${id} nudge`);
}

/** Puts a layer on the next track to the front (1) or to the back (-1), or on a new one between two. False: it's the last there already. */
export function shiftLayer(id: string, direction: 1 | -1): boolean {
  const { project } = session.get();
  const layer = all().find((layer) => layer.id === id);
  const layers = project && layer && id !== RECORDING ? shifted(all(), layer, direction, timingOf(project), newId()) : null;
  if (layers) revise({ layers }, `${id} shift`);
  return layers !== null;
}

/** Puts a track in another place among the others; 0 is at the back. */
export const moveTrack = (track: string, to: number) => revise({ layers: withTrackAt(all(), track, to) });

/** The picture of the recording can only be hidden. */
export function removeLayer(id: string) {
  if (id !== RECORDING) revise({ layers: all().filter((layer) => layer.id !== id) });
}

/** Says when a layer is seen, in times of what comes out; null: all the time. */
export function showBetween(id: string, times: { start?: number; end?: number } | null, key?: string, pause?: number) {
  const { project } = session.get();
  if (!project) return;
  const placed = (time: number) => inFile(timingOf(project), time);
  const part = times
    ? { ...(times.start !== undefined && { start: placed(times.start) }), ...(times.end !== undefined && { end: placed(times.end) }) }
    : { start: undefined, end: undefined };
  setLayer(id, part, key, pause);
}
