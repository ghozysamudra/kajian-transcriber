import { createStore } from "../state/store.ts";

/** What is behind all layers can be chosen like them. */
export const BACKDROP = "background";

export const arranged = createStore<{
  /** The layer whose settings are shown, and that can be dragged on the picture. */
  chosen: string;
  /** How many files are being read that are to be layers. */
  reading: number;
}>({ chosen: BACKDROP, reading: 0 });

export const choose = (chosen: string) => arranged.set({ chosen });
