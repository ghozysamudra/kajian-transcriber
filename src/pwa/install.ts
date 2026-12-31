import { createStore, useStore } from "../state/store.ts";

/** Standard Chromium BeforeInstallPromptEvent interface (not in default lib.dom.d.ts). */
export interface BeforeInstallPromptEvent extends Event {
  readonly platforms: readonly string[];
  readonly userChoice: Promise<{ outcome: "accepted" | "dismissed"; platform: string }>;
  prompt(): Promise<void>;
}

export interface InstallState {
  /** True when the app is already running as an installed PWA (standalone / WCO / iOS home screen). */
  installed: boolean;
  /** True when the browser exposed a native `beforeinstallprompt` we can trigger on click. */
  canPrompt: boolean;
  /** True while the native install dialog is open. */
  installing: boolean;
}

export type InstallPlatform = "ios" | "macos-safari" | "other";

export function isStandaloneMode(): boolean {
  if (typeof window === "undefined") return false;
  const standaloneMedia =
    typeof window.matchMedia === "function" &&
    (window.matchMedia("(display-mode: standalone)").matches ||
      window.matchMedia("(display-mode: window-controls-overlay)").matches);
  const iosStandalone = (navigator as Navigator & { standalone?: boolean }).standalone === true;
  return standaloneMedia || iosStandalone;
}

/** Identifies which manual install guide to display when the browser does not fire `beforeinstallprompt`. */
export function detectInstallPlatform(ua = typeof navigator !== "undefined" ? navigator.userAgent : "", maxTouchPoints = typeof navigator !== "undefined" ? navigator.maxTouchPoints : 0): InstallPlatform {
  const isIos = /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/i.test(ua) && maxTouchPoints > 1);
  if (isIos) return "ios";
  const isSafari = /Safari/i.test(ua) && !/Chrome|Chromium|Edg|OPR|CriOS|FxiOS|Firefox/i.test(ua);
  if (isSafari && /Macintosh/i.test(ua)) return "macos-safari";
  return "other";
}

let deferredPrompt: BeforeInstallPromptEvent | null = null;

const store = createStore<InstallState>({
  installed: isStandaloneMode(),
  canPrompt: false,
  installing: false,
});

let initialized = false;

/** Captures `beforeinstallprompt` / `appinstalled` and registers the app-shell service worker. */
export function initPwa(): void {
  if (initialized || typeof window === "undefined") return;
  initialized = true;

  store.set({ installed: isStandaloneMode() });

  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    deferredPrompt = event as BeforeInstallPromptEvent;
    store.set({ canPrompt: true });
  });

  window.addEventListener("appinstalled", () => {
    deferredPrompt = null;
    store.set({ installed: true, canPrompt: false, installing: false });
  });

  if (typeof window.matchMedia === "function") {
    const media = window.matchMedia("(display-mode: standalone)");
    media.addEventListener?.("change", () => {
      if (isStandaloneMode()) {
        deferredPrompt = null;
        store.set({ installed: true, canPrompt: false, installing: false });
      }
    });
  }

  registerServiceWorker();
}

export function registerServiceWorker(): void {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  const base = import.meta.env.BASE_URL ?? "/";
  const register = () => {
    navigator.serviceWorker.register(`${base}sw.js`, { scope: base }).catch(() => {
      // Service worker registration can fail on non-HTTPS or restricted contexts; app still works normally.
    });
  };
  if (document.readyState === "complete") register();
  else window.addEventListener("load", register, { once: true });
}

export async function promptInstall(): Promise<"accepted" | "dismissed" | "unavailable"> {
  if (!deferredPrompt) return "unavailable";
  const promptEvent = deferredPrompt;
  deferredPrompt = null;
  store.set({ canPrompt: false, installing: true });
  try {
    await promptEvent.prompt();
    const { outcome } = await promptEvent.userChoice;
    store.set({ installing: false, installed: outcome === "accepted" || isStandaloneMode() });
    return outcome;
  } catch {
    store.set({ installing: false });
    return "dismissed";
  }
}

export const useInstallState = (): InstallState => useStore(store, (s) => s);

/** Test helper to reset internal state between unit tests. */
export function _resetInstallForTest(next?: Partial<InstallState>, prompt: BeforeInstallPromptEvent | null = null): void {
  deferredPrompt = prompt;
  store.set({ installed: false, canPrompt: Boolean(prompt), installing: false, ...next });
}
