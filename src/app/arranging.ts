import { outputDimensions } from "../export/draw.ts";
import { AddError, readImage, readVideo } from "../media/added.ts";
import { SHORTEST } from "../scene/bars.ts";
import { dragged, placedAt } from "../scene/drag.ts";
import { LETTERING, titleOf } from "../scene/lettering.ts";
import { type Layer, rectOf } from "../scene/scene.ts";
import { inFile, type Target, trackOf } from "../scene/tracks.ts";
import type { Project } from "../state/library.ts";
import { addLayer, copyLayer, removeLayer, replaceFile, setLayer, splitLayerAt } from "../state/layers.ts";
import { currentTime } from "../state/playback.ts";
import { framePicture, layersOf, ratioOf, RECORDING, timingOf } from "../state/scene.ts";
import { session, useSession } from "../state/session.ts";
import { useStore } from "../state/store.ts";
import { arranged, BACKDROP, choose, textSizes, write } from "./arranged.ts";
import { t } from "./i18n.ts";
import { showError, toasts, undoable } from "./parts.tsx";

// Adding, replacing and removing what is on the picture, and saying how it went.

type Read = Pick<Layer, "kind" | "name" | "width" | "height" | "duration"> & { blob: Blob; sound?: boolean; clear?: boolean };

/** Something that plays. If it's only sound, that is what reading it as a video tells. */
const plays = (file: File) => /^(video|audio)\//.test(file.type) || /\.(mp4|m4v|mov|mkv|webm|mp3|m4a|aac|wav|ogg|opus|flac)$/i.test(file.name);

async function read(file: File, kind: "image" | "video"): Promise<Read> {
  const name = file.name.replace(/\.[^.]+$/, "") || file.name;
  if (kind === "video") return { kind, name, ...(await readVideo(file)) };
  const { moved, ...image } = await readImage(file);
  if (moved) toasts.add({ title: t().addStillTitle, description: t().addStillDesc });
  return { kind, name, ...image };
}

/** Reads a file and uses it, unless the project is closed in the meantime. */
async function withFile(file: File, kind: "image" | "video", use: (read: Read) => Promise<unknown>) {
  const id = session.get().project?.id;
  const count = (by: number) => arranged.set({ reading: arranged.get().reading + by });
  count(1);
  try {
    const found = await read(file, kind);
    if (!id || session.get().project?.id !== id) return;
    await use(found).catch(() => showError(t().addNotKeptTitle(file.name), t().addNotKeptDesc));
  } catch (error) {
    showError(t().addFailed(file.name), error instanceof AddError ? t().addProblems[error.reason] : error);
  } finally {
    count(-1);
  }
}

/** So large is something new at most, next to the frame. */
const USUAL = 0.4;
/** What is added next isn't right in front of it (%). */
const APART = 4;

/** Where something new goes: behind sound alone it covers the frame, otherwise it's in the middle and no larger than it is. */
function placeOf({ width, height, clear }: Read, project: Project): Pick<Layer, "x" | "y" | "scale" | "fill"> {
  const layers = layersOf(project).filter(({ shade, text }) => !shade && !text);
  if (layers.length === 0 && !clear) return { x: 50, y: 50, scale: 1, fill: true };
  const frame = outputDimensions(framePicture(project), project.shape, "1080p");
  let at = 50;
  while (at < 90 && layers.some(({ x, y, scale }) => x === at && y === at && scale <= USUAL)) at += APART;
  return { x: at, y: at, scale: Math.min(USUAL, Math.max(width / frame.width, height / frame.height)) };
}

/** For this long a dropped image is seen on the timeline (s). */
const DROPPED = 5;

/** Puts images and videos on the picture, each in front of the last, or at `spot` on the timeline. */
export async function addFiles(chosen: readonly File[], spot?: { time: number; target: Target }) {
  let at = spot?.time;
  let target = spot?.target;
  for (const file of chosen) {
    await withFile(file, plays(file) ? "video" : "image", async (found) => {
      const { project } = session.get();
      if (!project) return;
      const { blob, sound, clear: _, ...layer } = found;
      const place = placeOf(found, project);
      // Videos are there to be seen; the recording is what is heard, unless somebody wants more.
      const playing = layer.kind === "video" && { loop: true, ...(sound && { volume: 0 }) };
      const timing = timingOf(project);
      let times: Pick<Layer, "start" | "end"> | undefined;
      if (at !== undefined && timing.length > SHORTEST) {
        const start = Math.max(0, Math.min(timing.length - SHORTEST, at));
        const end = Math.min(timing.length, start + Math.max(SHORTEST, layer.duration ?? DROPPED));
        times = { start: inFile(timing, start), end: inFile(timing, end) };
        at = end;
      }
      const added = addLayer({ ...layer, ...place, ...times, opacity: 1, radius: 0, ...playing }, blob, target);
      if (added) {
        choose(added.id);
        if (target) {
          const placed = session.get().project?.layers?.find(({ id }) => id === added.id);
          if (placed) target = { track: trackOf(placed) };
        }
      }
      await added?.kept;
    });
  }
}

/** Puts a shade in front of all layers, dark where the subtitles are. */
export function addShade() {
  const { project } = session.get();
  if (!project) return;
  const { y } = project.style;
  const from = y > 60 ? "bottom" : y < 40 ? "top" : "middle";
  // Verses with their translation can take up most of the picture.
  const reach = project.words.some(({ quran }) => quran) ? 1 : 0.6;
  const added = addLayer({ kind: "shade", name: "", shade: { from, color: "#000000", reach }, width: 1, height: 1, x: 50, y: 50, scale: 1, opacity: 0.8, radius: 0 });
  if (added) choose(added.id);
}

/** From one new text to the next (%), and so near to each other they would be in the same place. */
const BELOW = 14;

/** Puts a text on the picture, in the fonts of the subtitles and where these aren't, and goes on to what it says. */
export function addText() {
  const { project } = session.get();
  if (!project) return;
  const { font, arabicFont, arabicScale, color, box, y: below } = project.style;
  const text = { ...LETTERING, content: t().newText, font, arabicFont, arabicScale, color: box ? LETTERING.color : color };
  const layer = { kind: "text", name: "", text, width: 0, height: text.size * text.lineHeight, x: 50, y: 50, scale: 1, opacity: 1, radius: 0 } as const;
  const side = below < 35 ? 1 : -1;
  const taken = layersOf(project).filter((other) => other.text);
  let { y } = placedAt({ ...layer, id: "" }, frameOf(project), 0, side);
  while (Math.abs(y - 50) > BELOW && taken.some((other) => Math.abs(other.y - y) < BELOW / 2)) y -= side * BELOW;
  const added = addLayer({ ...layer, y });
  if (added) write(added.id);
}

const frameOf = (project: Project) => ({ width: ratioOf(project), height: 1 });

const chosenIn = (project: Project | null, chosen = arranged.get().chosen) => (project ? layersOf(project).find(({ id }) => id === chosen) : undefined);

/** The layer that is chosen, if it's one that was added. Only while layers are arranged: otherwise, nothing is. */
export function useChosenLayer(isArranging: boolean): Layer | undefined {
  const chosen = useStore(arranged, (s) => s.chosen);
  return useSession(({ project }) => (isArranging && chosen !== RECORDING ? chosenIn(project, chosen) : undefined));
}

/** Splits the chosen layer where the player is, and goes on with what comes after that; false: nothing is chosen that could be. */
export function splitChosen(): boolean {
  const layer = chosenIn(session.get().project);
  if (!layer || layer.id === RECORDING) return false;
  const second = splitLayerAt(layer.id, currentTime());
  if (second) choose(second);
  else toasts.add({ title: t().splitNowhere });
  return true;
}

/** Puts another one like the chosen layer on the picture; false: nothing is chosen that could be. */
export function copyChosen(): boolean {
  const { project } = session.get();
  const layer = chosenIn(project);
  if (!project || !layer || layer.id === RECORDING) return false;
  const copy = copyLayer(layer.id, layer.shade || layer.fill ? {} : besides(layer, project));
  if (copy) choose(copy);
  return true;
}

/** Where a copy of a layer goes: a text below it, or above it at the lower edge, and everything else a little to the side. */
function besides(layer: Layer, project: Project): Pick<Layer, "x" | "y"> {
  const frame = frameOf(project);
  const there = { ...layer, ...textSizes.get()[layer.id] };
  const { y, height } = rectOf(there, frame);
  const isLast = y + 2 * height > frame.height;
  const { guides: _, ...place } = layer.text ? dragged(there, frame, 0, isLast ? -height : height) : dragged(there, frame, APART / 100, APART / 100);
  return place;
}

/** Gives a layer another file, in the same place. */
export const replaceWith = (layer: Layer, file: File) =>
  withFile(file, layer.kind === "video" ? "video" : "image", ({ blob, name, width, height, duration, sound }) =>
    replaceFile(layer.id, { name, width, height, duration, volume: sound ? (layer.volume ?? 0) : undefined }, blob),
  );

/** What a layer is called; a text by what it says. */
export const nameOf = (layer: Layer) => (layer.id === RECORDING ? t().layerRecording : layer.shade ? t().layerShade : layer.text ? titleOf(layer.text) || t().emptyText : layer.name);

/** Removes the chosen layer; false: nothing is chosen that could be. */
export function removeChosen(): boolean {
  const layer = chosenIn(session.get().project);
  if (!layer) return false;
  const m = t();
  if (layer.id === RECORDING) {
    const hide = { children: m.layerHideInstead, size: "sm", variant: "secondary", onClick: () => setLayer(RECORDING, { hidden: true }) } as const;
    toasts.add({ title: m.layerStays, actions: layer.hidden ? undefined : [hide] });
    return true;
  }
  removeLayer(layer.id);
  choose(BACKDROP);
  undoable(m.layerRemoved(nameOf(layer)));
  return true;
}
