import { toFile } from "../pipeline/clips.ts";
import type { Layer } from "../scene/scene.ts";
import { keepFile } from "./files.ts";
import { layersOf, RECORDING } from "./scene.ts";
import { revise, session } from "./session.ts";

// Changes to the layers on the picture. Each is a step to undo.

const newId = () => crypto.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;

const all = () => {
  const { project } = session.get();
  return project ? layersOf(project) : [];
};

/** What goes in front of what: shades make text easier to read, so they are between that and the pictures. */
const RANKS: Record<Layer["kind"], number> = { recording: 0, image: 0, video: 0, shade: 1, text: 2 };

/**
 * Puts a layer in front of the others, except for those that are to be in front of all of its kind. `kept` fails when the
 * file can't be kept; the layer is there all the same.
 */
export function addLayer(layer: Omit<Layer, "id" | "file">, blob?: Blob): { id: string; kept: Promise<void> } | undefined {
  const { project } = session.get();
  if (!project) return;
  const added: Layer = { ...layer, id: newId(), ...(blob && { file: newId() }) };
  // The file first: a layer without one would seem to have lost it.
  const kept = blob ? keepFile(project.id, added.file as string, blob) : Promise.resolve();
  const layers = all();
  const at = layers.findLastIndex(({ kind }) => RANKS[kind] <= RANKS[layer.kind]) + 1;
  revise({ layers: [...layers.slice(0, at), added, ...layers.slice(at)] });
  return { id: added.id, kept };
}

/** Changes a layer. With a key, this goes on with the last change, see `revise`. */
export function setLayer(id: string, part: Partial<Layer>, key?: string, pause?: number) {
  revise({ layers: all().map((layer) => (layer.id === id ? { ...layer, ...part } : layer)) }, key && `${id} ${key}`, pause);
}

/** Puts another one like it right in front of a layer. What both show is the same file. */
export function copyLayer(id: string, part: Partial<Layer>): string | undefined {
  const layers = all();
  const at = layers.findIndex((layer) => layer.id === id);
  if (at < 0 || id === RECORDING) return;
  const copy: Layer = { ...layers[at], ...part, id: newId() };
  revise({ layers: [...layers.slice(0, at + 1), copy, ...layers.slice(at + 1)] });
  return copy.id;
}

/** Gives a layer another file, in the same place. */
export async function replaceFile(id: string, part: Pick<Layer, "name" | "width" | "height" | "duration" | "volume">, blob: Blob) {
  const { project } = session.get();
  if (!project) return;
  const file = newId();
  const kept = keepFile(project.id, file, blob);
  setLayer(id, { ...part, file });
  await kept;
}

/** Puts a layer in another place among the others; 0 is at the back. */
export function moveLayer(id: string, to: number) {
  const layers = all();
  const layer = layers.find((l) => l.id === id);
  const others = layers.filter((l) => l.id !== id);
  if (layer && layers.indexOf(layer) !== to) revise({ layers: [...others.slice(0, to), layer, ...others.slice(to)] });
}

/** The picture of the recording can only be hidden. */
export function removeLayer(id: string) {
  if (id !== RECORDING) revise({ layers: all().filter((layer) => layer.id !== id) });
}

/** Says when a layer is seen, in times of what comes out; null: all the time. */
export function showBetween(id: string, times: { start?: number; end?: number } | null, key?: string, pause?: number) {
  const { project } = session.get();
  if (!project) return;
  const { clips } = project;
  const inFile = (time: number) => Math.round((clips ? toFile(clips, time) : time) * 1000) / 1000;
  const part = times
    ? { ...(times.start !== undefined && { start: inFile(times.start) }), ...(times.end !== undefined && { end: inFile(times.end) }) }
    : { start: undefined, end: undefined };
  setLayer(id, part, key, pause);
}
