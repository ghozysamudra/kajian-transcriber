import { useContext, useLayoutEffect } from "react";
import { canCut, useSession } from "../state/session.ts";
import { removeChosen, splitChosen, useChosenLayer } from "./arranging.ts";
import { removeCurrent, splitNow } from "./cutting.ts";
import { openDialog } from "./dialogs.ts";
import { useExports } from "./ExportMenu.tsx";
import { isFound, Marked, SoughtContext } from "./find.tsx";
import { type FeatureId, inBoth, setLocale, useLocale, useT, wordsForFeature } from "./i18n.ts";
import { type AppIcon, ExportIcon, GlobeIcon, InstallIcon, KeyboardIcon, MoonIcon, MoreIcon, RefreshIcon, ScissorsIcon, SearchIcon, SunIcon, TranslateIcon, TrashIcon } from "./icons.tsx";
import { useInstall } from "./InstallButton.tsx";
import { Section, ShownContext } from "./settings.tsx";
import { setMode, useMode } from "./theme.ts";

/** Something the app does when it's pressed. */
export interface Feature {
  id: FeatureId;
  name: string;
  icon: AppIcon;
  /** The key that does the same, or the kind of file that comes of it. */
  detail?: string;
  run: () => void;
}

/** What the app can do besides its settings, as far as it's of use now. */
function useFeatures(onFindText: () => void, isArranging: boolean): Feature[] {
  const isEmpty = useSession((s) => !s.project?.words.length);
  const isRecited = useSession((s) => s.project?.murottal !== undefined);
  const isTranslating = useSession((s) => s.translation !== null);
  const isFree = useSession(canCut);
  const isCut = useSession((s) => (s.project?.clips?.length ?? 1) > 1);
  const isChosen = useChosenLayer(isArranging) !== undefined;
  const isDark = useMode() === "dark";
  const isIndonesian = useLocale() === "id";
  const { installed, install } = useInstall();
  const m = useT();
  const all: (Feature & { isOff?: boolean })[] = [
    { id: "translate", name: m.translateBtn, icon: TranslateIcon, run: () => openDialog("translate"), isOff: isRecited || isEmpty || isTranslating },
    { id: "find", name: m.findAndReplace, icon: SearchIcon, run: onFindText, isOff: isEmpty },
    { id: "split", name: m.splitHere, icon: ScissorsIcon, detail: "S", run: isChosen ? splitChosen : splitNow, isOff: !isFree && !isChosen },
    { id: "removePart", name: isChosen ? m.removeLayer : m.removePart, icon: TrashIcon, detail: "Delete", run: isChosen ? removeChosen : removeCurrent, isOff: !isChosen && (!isFree || !isCut) },
    { id: "again", name: m.regenerate, icon: RefreshIcon, run: () => openDialog("again"), isOff: !isFree },
    { id: "mode", name: isDark ? m.lightMode : m.darkMode, icon: isDark ? SunIcon : MoonIcon, run: () => setMode(isDark ? "light" : "dark") },
    { id: "locale", name: m.switchLocaleLabel, icon: GlobeIcon, run: () => setLocale(isIndonesian ? "en" : "id") },
    { id: "install", name: m.installAppLabel, icon: InstallIcon, run: () => void install(), isOff: installed },
    { id: "shortcuts", name: m.shortcuts, icon: KeyboardIcon, detail: "?", run: () => openDialog("shortcuts") },
  ];
  return all.filter(({ isOff }) => !isOff);
}

/** The features among what was looked for. Nobody has to know whether what they want is a setting. */
export function FoundFeatures({ onFindText, isArranging }: { onFindText: () => void; isArranging: boolean }) {
  const exports = useExports().flatMap(({ items }) => items);
  const features = useFeatures(onFindText, isArranging);
  const isEmpty = useSession((s) => !s.project?.words.length);
  const m = useT();
  return (
    <>
      {!isEmpty && <Found icon={ExportIcon} title={m.exportBtn} features={exports} />}
      <Found icon={MoreIcon} title={m.otherFeatures} features={features} />
    </>
  );
}

function Found({ icon, title, features }: { icon: AppIcon; title: string; features: Feature[] }) {
  return (
    <Section icon={icon} title={title}>
      <div className="-mx-2 flex flex-col">
        {features.map((feature) => (
          <FoundFeature key={feature.id} {...feature} />
        ))}
      </div>
    </Section>
  );
}

function FoundFeature({ id, name, icon: Icon, detail, run }: Feature) {
  const { onShow } = useContext(ShownContext);
  const isShown = isFound(useContext(SoughtContext), `${inBoth(name)} ${detail ?? ""} ${wordsForFeature(id)}`);
  useLayoutEffect(() => (isShown ? onShow?.() : undefined), [isShown, onShow]);
  if (!isShown) return null;
  return (
    <button
      type="button"
      data-setting={id}
      className="press flex min-h-9 cursor-pointer items-center gap-2.5 rounded-md px-2 text-start text-kumo-strong outline-kumo-focus hover:bg-kumo-tint focus-visible:outline-2 pointer-coarse:min-h-11"
      onClick={run}
    >
      <Icon size={16} className="text-kumo-subtle" />
      <span className="min-w-0 flex-1 truncate">
        <Marked>{name}</Marked>
      </span>
      {detail && (detail.startsWith(".") ? <span className="text-xs text-kumo-subtle">{detail}</span> : <kbd className="key pointer-coarse:hidden">{detail}</kbd>)}
    </button>
  );
}
