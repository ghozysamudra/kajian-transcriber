import { cn, Tooltip } from "@cloudflare/kumo";
import { Collapsible } from "@cloudflare/kumo/primitives/collapsible";
import { createContext, type ReactNode, useContext, useLayoutEffect } from "react";
import { setOpen, toggleFavorite, useIsFavorite, useIsOpen } from "./favorites.ts";
import { isFound, Marked, SoughtContext } from "./find.tsx";
import { inBoth, type SettingId, useT, wordsFor } from "./i18n.ts";
import { type AppIcon, CaretDownIcon, IconSwap, StarIcon } from "./icons.tsx";
import { InfoTip } from "./parts.tsx";

/**
 * What of the settings is shown. Every panel always says all it has, and each setting decides by itself whether it's among
 * them: so those found by a search and the favorites are the same settings as in the tabs, in the same order, and work the same.
 * - all: those of one tab
 * - found: those of all tabs, when some of them are being looked for
 * - favorites: those with a star, of all tabs
 * - choose: only the names of all of them, to give them stars
 */
export type Shown = "all" | "found" | "favorites" | "choose";
export const ShownContext = createContext<{ shown: Shown; /** Called with every setting that shows, until it no longer does. */ onShow?: () => () => void }>({ shown: "all" });
/** What the settings inside belong to, in words. */
const PlaceContext = createContext("");

/** Whether settings from everywhere are together, instead of in their tabs. */
export const useIsGathered = () => useContext(ShownContext).shown !== "all";

/** One setting: a control, or several that go together. `also`: other words for it, besides its name. */
export function Setting({ id, label, also = "", children }: { id: SettingId; label: string; also?: string; children: ReactNode }) {
  const { shown, onShow } = useContext(ShownContext);
  const sought = useContext(SoughtContext);
  const place = useContext(PlaceContext);
  const isFavorite = useIsFavorite(id);
  const isShown = (sought.length === 0 || isFound(sought, `${inBoth(label)} ${also} ${wordsFor(id)} ${place}`)) && (shown !== "favorites" || isFavorite);
  useLayoutEffect(() => (isShown ? onShow?.() : undefined), [isShown, onShow]);
  if (!isShown) return null;
  if (shown === "choose") return <Choice id={id} label={label} />;
  return (
    <div data-setting={id} className="group/setting relative flex flex-col gap-2.5 pointer-coarse:gap-3">
      <Star id={id} label={label} />
      {children}
    </div>
  );
}

/**
 * The star in the margin before a setting. It shows with the pointer there, and always on favorites, unless there is nothing
 * else. It can't be reached with the Tab key, which would otherwise stop twice at every setting: the list of favorites to
 * choose from has the same stars.
 */
function Star({ id, label }: { id: SettingId; label: string }) {
  const isFavorite = useIsFavorite(id);
  const isMark = useContext(ShownContext).shown !== "favorites" && isFavorite;
  const m = useT();
  const name = isFavorite ? m.removeFavorite : m.addFavorite;
  return (
    <Tooltip
      content={name}
      side="left"
      render={
        <button
          type="button"
          tabIndex={-1}
          aria-label={`${name}: ${label}`}
          className={cn(
            "absolute -start-4 top-0.5 pointer-coarse:top-1.5 grid h-6 w-4 cursor-pointer place-items-center text-kumo-subtle outline-kumo-focus transition-opacity duration-150 hover:text-kumo-default focus-visible:opacity-100 focus-visible:outline-2",
            isMark ? "opacity-60 hover:opacity-100" : "opacity-0 group-hover/setting:opacity-100 pointer-coarse:hidden",
          )}
          onClick={() => toggleFavorite(id)}
        />
      }
    >
      <IconSwap swapped={isFavorite} from={<StarIcon size={12} />} to={<StarIcon size={12} filled />} />
    </Tooltip>
  );
}

/** A setting in the list to choose favorites from. */
function Choice({ id, label }: { id: SettingId; label: string }) {
  const isFavorite = useIsFavorite(id);
  return (
    <button
      type="button"
      data-setting={id}
      aria-pressed={isFavorite}
      className="-mx-2 flex min-h-9 pointer-coarse:min-h-11 cursor-pointer items-center justify-between gap-3 rounded-md px-2 text-start text-kumo-strong outline-kumo-focus hover:bg-kumo-tint focus-visible:outline-2"
      onClick={() => toggleFavorite(id)}
    >
      {label}
      <IconSwap swapped={isFavorite} from={<StarIcon size={16} className="text-kumo-subtle" />} to={<StarIcon size={16} filled className="text-(--color-kumo-brand)" />} />
    </button>
  );
}

/** The sections inside are of this tab. Among settings of all tabs, they say so. */
export const CategoryContext = createContext<string | null>(null);

interface SectionProps {
  /** With it, the section can be folded away, and stays so. */
  id?: string;
  icon?: AppIcon;
  title: string;
  /** What is set in it now. It shows while the section is closed. */
  summary?: string | false;
  /** Closed until someone opens it. */
  folded?: boolean;
  /** Buttons beside the title, for a section that can't be folded. */
  action?: ReactNode;
  /** Supplemental explanation shown in an info tooltip beside a non-folding section title. */
  hint?: ReactNode;
  children: ReactNode;
}

const SECTION = "-mt-px border-t border-kumo-hairline";
const CONTENT = "flex flex-col gap-2.5 px-4 pt-1 pb-4 pointer-coarse:gap-3";

/** A group of settings with a heading. */
export function Section({ id, icon: Icon, title, summary, folded = false, action, hint, children }: SectionProps) {
  const { shown } = useContext(ShownContext);
  const category = useContext(CategoryContext);
  const isOpen = useIsOpen(id ?? "", !folded);
  const m = useT();
  const name = (
    <>
      {Icon && <Icon size={16} className="text-kumo-subtle" />}
      <span className="min-w-0 truncate">
        <Marked>{title}</Marked>
      </span>
    </>
  );
  const settings = <PlaceContext value={`${inBoth(title)} ${category ? inBoth(category) : ""}`}>{children}</PlaceContext>;

  if (shown !== "all") {
    // Which of the settings show is up to them, and without any there is nothing to head.
    return (
      <section className={cn(SECTION, "not-has-data-setting:hidden")}>
        <h3 className="flex h-11 items-center gap-2 px-4 font-medium">
          {name}
          {hint && <InfoTip text={hint} label={m.moreInfo(title)} />}
          {shown === "found" && category && category !== title && (
            <span className="ms-auto shrink-0 text-xs font-normal text-kumo-subtle">
              <Marked>{category}</Marked>
            </span>
          )}
        </h3>
        <div className={cn(CONTENT, shown === "choose" && "gap-0")}>{settings}</div>
      </section>
    );
  }
  if (!id) {
    return (
      <section className={SECTION}>
        <div className="flex h-11 items-center justify-between gap-2 px-4">
          <h3 className="flex min-w-0 items-center gap-2 font-medium">
            {name}
            {hint && <InfoTip text={hint} label={m.moreInfo(title)} />}
          </h3>
          {action}
        </div>
        <div className={CONTENT}>{settings}</div>
      </section>
    );
  }
  return (
    <section className={SECTION}>
      <Collapsible.Root open={isOpen} onOpenChange={(open) => setOpen(id, open)}>
        <h3>
          <Collapsible.Trigger className="group/fold flex h-11 w-full cursor-pointer items-center gap-2 px-4 text-start font-medium outline-kumo-focus -outline-offset-2 hover:bg-kumo-tint focus-visible:outline-2">
            {name}
            {/* It gets what the title leaves. If it had to shrink, so would the title, and lose its end to a fraction of a pixel. */}
            {summary && (
              <span className="min-w-12 flex-1 truncate ps-2 text-end text-xs font-normal text-kumo-subtle transition-[opacity,visibility] duration-200 group-data-panel-open/fold:invisible group-data-panel-open/fold:min-w-0 group-data-panel-open/fold:opacity-0">{summary}</span>
            )}
            <CaretDownIcon size={16} className={cn("text-kumo-subtle transition-[rotate] duration-200 ease-out group-data-panel-open/fold:rotate-180", !summary && "ms-auto")} />
          </Collapsible.Trigger>
        </h3>
        <Collapsible.Panel className="h-(--collapsible-panel-height) overflow-hidden transition-[height,opacity] duration-200 ease-out data-ending-style:h-0 data-ending-style:opacity-0 data-starting-style:h-0 data-starting-style:opacity-0">
          <div className={CONTENT}>{settings}</div>
        </Collapsible.Panel>
      </Collapsible.Root>
    </section>
  );
}
