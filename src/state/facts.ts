import type { Facts } from "../pipeline/ayahs.ts";
import { createStore } from "./store.ts";

/** What was looked up about the verses in transcripts, by the surah and the verse, as "2:183". */
export const facts = createStore<{ ayahs: ReadonlyMap<string, Facts> }>({ ayahs: new Map() });
