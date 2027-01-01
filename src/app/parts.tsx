import { Button, type ButtonProps, cn, createKumoToastManager, Slider, Switch, Tooltip } from "@cloudflare/kumo";
import { MoonIcon, SunIcon, TranslateIcon } from "@phosphor-icons/react";
import { type ReactNode, type Ref, useSyncExternalStore } from "react";
import { session, undoFrom } from "../state/session.ts";
import { setLocale, t, useLocale, useT } from "./i18n.ts";
import { setMode, useMode } from "./theme.ts";

/** Short messages at the edge of the screen, also from outside of components. */
export const toasts = createKumoToastManager();

export function showError(title: string, error: unknown) {
  toasts.add({ variant: "error", title, description: error instanceof Error ? error.message : String(error) });
}

/** The button of a message about the last step. It undoes that one, also if others were made in the meantime: these go with it. */
export function undoButton() {
  const step = session.get().past.at(-1);
  return { children: t().undo, size: "sm", variant: "secondary", onClick: () => undoFrom(step) } as const;
}

/** Says what was done, with a button to undo it. */
export const undoable = (title: string) => toasts.add({ title, actions: [undoButton()] });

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
        <h3 className="min-w-0 truncate font-medium">{title}</h3>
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

export const percent = { style: "percent", maximumFractionDigits: 0 } as const;

export function Range({ label, onChange, ...props }: { label: string; value: number; min: number; max: number; step: number; onChange: (value: number) => void; format?: Intl.NumberFormatOptions }) {
  const m = useT();
  return <Slider size="sm" label={label} locale={m.langTag} getAriaLabel={() => label} onValueChange={onChange} largeStep={props.step * 10} {...props} />;
}

export function ColorRow({ label, value, onChange }: { label: string; value: string; onChange: (color: string) => void }) {
  return (
    <Row label={label}>
      <label className="flex h-6.5 w-40 cursor-pointer items-center gap-2 rounded-md bg-kumo-control px-1 text-xs ring ring-kumo-line outline-kumo-focus has-focus-visible:outline-2">
        <input type="color" aria-label={label} value={value} className="size-4.5 cursor-pointer appearance-none rounded-sm border-0 bg-transparent p-0 outline-none swatch" onChange={(e) => onChange(e.target.value)} />
        <span className="uppercase tabular-nums">{value}</span>
      </label>
    </Row>
  );
}

/** -1: left or top, 0: in the middle, 1: right or bottom. */
export type Side = -1 | 0 | 1;
const SIDES = [
  { side: -1, column: "left", row: "Top" },
  { side: 0, column: "center", row: "Middle" },
  { side: 1, column: "right", row: "Bottom" },
] as const;

/** Nine places in the frame to put something. */
export function PlaceGrid({ isOn, onPick }: { isOn: (column: Side, row: Side) => boolean; onPick: (column: Side, row: Side) => void }) {
  const m = useT();
  return (
    <div className="grid shrink-0 grid-cols-3 gap-px overflow-hidden rounded-md bg-kumo-line ring ring-kumo-line">
      {SIDES.flatMap(({ side: y, row }) =>
        SIDES.map(({ side: x, column }) => {
          const on = isOn(x, y);
          return (
            <button
              key={row + column}
              type="button"
              aria-label={`${m.posRows[row]} ${m.posCols[column]}`}
              aria-pressed={on}
              className="grid h-7 w-10 cursor-pointer place-items-center bg-kumo-base outline-kumo-focus hover:bg-kumo-tint focus-visible:z-1 focus-visible:outline-2"
              onClick={() => onPick(x, y)}
            >
              <span className={cn("h-1 w-4 rounded-full bg-kumo-line", on && "bg-kumo-brand")} />
            </button>
          );
        }),
      )}
    </div>
  );
}

export const megabytes = (bytes: number) => `${Math.max(1, Math.round(bytes / 1e6))} MB`;

/** 754 → "13 mnt" / "13 min", 4000 → "1 jam 7 mnt" / "1 h 7 min" */
export function minutes(seconds: number): string {
  return t().formatDuration(seconds);
}
