import { type Clip, cutFrom, fromFile, joined, peaksIn, recut, secondsOf, startsOf } from "../pipeline/clips.ts";
import type { Lang, Stretch, Word } from "../pipeline/types.ts";
import type { CutAway, Project } from "./library.ts";

// Where a project is cut, and what depends on it. Its words have the times of what comes out. Those of the file are
// `duration`, `heard`, `peaks`, `clips` and `cutAway`.

export const clipsOf = ({ clips, duration }: Pick<Project, "clips" | "duration">): Clip[] => clips ?? [{ start: 0, end: duration }];

/** How long it is, and how much of that is transcribed. */
export const lengthOf = ({ clips, duration }: Pick<Project, "clips" | "duration">) => (clips ? secondsOf(clips) : duration);
export const heardOf = ({ clips, heard }: Pick<Project, "clips" | "heard">) => (clips ? fromFile(clips, heard) : heard);

let last: { peaks?: Uint8Array; clips?: Clip[]; cut: Uint8Array<ArrayBuffer> } = { cut: new Uint8Array(0) };

/** How loud it is; worked out once for all who ask. */
export function peaksOf({ peaks, clips }: Pick<Project, "peaks" | "clips">): Uint8Array<ArrayBuffer> {
  if (!clips) return peaks;
  if (last.peaks !== peaks || last.clips !== clips) last = { peaks, clips, cut: peaksIn(peaks, clips) };
  return last.cut;
}

/** What was cut away. */
export const cutPartsOf = (project: Pick<Project, "clips" | "duration">): Stretch[] => cutFrom(clipsOf(project), project.duration);

/** The file is as long as it says only once it's read: what goes on to its end still does. */
export function withDuration({ clips, duration: old }: Pick<Project, "clips" | "duration">, duration: number): Pick<Project, "clips" | "duration"> {
  const end = clips?.at(-1);
  if (!clips || !end || !old || (end.end !== old && end.end <= duration)) return { clips, duration };
  return { clips: [...clips.slice(0, -1), { start: end.start, end: duration }], duration };
}

/** All that depends on where a project is cut. */
export type CutState = Pick<Project, "clips" | "cutAway" | "words" | "heard" | "langs" | "murottal" | "translations" | "leftAsHeard">;
export const cutStateOf = ({ clips, cutAway, words, heard, langs, murottal, translations, leftAsHeard }: Project): CutState => ({
  clips,
  cutAway,
  words,
  heard,
  langs,
  murottal,
  translations,
  leftAsHeard,
});

const isSame = (a: Stretch[], b: Stretch[]) => a.length === b.length && a.every(({ start, end }, i) => start === b[i].start && end === b[i].end);

/** The project cut in another way: words that were cut away are kept for when their part comes back. */
export function cutAnew(project: Project, clips: Clip[]): Partial<Project> {
  const before = clipsOf(project);
  const isWhole = clips.length === 1 && clips[0].start === 0 && clips[0].end === project.duration;
  const next = isWhole ? undefined : clips;
  if (isSame(joined(before), joined(clips))) return { clips: next };

  const { murottal, translations, leftAsHeard, cutAway } = project;
  const turn = (words: Word[], away: Word[] = []) => recut({ words, away }, before, clips);
  const own = turn(project.words, cutAway?.words);
  const heard = murottal && turn(murottal.heard, cutAway?.heard);
  const tracks = Object.entries(translations ?? {}).map(([lang, track]) => [lang as Lang, track, turn(track.words, cutAway?.translations?.[lang as Lang])] as const);
  const away: CutAway = {
    words: own.away,
    ...(heard && { heard: heard.away }),
    ...(tracks.length > 0 && { translations: Object.fromEntries(tracks.map(([lang, , cut]) => [lang, cut.away])) }),
  };
  return {
    clips: next,
    words: own.words,
    cutAway: next && away,
    ...(murottal && heard && { murottal: { ...murottal, heard: heard.words } }),
    ...(translations && { translations: Object.fromEntries(tracks.map(([lang, track, cut]) => [lang, { ...track, words: cut.words }])) }),
    ...(leftAsHeard && { leftAsHeard: leftAsHeard.flatMap((part) => movedPart(part, before, clips)) }),
  };
}

/** Where a part of the recording is after it's cut in another way, if it's still there. */
function movedPart([start, end]: [number, number], before: Clip[], after: Clip[]): [number, number][] {
  const mark: Word = { text: "", lang: "id", conf: 0, start, end };
  return recut({ words: [mark], away: [] }, before, after).words.map((w) => [w.start, w.end]);
}

/** Words that were just heard, which have the times of the file, as they are in what comes out. */
export const placed = ({ clips }: Pick<Project, "clips">, words: Word[]) => (clips ? recut({ words: [], away: words }, undefined, clips) : { words, away: [] });

/** All words with the times of the file, also those that were cut away. */
export const inFile = ({ clips, cutAway, words }: Project): Word[] => (clips ? recut({ words, away: cutAway?.words ?? [] }, clips).words : words);

/** When the part with this number is heard. */
export function partAt(project: Pick<Project, "clips" | "duration">, part: number): Stretch {
  const clips = clipsOf(project);
  const start = startsOf(clips)[part];
  return { start, end: start + clips[part].end - clips[part].start };
}
