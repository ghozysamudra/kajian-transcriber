import { clipAt, fromFile } from "../pipeline/clips.ts";
import type { Stretch } from "../pipeline/types.ts";
import { clipsOf, lengthOf, partAt } from "../state/cut.ts";
import { currentTime, seek } from "../state/playback.ts";
import { canCut, removePart, restorePart, session, splitHere } from "../state/session.ts";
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
