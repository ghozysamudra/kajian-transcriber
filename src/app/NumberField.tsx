import { cn } from "@cloudflare/kumo";
import { Popover } from "@cloudflare/kumo/primitives/popover";
import { type KeyboardEvent, type PointerEvent, type ReactNode, type RefObject, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Marked } from "./find.tsx";
import { type SettingId, useT } from "./i18n.ts";
import { type AppIcon, CaretDownIcon, CheckIcon, MinusIcon, PlusIcon } from "./icons.tsx";
import { nearest, readNumber, type Scale, scrubbed, stepOf, stepped } from "./numbers.ts";
import { Row } from "./parts.tsx";
import { Setting } from "./settings.tsx";

interface Props extends Scale {
  label: string;
  /** What it's called where its name alone isn't enough. */
  fullLabel?: string;
  /** With it, this is a setting: it can be found, and be a favorite. */
  id?: SettingId;
  /** Other words for the setting, besides its name. */
  also?: string;
  /** Supplemental explanation shown in an info tooltip beside the label. */
  hint?: ReactNode;
  /** Its name is above it, as another one is beside it. */
  isAbove?: boolean;
  /** Its name isn't shown, as it's plain what the number is. */
  isBare?: boolean;
  value: number;
  format?: Intl.NumberFormatOptions;
  /** Those that are used most, to pick from. */
  usual?: readonly number[];
  onChange: (value: number) => void;
}

/** Whether the list of numbers to pick from is open, and what opened it. */
type List = "closed" | "mouse" | "touch" | "keys";

/**
 * A number with a button on either side to make it smaller or larger, in the height of one line. It can be typed, also as a
 * sum; its name can be dragged to the side, as a slider would be; and the arrow keys change it, by more with Shift and by
 * less with Alt.
 */
export function NumberField({ id, also, label, fullLabel = label, hint, isAbove = false, isBare = false, value, format, usual, onChange, ...scale }: Props) {
  const fieldId = useId();
  const box = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  /** What is being typed. It counts when the field is left, or with Enter: on the way to 120, there is no 12. */
  const [typed, setTyped] = useState<string | null>(null);
  const [list, setList] = useState<List>("closed");
  const press = useRef({ isMouse: false, isNew: false });
  const m = useT();
  const unit = format?.style === "percent" ? 100 : 1;
  const now = nearest(value, scale);
  const said = (n: number) => n.toLocaleString(m.langTag, format);

  /** What is typed, if that is a number. */
  const current = () => {
    const read = typed === null ? null : readNumber(typed);
    return read === null ? now : nearest(read / unit, scale);
  };
  const change = (next: number) => {
    setTyped(null);
    if (next !== now) onChange(next);
    return next !== now;
  };
  const step = (direction: 1 | -1, keys?: Parameters<typeof stepOf>[1]) => change(stepped(current(), direction, stepOf(scale, keys), scale));
  const finish = () => void (typed !== null && change(current()));

  // What is new can be typed over at once.
  useLayoutEffect(() => {
    if (typed === null && document.activeElement === field.current) field.current?.select();
  }, [typed, now]);

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    const direction = e.key === "ArrowUp" || e.key === "PageUp" ? 1 : e.key === "ArrowDown" || e.key === "PageDown" ? -1 : 0;
    if (usual && e.altKey && e.key === "ArrowDown") setList("keys");
    else if (direction) step(direction, e.key.startsWith("Page") ? { shiftKey: true } : e);
    else if (e.key === "Enter") finish();
    else if (e.key !== "Escape") return;
    else if (list !== "closed") setList("closed");
    else if (typed !== null) setTyped(null);
    else e.currentTarget.blur();
    e.preventDefault();
    e.stopPropagation();
  };

  const name = (
    <Name fieldId={fieldId} isAbove={isAbove} from={current} scale={scale} onChange={change}>
      {label}
    </Name>
  );
  const number = (
    <div
      ref={box}
      className={cn(
        "flex h-6.5 shrink-0 rounded-md bg-kumo-control text-xs ring ring-kumo-line outline-kumo-focus has-[input:focus-visible]:outline-2 pointer-coarse:h-9",
        isAbove || isBare ? "w-full" : "w-28 pointer-coarse:w-40",
      )}
    >
      <StepButton icon={MinusIcon} label={`${m.less}: ${fullLabel}`} disabled={now <= scale.min} onStep={() => step(-1)} />
      <span className="relative min-w-0 flex-1">
        <input
          ref={field}
          id={fieldId}
          type="text"
          role="spinbutton"
          // Keyboards with numbers alone have no minus on phones.
          inputMode={scale.min < 0 ? "text" : "decimal"}
          enterKeyHint="done"
          autoComplete="off"
          aria-label={fullLabel}
          aria-valuemin={scale.min * unit}
          aria-valuemax={scale.max * unit}
          aria-valuenow={now * unit}
          aria-valuetext={said(now)}
          data-typing={typed !== null || undefined}
          className={cn("size-full cursor-text rounded-sm bg-transparent text-center tabular-nums outline-none", usual && "px-4")}
          value={typed ?? said(now)}
          onChange={(e) => {
            setTyped(e.target.value);
            setList("closed");
          }}
          onFocus={(e) => e.currentTarget.select()}
          onBlur={(e) => {
            finish();
            if (!e.relatedTarget?.closest("[role=listbox]")) setList("closed");
          }}
          onPointerDown={(e) => (press.current = { isMouse: e.pointerType === "mouse", isNew: document.activeElement !== e.currentTarget })}
          // In Safari, letting go would put the cursor where it was pressed.
          onMouseUp={(e) => press.current.isNew && e.preventDefault()}
          onClick={(e) => {
            // In others, the press has put it there.
            if (press.current.isNew && e.currentTarget.selectionStart === e.currentTarget.selectionEnd) e.currentTarget.select();
            if (usual && press.current.isMouse) setList("mouse");
          }}
          onKeyDown={onKeyDown}
        />
        {usual && (
          <Usual
            numbers={usual}
            now={now}
            said={said}
            label={`${m.usualNumbers}: ${fullLabel}`}
            open={list}
            box={box}
            field={field}
            onOpen={setList}
            onPick={(n) => {
              flushSync(() => change(n));
              setList("closed");
              // With the mouse, that was all there was to do here: the keys are for the player again.
              if (list === "mouse") field.current?.blur();
            }}
          />
        )}
      </span>
      <StepButton icon={PlusIcon} label={`${m.more}: ${fullLabel}`} disabled={now >= scale.max} onStep={() => step(1)} />
    </div>
  );
  const row = isBare ? (
    number
  ) : isAbove ? (
    <div className="flex min-w-0 flex-col gap-1">
      {name}
      {number}
    </div>
  ) : (
    <Row label={name} hint={hint} hintLabel={label}>
      {number}
    </Row>
  );
  return id ? (
    <Setting id={id} label={label} also={also}>
      {row}
    </Setting>
  ) : (
    row
  );
}

/** Two numbers that belong together, in one line. */
export const Pair = ({ children }: { children: ReactNode }) => <div className="grid grid-cols-2 items-end gap-3">{children}</div>;

/** Less is a click (px). */
const SLIP = 3;

interface NameProps {
  fieldId: string;
  isAbove: boolean;
  from: () => number;
  scale: Scale;
  onChange: (value: number) => void;
  children: string;
}

/** The name of a number. Dragged to the side, it changes the number; a click goes to its field. */
function Name({ fieldId, isAbove, from, scale, onChange, children }: NameProps) {
  const grab = useRef<{ x: number; was: number; moved: boolean } | null>(null);
  const wasDragged = useRef(false);
  const onPointerDown = (e: PointerEvent) => {
    wasDragged.current = false;
    if (e.button !== 0 || !e.isPrimary) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    grab.current = { x: e.clientX, was: from(), moved: false };
  };
  const onPointerMove = (e: PointerEvent) => {
    const held = grab.current;
    // It can have been let go where nobody told the page, such as over a menu of the system.
    if (!e.buttons) return drop();
    if (!held || (!held.moved && Math.abs(e.clientX - held.x) < SLIP)) return;
    if (!held.moved) {
      // From here on, and not with a jump.
      held.x = e.clientX;
      held.moved = wasDragged.current = true;
    }
    onChange(scrubbed(held.was, e.clientX - held.x, scale));
  };
  const drop = () => {
    grab.current = null;
  };
  return (
    <label
      htmlFor={fieldId}
      className={cn("block cursor-ew-resize touch-pan-y select-none", isAbove && "truncate text-xs text-kumo-subtle")}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={drop}
      onPointerCancel={drop}
      onLostPointerCapture={drop}
      onClick={(e) => wasDragged.current && e.preventDefault()}
    >
      <Marked>{children}</Marked>
    </label>
  );
}

/** A button that is held goes on after this long, and then this often (ms). */
const HELD = 400;
const AGAIN = 60;

/** The arrow keys do the same in the field, so the Tab key stops at each number only once. */
function StepButton({ icon: Icon, label, disabled, onStep }: { icon: AppIcon; label: string; disabled: boolean; onStep: () => boolean }) {
  const latest = useRef(onStep);
  latest.current = onStep;
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const wasHeld = useRef(false);
  const stop = () => clearTimeout(timer.current);
  useEffect(() => stop, []);

  const goOn = () => {
    wasHeld.current = true;
    if (latest.current()) timer.current = setTimeout(goOn, AGAIN);
  };
  return (
    <button
      type="button"
      tabIndex={-1}
      aria-label={label}
      disabled={disabled}
      className="grid w-6.5 shrink-0 cursor-pointer place-items-center rounded-md text-kumo-subtle hover:bg-kumo-tint hover:text-kumo-default active:bg-kumo-line disabled:cursor-default disabled:bg-transparent disabled:opacity-40 pointer-coarse:w-10"
      // The focus stays where it is: what is typed next is for the field, or for the player.
      onMouseDown={(e) => e.preventDefault()}
      onPointerDown={(e) => {
        stop();
        wasHeld.current = false;
        // On a Mac, Ctrl opens a menu, and nobody says when it's let go.
        if (e.button !== 0 || e.ctrlKey) return;
        // Otherwise a finger that slides off it would go on.
        if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
        timer.current = setTimeout(goOn, HELD);
      }}
      onPointerUp={stop}
      onPointerLeave={stop}
      onPointerCancel={stop}
      onClick={() => {
        if (!wasHeld.current) latest.current();
        wasHeld.current = false;
      }}
    >
      <Icon size={14} />
    </button>
  );
}

interface UsualProps {
  numbers: readonly number[];
  now: number;
  said: (n: number) => string;
  label: string;
  open: List;
  box: RefObject<HTMLDivElement | null>;
  field: RefObject<HTMLInputElement | null>;
  onOpen: (open: List) => void;
  onPick: (n: number) => void;
}

/** The numbers that are used most, in a list below the field. It opens with a click on the number, as what is typed goes there all the same. */
function Usual({ numbers, now, said, label, open, box, field, onOpen, onPick }: UsualProps) {
  const list = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  /** With what the list is opened next, and with what it was: that is still asked for when it's closed. */
  const next = useRef<List>("keys");
  const last = useRef(open);
  const closest = numbers.reduce((best, n) => (Math.abs(n - now) < Math.abs(best - now) ? n : best));
  const isOpen = open !== "closed";
  if (isOpen) last.current = open;

  // The list starts where the number is.
  const show = (el: HTMLButtonElement | null) => {
    const all = el?.parentElement;
    if (el && all) all.scrollTop = el.offsetTop - (all.clientHeight - el.offsetHeight) / 2;
  };
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const options = [...e.currentTarget.querySelectorAll<HTMLElement>("[role=option]")];
    const at = options.indexOf(document.activeElement as HTMLElement);
    const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: options.length - 1 }[e.key];
    if (to === undefined) return;
    e.preventDefault();
    options[Math.min(options.length - 1, Math.max(0, to))].focus();
  };
  return (
    <Popover.Root
      open={isOpen}
      onOpenChange={(isOpen, { reason, event, cancel }) => {
        // A click on the number, or beside it on a button, isn't one somewhere else.
        if (!isOpen && reason === "outside-press" && box.current?.contains(event.target as Node)) return cancel();
        onOpen(isOpen ? next.current : "closed");
        next.current = "keys";
      }}
    >
      <Popover.Trigger
        ref={button}
        tabIndex={-1}
        aria-label={label}
        className="absolute inset-y-0 end-0 grid w-4 cursor-pointer place-items-center rounded-sm text-kumo-subtle hover:text-kumo-default pointer-coarse:w-7"
        onPointerDown={(e) => {
          next.current = e.pointerType === "mouse" ? "mouse" : "touch";
          // With the mouse, this is a click on the number too. A finger would get a keyboard.
          if (e.pointerType === "mouse") field.current?.focus();
        }}
        onMouseDown={(e) => e.preventDefault()}
      >
        <CaretDownIcon size={12} className={cn("transition-[rotate] duration-150", isOpen && "rotate-180")} />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner anchor={box} sideOffset={6} collisionPadding={8} className="data-anchor-hidden:invisible">
          <Popover.Popup
            ref={list}
            role="listbox"
            aria-label={label}
            // With the mouse, the field keeps the focus.
            initialFocus={() => last.current !== "mouse" && (list.current?.querySelector<HTMLElement>("[data-closest]") ?? true)}
            finalFocus={() => (last.current === "keys" ? field.current : last.current === "touch" && button.current)}
            className="max-h-[min(19rem,var(--available-height,19rem))] w-(--anchor-width) origin-(--transform-origin) overflow-y-auto overscroll-contain rounded-lg bg-kumo-base p-1 text-kumo-default shadow-lg ring ring-kumo-line transition-[opacity,scale] duration-150 ease-out outline-none [scrollbar-width:thin] data-ending-style:scale-97 data-ending-style:opacity-0 data-ending-style:duration-100 data-starting-style:scale-97 data-starting-style:opacity-0"
            onKeyDown={onKeyDown}
            onMouseDown={(e) => e.preventDefault()}
          >
            {numbers.map((n) => (
              <button
                key={n}
                ref={n === closest ? show : undefined}
                type="button"
                role="option"
                tabIndex={-1}
                aria-selected={n === now}
                data-closest={n === closest || undefined}
                className="flex h-7 w-full cursor-pointer items-center justify-between rounded-sm px-2 text-sm tabular-nums outline-kumo-focus -outline-offset-2 hover:bg-kumo-tint focus-visible:bg-kumo-tint focus-visible:outline-2 aria-selected:bg-kumo-tint pointer-coarse:h-11"
                onClick={() => onPick(n)}
              >
                {said(n)}
                {n === now && <CheckIcon size={14} />}
              </button>
            ))}
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}
