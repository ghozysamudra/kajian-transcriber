import { createStore, useStore } from "../state/store.ts";

// The dialogs that open from several places: a button, a menu, a key, or what the search found.

export type DialogName = "translate" | "video" | "again" | "shortcuts" | "install";

const dialogs = createStore<{ open: DialogName | null }>({ open: null });

export const openDialog = (open: DialogName) => dialogs.set({ open });
export const closeDialogs = () => dialogs.set({ open: null });

/** What a dialog needs to know of it. */
export const useDialog = (name: DialogName) => ({
  open: useStore(dialogs, (s) => s.open === name),
  onOpenChange: (open: boolean) => dialogs.set({ open: open ? name : null }),
});
