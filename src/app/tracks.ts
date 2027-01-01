import { activeTrackOf, secondTrackOf, useActiveTrack, useSecondTrack } from "../state/cues.ts";
import type { Project, TrackId } from "../state/library.ts";
import { type Messages, t, useT } from "./i18n.ts";

/** What a track is called. */
export const trackName = (track: TrackId, m: Messages) => (track === "original" ? m.trackOriginal : m.langs[track]);

/** Which texts will be in a file, unless that is only what was said. */
export function useExportedTracks(): string | null {
  const [active, second] = [useActiveTrack(), useSecondTrack()];
  const m = useT();
  if (second) return m.exportingBoth(trackName(active, m), trackName(second, m));
  return active === "original" ? null : m.exportingTrackNote(m.translatedTrackBadge(m.langs[active]));
}

/** What stands between the name of a file and what kind it is: the language of a translation, or that there are two. */
export function suffixOf(project: Project): string {
  const track = activeTrackOf(project);
  return secondTrackOf(project) ? `.${t().bilingualFile}` : track === "original" ? "" : `.${track}`;
}
