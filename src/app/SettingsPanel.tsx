import { Button, cn, InputGroup, Tabs } from "@cloudflare/kumo";
import { type KeyboardEvent, memo, type ReactNode, type Ref, useCallback, useDeferredValue, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useStore } from "../state/store.ts";
import { favorites, resetFavorites, USUAL } from "./favorites.ts";
import { FoundFeatures } from "./features.tsx";
import { SoughtContext, wordsOf } from "./find.tsx";
import { useT } from "./i18n.ts";
import { type AppIcon, CloseIcon, SearchIcon, StarIcon } from "./icons.tsx";
import { LayersPanel } from "./LayersPanel.tsx";
import { LinesPanel } from "./LinesPanel.tsx";
import { LookPanel } from "./LookPanel.tsx";
import { CategoryContext, type Shown, ShownContext } from "./settings.tsx";

const PANELS = { lines: LinesPanel, look: LookPanel, layers: LayersPanel };
export type SettingsTab = "favorites" | keyof typeof PANELS;

interface Props {
  tab: SettingsTab;
  onTab: (tab: SettingsTab) => void;
  /** What is being looked for. */
  query: string;
  onQuery: (query: string) => void;
  /** Looks for something in the text instead. */
  onFindText: () => void;
  /** Whether layers can be arranged now, so that actions apply to the chosen one. */
  arranging: boolean;
  /** On small screens, the search goes out of the way with what is below it. */
  compact?: boolean;
  ref?: Ref<{ find: () => void }>;
}

/** All settings: first those used most, then the others by what they are about. The search finds what else the app can do, too. */
export function SettingsPanel({ tab, onTab, query, onQuery, onFindText, arranging, compact = false, ref }: Props) {
  const wanted = useDeferredValue(query);
  const sought = useMemo(() => wordsOf(wanted), [wanted]);
  const isSeeking = sought.length > 0;
  const [choosing, setChoosing] = useState(false);
  const isChoosing = choosing && tab === "favorites";
  const shown: Shown = isChoosing ? "choose" : isSeeking ? "found" : tab === "favorites" ? "favorites" : "all";
  const [count, onShow] = useCount();
  const context = useMemo(() => ({ shown, onShow }), [shown, onShow]);

  const scroller = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLDivElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const chooseButton = useRef<HTMLButtonElement>(null);
  useImperativeHandle(ref, () => ({
    find: () => {
      field.current?.focus();
      field.current?.select();
    },
  }));
  /** What is new starts at its top, and the tabs stay where they were pressed. */
  useLayoutEffect(() => {
    const el = scroller.current;
    if (el) el.scrollTop = Math.min(el.scrollTop, compact && !isSeeking ? (search.current?.offsetHeight ?? 0) : 0);
  }, [tab, shown, wanted, compact, isSeeking]);

  const clear = () => {
    onQuery("");
    field.current?.focus();
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Escape") {
      if (query) onQuery("");
      else e.currentTarget.blur();
    } else if (e.key === "Enter" && isSeeking) {
      // Or the key would press what it only leads to.
      e.preventDefault();
      // On a phone, the keyboard would hide what was found. Elsewhere, it can be changed at once.
      if (matchMedia("(pointer: coarse)").matches) e.currentTarget.blur();
      else scroller.current?.querySelector<HTMLElement>(CONTROL)?.focus();
    }
  };

  const Panel = tab === "favorites" ? null : PANELS[tab];
  const m = useT();
  // On phones, each takes the same share of the line.
  const className = compact ? "max-sm:flex-1 max-sm:justify-center max-sm:px-1" : undefined;
  const tabs = [
    { value: "favorites", label: m.tabFavorites, className },
    { value: "lines", label: m.tabLength, className },
    { value: "look", label: m.tabLook, className },
    { value: "layers", label: m.tabLayers, className },
  ];
  return (
    <div ref={scroller} className={cn("scroll-area min-h-0 flex-1 bg-kumo-base", compact ? "scroll-pt-12" : "scroll-pt-28")}>
      <search ref={search} className={cn("block bg-kumo-base px-4 pt-3 pb-1", (!compact || isSeeking) && "sticky top-0 z-2")}>
        <InputGroup>
          <InputGroup.Addon>
            <SearchIcon />
          </InputGroup.Addon>
          <InputGroup.Input
            ref={field}
            type="search"
            enterKeyHint="done"
            className="[&::-webkit-search-cancel-button]:hidden"
            aria-label={m.findSetting}
            aria-keyshortcuts="/"
            placeholder={m.findSetting}
            autoComplete="off"
            spellCheck={false}
            value={query}
            onChange={(e) => onQuery(e.target.value)}
            onKeyDown={onKeyDown}
          />
          <InputGroup.Addon align="end">
            {query ? (
              <InputGroup.Button variant="ghost" shape="square" aria-label={m.clearFind} onClick={clear}>
                <CloseIcon size={14} />
              </InputGroup.Button>
            ) : (
              <kbd className="key pointer-coarse:hidden">/</kbd>
            )}
          </InputGroup.Addon>
        </InputGroup>
      </search>
      <div className={cn("flex h-12 items-center border-b border-kumo-hairline bg-kumo-base px-4", !compact ? "sticky top-13 z-2" : !isSeeking && "sticky top-0 z-2")}>
        {/* It's there before it says anything, or it wouldn't be read out. */}
        <p role="status" className={isSeeking && !isChoosing ? "text-kumo-subtle" : "sr-only"}>
          {isSeeking && m.settingsFound(count)}
        </p>
        {isChoosing ? (
          <div className="flex w-full items-center justify-between gap-2">
            <h3 className="font-medium">{m.chooseFavorites}</h3>
            <Button
              size="sm"
              autoFocus
              onClick={() => {
                setChoosing(false);
                setTimeout(() => chooseButton.current?.focus({ preventScroll: true }));
              }}
            >
              {m.done}
            </Button>
          </div>
        ) : (
          !isSeeking && (
            // In another language, the tabs are as wide as their new names only if they start anew.
            <Tabs
              key={m.langTag}
              // On small screens, they are below tabs that look like buttons.
              {...(compact ? { variant: "underline", size: "base", className: "self-end max-sm:w-full", listClassName: "border-b-0 max-sm:w-full max-sm:gap-0" } : { size: "sm" })}
              aria-label={m.subtitleSettingsLabel}
              tabs={tabs}
              value={tab}
              onValueChange={(value) => onTab(value as SettingsTab)}
            />
          )
        )}
      </div>
      <SoughtContext value={sought}>
        <ShownContext value={context}>
          {isChoosing && !isSeeking && <p className="px-4 py-3 text-pretty text-kumo-subtle">{m.favoritesHint}</p>}
          {shown === "all" && Panel ? <Panel /> : <Everything />}
          {shown === "found" && <FoundFeatures onFindText={onFindText} isArranging={arranging} />}
        </ShownContext>
      </SoughtContext>
      {count === 0 && isSeeking && (
        <Nothing icon={SearchIcon} title={m.noSettingTitle(wanted.trim())} description={m.noSettingDesc}>
          <Button size="sm" onClick={clear}>
            {m.clearFind}
          </Button>
        </Nothing>
      )}
      {count === 0 && shown === "favorites" && <Nothing icon={StarIcon} title={m.noFavoritesTitle} description={m.favoritesHint} />}
      {shown === "favorites" && (
        <div className={cn("flex px-4 pb-6", count === 0 ? "justify-center" : "-mt-px border-t border-kumo-hairline pt-4")}>
          <Button ref={chooseButton} size="sm" icon={StarIcon} onClick={() => setChoosing(true)}>
            {m.chooseFavorites}
          </Button>
        </div>
      )}
      {isChoosing && !isSeeking && <StartOver />}
    </div>
  );
}

/** What can be changed in a setting; not the star beside it. */
const CONTROL = 'button[data-setting], [data-setting] :is(button, input, [tabindex="0"]):not([tabindex="-1"], :disabled)';

/** How many settings show. They say so themselves. */
function useCount() {
  const [count, setCount] = useState(0);
  const onShow = useCallback(() => {
    setCount((n) => n + 1);
    return () => setCount((n) => n - 1);
  }, []);
  return [count, onShow] as const;
}

/** The settings of all tabs, each of which decides whether it shows. */
const Everything = memo(function Everything() {
  const m = useT();
  return (
    <>
      <CategoryContext value={m.tabLook}>
        <LookPanel />
      </CategoryContext>
      <CategoryContext value={m.tabLength}>
        <LinesPanel />
      </CategoryContext>
      <CategoryContext value={m.tabLayers}>
        <LayersPanel />
      </CategoryContext>
    </>
  );
});

/** What is said where there would be settings. */
function Nothing({ icon: Icon, title, description, children }: { icon: AppIcon; title: string; description: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 px-8 pt-12 pb-4 text-center">
      <Icon size={24} className="text-kumo-subtle" />
      <p className="max-w-full font-medium text-balance wrap-break-word">{title}</p>
      <p className="text-pretty text-kumo-subtle">{description}</p>
      {children && <div className="mt-2">{children}</div>}
    </div>
  );
}

/** Brings back the favorites that everyone has at first. */
function StartOver() {
  const isUsual = useStore(favorites, ({ ids }) => ids.length === USUAL.length && USUAL.every((id) => ids.includes(id)));
  const m = useT();
  return (
    <div className="-mt-px border-t border-kumo-hairline px-4 pt-4 pb-6">
      <Button size="sm" disabled={isUsual} onClick={resetFavorites}>
        {m.resetFavorites}
      </Button>
    </div>
  );
}
