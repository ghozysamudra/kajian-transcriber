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

const THEME_COLORS: Record<Mode, string> = { dark: "#0f1012", light: "#ffffff" };

function syncThemeColor(mode: Mode) {
  if (typeof document === "undefined") return;
  const color = THEME_COLORS[mode];
  const tags = document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]');
  if (tags.length) {
    // Update the single active tag (or remove media queries once the user explicitly chooses a mode)
    // so installed PWA titlebars and mobile status bars match manual light/dark toggles.
    tags[0].removeAttribute("media");
    tags[0].content = color;
    for (let i = 1; i < tags.length; i++) tags[i].remove();
  }
}

function apply(mode: Mode) {
  theme.set({ mode });
  document.documentElement.dataset.mode = mode;
  syncThemeColor(mode);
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
