import { Button, type ButtonProps, createKumoToastManager, Switch, Tooltip } from "@cloudflare/kumo";
import { MoonIcon, SunIcon } from "@phosphor-icons/react";
import { type ReactNode, useSyncExternalStore } from "react";
import { setMode, useMode } from "./theme.ts";

/** Short messages at the edge of the screen, also from outside of components. */
export const toasts = createKumoToastManager();

export function showError(title: string, error: unknown) {
  toasts.add({ variant: "error", title, description: error instanceof Error ? error.message : String(error) });
}

/** Copies text and says so. */
export async function copyText(text: string, done: string) {
  try {
    if (!navigator.clipboard) throw new Error("Browsers only allow this on https pages.");
    await navigator.clipboard.writeText(text);
    toasts.add({ title: done });
  } catch (error) {
    showError("The text could not be copied", error);
  }
}

/** A button that is only an icon: its name shows as a tooltip. */
export function IconButton({ label, ...props }: Omit<ButtonProps, "children" | "aria-label" | "shape"> & { label: string }) {
  return <Tooltip content={label} render={<Button shape="square" variant="ghost" aria-label={label} {...(props as object)} />} />;
}

export function ModeButton() {
  const dark = useMode() === "dark";
  return <IconButton label={dark ? "Light mode" : "Dark mode"} icon={dark ? SunIcon : MoonIcon} onClick={() => setMode(dark ? "light" : "dark")} />;
}

export function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (listener) => {
      const list = matchMedia(query);
      list.addEventListener("change", listener);
      return () => list.removeEventListener("change", listener);
    },
    () => matchMedia(query).matches,
  );
}

/** A group of settings with a heading. */
export function Section({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-3 border-t border-kumo-hairline px-4 py-4 first:border-t-0">
      <div className="flex h-6 items-center justify-between gap-2">
        <h3 className="font-medium">{title}</h3>
        {action}
      </div>
      {children}
    </section>
  );
}

/** A label on the left, a control on the right. */
export function Row({ label, children }: { label: ReactNode; children: ReactNode }) {
  return (
    <div className="flex min-h-8 items-center justify-between gap-3">
      <span className="text-kumo-strong">{label}</span>
      {children}
    </div>
  );
}

export function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <Row label={label}>
      <Switch size="sm" aria-label={label} checked={checked} onCheckedChange={onChange} />
    </Row>
  );
}

export const megabytes = (bytes: number) => `${Math.max(1, Math.round(bytes / 1e6))} MB`;

/** 754 → "13 min", 4000 → "1 h 7 min" */
export function minutes(seconds: number): string {
  if (seconds < 50) return `${Math.max(5, Math.round(seconds / 5) * 5)} s`;
  const m = Math.max(1, Math.round(seconds / 60));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
}
