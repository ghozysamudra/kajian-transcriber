import { Button, type ButtonProps, createKumoToastManager, Switch, Tooltip } from "@cloudflare/kumo";
import { MoonIcon, SunIcon, TranslateIcon } from "@phosphor-icons/react";
import { type ReactNode, type Ref, useSyncExternalStore } from "react";
import { undo } from "../state/session.ts";
import { setLocale, t, useLocale, useT } from "./i18n.ts";
import { setMode, useMode } from "./theme.ts";

/** Short messages at the edge of the screen, also from outside of components. */
export const toasts = createKumoToastManager();

export function showError(title: string, error: unknown) {
  toasts.add({ variant: "error", title, description: error instanceof Error ? error.message : String(error) });
}

/** Says what was done, with a button to undo it. */
export const undoable = (title: string) => toasts.add({ title, actions: [{ children: t().undo, size: "sm", variant: "secondary", onClick: undo }] });

/** Copies text and says so. */
export async function copyText(text: string, done: string) {
  const m = t();
  try {
    if (!navigator.clipboard) throw new Error(m.clipboardHttpsError);
    await navigator.clipboard.writeText(text);
    toasts.add({ title: done });
  } catch (error) {
    showError(m.copyFailedTitle, error);
  }
}

/** A button that is only an icon: its name shows as a tooltip. */
export function IconButton({ label, ...props }: Omit<ButtonProps, "children" | "aria-label" | "shape"> & { label: string; ref?: Ref<HTMLButtonElement> }) {
  return <Tooltip content={label} render={<Button shape="square" variant="ghost" aria-label={label} {...(props as object)} />} />;
}

export function ModeButton() {
  const dark = useMode() === "dark";
  const m = useT();
  return <IconButton label={dark ? m.lightMode : m.darkMode} icon={dark ? SunIcon : MoonIcon} onClick={() => setMode(dark ? "light" : "dark")} />;
}

export function LocaleButton() {
  const locale = useLocale();
  const m = useT();
  return (
    <Tooltip
      content={m.switchLocaleLabel}
      render={
        <Button
          size="sm"
          variant="ghost"
          icon={TranslateIcon}
          aria-label={m.switchLocaleLabel}
          onClick={() => setLocale(locale === "id" ? "en" : "id")}
        >
          {m.localeShort}
        </Button>
      }
    />
  );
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

/** 754 → "13 mnt" / "13 min", 4000 → "1 jam 7 mnt" / "1 h 7 min" */
export function minutes(seconds: number): string {
  return t().formatDuration(seconds);
}
