import { createStore, useStore } from "../state/store.ts";
import { type SettingId, t } from "./i18n.ts";

// What people made of the settings panel: which settings are their favorites, and which sections are open.

const KEY = "kajian-favorites";
const FOLDS_KEY = "kajian-sections";

/** What is changed for nearly every video. Those that a recording has no use for, like the verses' translation, don't show. */
export const USUAL: readonly SettingId[] = ["presets", "font", "size", "color", "place", "amount", "lines", "ayahs", "meaning", "bilingual", "effect", "shape"];

function saved<T>(key: string, read: (value: unknown) => T | null): T | null {
  try {
    return read(JSON.parse(localStorage.getItem(key) ?? "null"));
  } catch {
    return null;
  }
}

function keep(key: string, value: unknown) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // private windows may refuse; then it lasts as long as the page
  }
}

/** Those that are settings of this version. */
export const favoritesIn = (value: unknown): SettingId[] | null => (Array.isArray(value) ? value.filter((id): id is SettingId => typeof id === "string" && Object.hasOwn(t().settingWords, id)) : null);
const foldsIn = (value: unknown) => (value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, boolean>) : null);

export const favorites = createStore<{ ids: readonly SettingId[] }>({ ids: saved(KEY, favoritesIn) ?? USUAL });
export const useIsFavorite = (id: SettingId) => useStore(favorites, (s) => s.ids.includes(id));

export function toggleFavorite(id: SettingId) {
  const { ids } = favorites.get();
  const next = ids.includes(id) ? ids.filter((other) => other !== id) : [...ids, id];
  favorites.set({ ids: next });
  keep(KEY, next);
}

export function resetFavorites() {
  favorites.set({ ids: USUAL });
  keep(KEY, null);
}

/** The sections that were opened (true) or closed (false) by hand. */
const folds = createStore<{ open: Record<string, boolean> }>({ open: saved(FOLDS_KEY, foldsIn) ?? {} });
export const useIsOpen = (section: string, usually: boolean) => useStore(folds, (s) => s.open[section] ?? usually);

export function setOpen(section: string, isOpen: boolean) {
  const open = { ...folds.get().open, [section]: isOpen };
  folds.set({ open });
  keep(FOLDS_KEY, open);
}
