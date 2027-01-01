import { createStore } from "../state/store.ts";

/** What is behind all layers can be chosen like them. */
export const BACKDROP = "background";

export const arranged = createStore<{
  /** The layer whose settings are shown, and that can be dragged on the picture. */
  chosen: string;
  /** The text that somebody is about to write: its field is opened, and gets the cursor. */
  writing: string | null;
  /** How many files are being read that are to be layers. */
  reading: number;
}>({ chosen: BACKDROP, writing: null, reading: 0 });

export const choose = (chosen: string) => arranged.set({ chosen, writing: null });
export const write = (id: string) => arranged.set({ chosen: id, writing: id });

/**
 * How large each text is on the picture, in percent of its shorter side, by the name of its layer. That follows from what it
 * says and how it looks, so it's nothing to keep.
 */
export const textSizes = createStore<Record<string, { width: number; height: number }>>({});
