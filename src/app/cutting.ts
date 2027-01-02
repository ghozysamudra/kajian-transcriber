import { clipAt, fromFile, splitAt } from "../pipeline/clips.ts";
import type { Stretch } from "../pipeline/types.ts";
import { clipsOf, lengthOf, partAt } from "../state/cut.ts";
import { currentTime, seek } from "../state/playback.ts";
import { canCut, removePart, restorePart, session, splitHere, trimPart } from "../state/session.ts";
import { clock } from "../export/plain.ts";
import { t } from "./i18n.ts";
import { toasts, undoable } from "./parts.tsx";

// Cutting at the playhead: the part that is under it is the one that is changed.

/** The part that is played now. */
export function currentPart(): number {
  const { project } = session.get();
  return project ? clipAt(clipsOf(project), currentTime()) : 0;
}

export function splitNow() {
  if (canCut()) splitHere(currentTime());
}

/** Trims the start (-1) or end (1) of the current part to the playhead. */
export function trimCurrent(side: -1 | 1): boolean {
  const { project } = session.get();
  if (!project || !canCut()) return false;
  const time = currentTime();
  const clips = clipsOf(project);
  if (splitAt(clips, time) === null) return false;
  const part = clipAt(clips, time);
  const { start, end } = partAt(project, part);
  const by = side < 0 ? time - start : time - end;
  const before = project.clips;
  trimPart(part, side, by);
  const { project: shorter } = session.get();
  if (!shorter || shorter.clips === before) return false;
  seek(Math.min(side < 0 ? start : time, lengthOf(shorter)));
  undoable(side < 0 ? t().trimmedStart(clock(start), clock(time)) : t().trimmedEnd(clock(time), clock(end)));
  return true;
}

/** Cuts the part away. What comes after it is heard next. */
export function removeCurrent() {
  const { project } = session.get();
  if (!project || !canCut() || clipsOf(project).length < 2) return;
  const part = currentPart();
  const { start, end } = partAt(project, part);
  removePart(part);
  const { project: shorter } = session.get();
  seek(Math.min(start, shorter ? lengthOf(shorter) : start));
  undoable(t().partRemoved(clock(start), clock(end)));
}

/** Brings back something that was cut away, and goes there; without `part`, all of it. */
export function restore(part?: Stretch) {
  if (!canCut()) return;
  restorePart(part);
  const { project } = session.get();
  if (!project || !part) return;
  const start = fromFile(clipsOf(project), part.start);
  const end = start + part.end - part.start;
  seek(start);
  if (project.words.some((w) => w.end > start && w.start < end)) return;
  const m = t();
  toasts.add({ title: m.partIsEmptyTitle, description: m.partIsEmptyDesc });
}
