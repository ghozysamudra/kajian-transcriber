import { createStore, useStore } from "../state/store.ts";

export type Mode = "light" | "dark";
const KEY = "kajian-mode";
const system = matchMedia("(prefers-color-scheme: dark)");

function saved(): Mode | null {
  try {
    const mode = localStorage.getItem(KEY);
    return mode === "light" || mode === "dark" ? mode : null;
  } catch {
    return null;
  }
}

const theme = createStore<{ mode: Mode }>({ mode: saved() ?? (system.matches ? "dark" : "light") });

function apply(mode: Mode) {
  theme.set({ mode });
  document.documentElement.dataset.mode = mode;
}

apply(theme.get().mode);
system.addEventListener("change", () => {
  if (!saved()) apply(system.matches ? "dark" : "light");
});

export const useMode = () => useStore(theme, (s) => s.mode);

export function setMode(mode: Mode) {
  apply(mode);
  try {
    localStorage.setItem(KEY, mode);
  } catch {
    // then it lasts as long as the page
  }
}
