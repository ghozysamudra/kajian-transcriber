import { Button, type ButtonProps, cn, createKumoToastManager, Switch, Tabs, Tooltip } from "@cloudflare/kumo";
import { type ReactNode, type Ref, useRef, useState, useSyncExternalStore } from "react";
import { session, undoFrom } from "../state/session.ts";
import { Marked } from "./find.tsx";
import { type SettingId, setLocale, t, useLocale, useT } from "./i18n.ts";
import { GlobeIcon, IconSwap, InfoIcon, MoonIcon, SunIcon } from "./icons.tsx";
import { Setting } from "./settings.tsx";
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

/** Keys that are pressed together. */
export const Keys = ({ children }: { children: readonly string[] }) => (
  <span className="inline-flex gap-0.5">
    {children.map((key) => (
      <kbd key={key} className="key">
        {key}
      </kbd>
    ))}
  </span>
);

interface IconButtonProps extends Omit<ButtonProps, "children" | "aria-label" | "shape"> {
  label: string;
  /** The keys that do the same. */
  keys?: readonly string[];
  ref?: Ref<HTMLButtonElement>;
}

/** A button that is only an icon: its name shows as a tooltip. */
export function IconButton({ label, keys, ...props }: IconButtonProps) {
  const content = keys ? (
    <span className="flex items-center gap-2">
      {label} <Keys>{keys}</Keys>
    </span>
  ) : (
    label
  );
  return <Tooltip content={content} render={<Button shape="square" variant="ghost" aria-label={label} {...(props as object)} />} />;
}

export function ModeButton() {
  const dark = useMode() === "dark";
  const m = useT();
  return <IconButton label={dark ? m.lightMode : m.darkMode} icon={<IconSwap swapped={dark} from={<MoonIcon />} to={<SunIcon />} />} onClick={() => setMode(dark ? "light" : "dark")} />;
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
          icon={GlobeIcon}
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

/** An info button that shows a brief explanation on hover, focus, or tap. */
export function InfoTip({ text, label }: { text: ReactNode; label: string }) {
  const [open, setOpen] = useState(false);
  const fromHover = useRef(false);
  return (
    <Tooltip
      open={open}
      onOpenChange={(next, details) => {
        fromHover.current = next && details.reason === "trigger-hover";
        setOpen(next);
      }}
      content={<span className="block max-w-64 text-sm font-normal text-pretty">{text}</span>}
      render={
        <button
          type="button"
          aria-label={label}
          aria-expanded={open}
          className="inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-full text-kumo-subtle outline-kumo-focus hover:text-kumo-default focus-visible:outline-2 pointer-coarse:size-7"
          onClick={(e) => {
            e.stopPropagation();
            if (fromHover.current) fromHover.current = false;
            else setOpen((was) => !was);
          }}
        />
      }
    >
      <InfoIcon size={14} />
    </Tooltip>
  );
}

interface Named {
  label: string;
  /** With it, this is a setting: it can be found, and be a favorite. */
  id?: SettingId;
  /** Other words for the setting, besides its name. */
  also?: string;
  /** Supplemental explanation shown in an info tooltip beside the label. */
  hint?: ReactNode;
}

/** A label on the left, a control on the right; or below it, where there isn't room for both. */
export function Row({ id, also, label, hint, hintLabel, children }: Omit<Named, "label"> & { label: ReactNode; hintLabel?: string; children: ReactNode }) {
  const m = useT();
  const title = hintLabel ?? (typeof label === "string" ? label : "");
  const row = (
    <div className="flex min-h-7 flex-wrap items-center gap-x-3 gap-y-1.5 pointer-coarse:min-h-9">
      <span className="flex min-w-0 flex-[1_1_4.5rem] items-start gap-1 text-kumo-strong">
        <span className="min-w-0">{typeof label === "string" ? <Marked>{label}</Marked> : label}</span>
        {hint && (
          <span className="flex h-lh shrink-0 items-center">
            <InfoTip text={hint} label={m.moreInfo(title)} />
          </span>
        )}
      </span>
      {children}
    </div>
  );
  return id && typeof label === "string" ? (
    <Setting id={id} label={label} also={also}>
      {row}
    </Setting>
  ) : (
    row
  );
}

export function Toggle({ checked, onChange, ...named }: Named & { checked: boolean; onChange: (checked: boolean) => void }) {
  return (
    <Row {...named}>
      <Switch size="sm" aria-label={named.label} checked={checked} onCheckedChange={onChange} />
    </Row>
  );
}

interface SegmentsProps<T extends string> {
  label: string;
  /** With a third one, the second is an icon, and that is its name. */
  options: readonly (readonly [value: T, shown: ReactNode, name?: string])[];
  value: T;
  onChange: (value: T) => void;
  /** It has a line for itself: each takes the same share of it. */
  isAlone?: boolean;
}

/** One out of a few. */
export function Segments<T extends string>({ label, options, value, onChange, isAlone = false }: SegmentsProps<T>) {
  const isTouched = useMedia("(pointer: coarse)");
  const m = useT();
  return (
    <Tabs
      // In another language, they are as wide as their new names only if they start anew.
      key={m.langTag}
      size={isTouched ? "base" : "sm"}
      aria-label={label}
      listClassName={isAlone ? "w-full" : undefined}
      tabs={options.map(([value, shown, name]) => ({ value, label: name ? <IconName name={name}>{shown}</IconName> : shown, className: isAlone ? "flex-1 justify-center" : undefined }))}
      value={value}
      onValueChange={(value) => onChange(value as T)}
    />
  );
}

const IconName = ({ name, children }: { name: string; children: ReactNode }) => (
  <Tooltip content={name} render={<span />}>
    {children}
    <span className="sr-only">{name}</span>
  </Tooltip>
);

export const percent = { style: "percent", maximumFractionDigits: 0 } as const;

/** Lists and colors are as high as number fields where they are for fingers. */
export const FOR_FINGERS = "pointer-coarse:h-9 pointer-coarse:text-sm";

export function ColorRow({ value, onChange, ...named }: Named & { value: string; onChange: (color: string) => void }) {
  return (
    <Row {...named}>
      <label className={cn("flex h-6.5 w-40 cursor-pointer items-center gap-2 rounded-md bg-kumo-control px-1 text-xs ring ring-kumo-line outline-kumo-focus has-focus-visible:outline-2", FOR_FINGERS)}>
        <input type="color" aria-label={named.label} value={value} className="size-4.5 cursor-pointer appearance-none rounded-sm border-0 bg-transparent p-0 outline-none swatch pointer-coarse:size-7" onChange={(e) => onChange(e.target.value)} />
        <span className="uppercase tabular-nums">{value}</span>
      </label>
    </Row>
  );
}

/** -1: left or top, 0: in the middle, 1: right or bottom. */
export type Side = -1 | 0 | 1;
const SIDES: readonly Side[] = [-1, 0, 1];
const COLUMNS = { [-1]: "left", 0: "center", 1: "right" } as const;
const ROWS = { [-1]: "Top", 0: "Middle", 1: "Bottom" } as const;

/** One of nine places in the frame, in words. */
export const sideName = (column: Side, row: Side) => `${t().posRows[ROWS[row]]} ${t().posCols[COLUMNS[column]]}`;

/** Nine places in the frame to put something. */
export function PlaceGrid({ isOn, onPick }: { isOn: (column: Side, row: Side) => boolean; onPick: (column: Side, row: Side) => void }) {
  return (
    <div className="grid shrink-0 grid-cols-3 gap-px overflow-hidden rounded-md bg-kumo-line ring ring-kumo-line">
      {SIDES.flatMap((row) =>
        SIDES.map((column) => {
          const on = isOn(column, row);
          return (
            <button
              key={`${row} ${column}`}
              type="button"
              aria-label={sideName(column, row)}
              aria-pressed={on}
              className="grid h-7 w-10 cursor-pointer place-items-center bg-kumo-base outline-kumo-focus hover:bg-kumo-tint focus-visible:z-1 focus-visible:outline-2"
              onClick={() => onPick(column, row)}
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

/** What is only known roughly: 347e6 → "350 MB", 7.24e9 → "7,2 GB" / "7.2 GB" */
export function aboutSize(bytes: number): string {
  const rough = Number(bytes.toPrecision(2));
  return rough < 1e9 ? megabytes(rough) : `${(rough / 1e9).toLocaleString(t().langTag)} GB`;
}

/** 754 → "13 mnt" / "13 min", 4000 → "1 jam 7 mnt" / "1 h 7 min" */
export function minutes(seconds: number): string {
  return t().formatDuration(seconds);
}
