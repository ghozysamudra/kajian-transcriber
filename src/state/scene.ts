import type { Frame } from "../export/ass.ts";
import type { Scene } from "../export/compose.ts";
import { PLAIN } from "../scene/background.ts";
import { titleOf } from "../scene/lettering.ts";
import { type Layer, rectOf, scaleOf, shownOf } from "../scene/scene.ts";
import type { Timing } from "../scene/tracks.ts";
import { lengthOf } from "./cut.ts";
import { files } from "./files.ts";
import type { FrameShape, Project } from "./library.ts";

// What a project has on its picture, see scene/scene.ts.

export const SHAPES: Record<FrameShape, [width: number, height: number]> = { "16:9": [16, 9], "9:16": [9, 16], "1:1": [1, 1] };
export const SHAPE_NAMES = (Object.keys(SHAPES) as FrameShape[]).map((shape) => [shape, shape] as const);

/** The picture of the recording, if the frame is as large; otherwise the frame has a shape that was chosen. */
export const framePicture = ({ picture, framed }: Pick<Project, "picture" | "framed">): Frame | undefined => (framed ? undefined : picture);

/** How wide the frame is next to its height. */
export function ratioOf(project: Pick<Project, "picture" | "framed" | "shape">): number {
  const picture = framePicture(project);
  const [width, height] = picture ? [picture.width, picture.height] : SHAPES[project.shape];
  return width / height;
}

/** What the picture of the recording is called among the layers. */
export const RECORDING = "recording";
const WHOLE = { id: RECORDING, kind: "recording", name: "", x: 50, y: 50, scale: 1, opacity: 1, radius: 0 } as const;

const NONE: Layer[] = [];
let last: { layers?: Layer[]; picture?: Frame; all: Layer[] } = { all: NONE };

/** The layers from the back to the front. That of the recording is always among them, if it has a picture. */
export function layersOf({ layers, picture }: Pick<Project, "layers" | "picture">): Layer[] {
  if (!picture) return layers ?? NONE;
  if (last.layers !== layers || last.picture !== picture) {
    const own = layers?.find(({ id }) => id === RECORDING);
    const recording: Layer = { ...WHOLE, ...own, ...picture };
    last = { layers, picture, all: own && layers ? layers.map((layer) => (layer === own ? recording : layer)) : [recording, ...(layers ?? NONE)] };
  }
  return last.all;
}

/** What the times of its layers depend on. */
export const timingOf = (project: Pick<Project, "clips" | "duration">): Timing => ({ clips: project.clips, length: lengthOf(project) });

/** When a layer of a project is seen, in times of what comes out. */
export const shownIn = (project: Pick<Project, "clips" | "duration">, layer: Layer) => shownOf(layer, project.clips, lengthOf(project));

/** Whether nothing behind a layer can be seen, as far as its place and its settings tell. */
function isCover(layer: Layer, frame: Frame): boolean {
  const { x, y, width, height } = rectOf(layer, frame);
  // A frame has even sides, and a picture may not.
  const slack = Math.min(frame.width, frame.height) / 200;
  const isWhole = x < slack && y < slack && x + width > frame.width - slack && y + height > frame.height - slack;
  return isWhole && !layer.hidden && layer.opacity === 1 && layer.radius === 0 && layer.start === undefined && layer.end === undefined;
}

/** Whether the picture of the recording leaves nothing of the background to be seen. */
export function isBackdropHidden(project: Project): boolean {
  const recording = layersOf(project).find(({ id }) => id === RECORDING);
  return recording !== undefined && isCover(recording, { width: ratioOf(project), height: 1 });
}

/** Whether there is more to see than the picture of the recording as it is, or for sound alone, than a dark frame. */
export function isComposed(project: Project): boolean {
  const layers = layersOf(project).filter(({ hidden }) => !hidden);
  const { picture, framed, background = PLAIN } = project;
  if (!picture) return layers.length > 0 || background.kind !== "solid" || background.color !== PLAIN.color;
  const [layer] = layers;
  return framed || layers.length !== 1 || layer.id !== RECORDING || !isCover(layer, picture) || scaleOf(layer, picture) > 1.001;
}

/** What is saved of a layer's file; none: it has one that isn't there any more. */
const blobOf = ({ file }: Layer) => (file ? files.get().loaded[file]?.blob : undefined);

/** Whether there is anything of a layer to be seen, at some time. */
const hasContent = (layer: Layer) => !layer.hidden && (layer.text ? titleOf(layer.text) !== "" : !layer.file || Boolean(blobOf(layer)));

/**
 * What is on the picture of the video that is saved; none: no more than the recording has by itself, which is faster to save.
 * Subtitles that come and go slowly need pictures in between too, as a recording can have few or none.
 */
export function sceneOf(project: Project): Scene | undefined {
  const { fadeIn, fadeOut } = project.style;
  if (!isComposed(project) && fadeIn + fadeOut === 0) return;
  const layers = layersOf(project).filter(hasContent);
  return { background: project.background ?? PLAIN, layers: layers.map((layer) => ({ ...layer, shown: shownIn(project, layer), blob: blobOf(layer) })) };
}
