import { Button, Dialog } from "@cloudflare/kumo";
import { type CSSProperties, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { currentTime, seek, togglePlay } from "../state/playback.ts";
import { closeProject, redo, stopTranscription, undo, useSession } from "../state/session.ts";
import { useStore } from "../state/store.ts";
import { arranged, BACKDROP, choose } from "./arranged.ts";
import { addText, copyChosen, removeChosen, splitChosen } from "./arranging.ts";
import { usePlacementToast } from "./AyahList.tsx";
import { removeCurrent, splitNow, trimCurrent } from "./cutting.ts";
import { CutTools } from "./CutTools.tsx";
import { closeDialogs, openDialog, useDialog } from "./dialogs.ts";
import { findInText } from "./FindBar.tsx";
import { Header } from "./Header.tsx";
import { useT } from "./i18n.ts";
import { InstallGuide } from "./InstallButton.tsx";
import { Segments, useMedia } from "./parts.tsx";
import { Stage, Transport } from "./Player.tsx";
import { RegenerateDialog } from "./Regenerate.tsx";
import { loadPaneSizes, type PaneSizes, resolveCompactStage, resolveDesktopPanes, savePaneSizes } from "./resize.ts";
import { SettingsPanel, type SettingsTab } from "./SettingsPanel.tsx";
import { ShortcutsDialog } from "./Shortcuts.tsx";
import { SplitHandle } from "./SplitHandle.tsx";
import { Status } from "./Status.tsx";
import { TextPanel, type TextView } from "./TextPanel.tsx";
import { Timeline } from "./Timeline.tsx";
import { TranslateDialog } from "./TranslateDialog.tsx";
import { ZOOM_STEP, zoomBy } from "./zoom.ts";

export function Workspace() {
  const wide = useMedia("(min-width: 70rem)");
  const [view, setView] = useState<TextView>("transcript");
  const [tab, setTab] = useState<SettingsTab>("favorites");
  /** The setting that is being looked for. */
  const [query, setQuery] = useState("");
  const settings = useRef<{ find: () => void }>(null);
  /** On small screens, one of the three is open below the player. */
  const [open, setOpen] = useState<TextView | "settings">("transcript");
  /** On small screens, the tools for cutting are out of the way until they're needed. */
  const [cutting, setCutting] = useState(false);
  const [panes, setPanes] = useState<PaneSizes>(loadPaneSizes);
  const panesRef = useRef(panes);
  panesRef.current = panes;
  const mainRef = useRef<HTMLElement>(null);
  const compactPreviewRef = useRef<HTMLElement>(null);
  const [mainSize, setMainSize] = useState(() => ({
    width: typeof window !== "undefined" ? window.innerWidth : 1280,
    height: typeof window !== "undefined" ? Math.max(400, window.innerHeight - 56) : 800,
  }));
  const [measuredCompactStage, setMeasuredCompactStage] = useState<number | null>(null);
  const textPaneId = useId();
  const settingsPaneId = useId();
  const previewPaneId = useId();
  const [leave, dialog] = useLeave();
  const m = useT();
  const arranging = tab === "layers" && (wide || open === "settings");
  const onArrange = () => {
    setOpen("settings");
    setTab("layers");
    setQuery("");
  };
  // What is written is in the settings of its layer, wherever that was asked for.
  const isWriting = useStore(arranged, (s) => s.writing !== null);
  useEffect(() => {
    if (isWriting) onArrange();
  }, [isWriting]);
  const onFind = useCallback(() => {
    // What is typed next already belongs in the search, also if the settings weren't open.
    flushSync(() => setOpen("settings"));
    settings.current?.find();
  }, []);
  const onFindText = () => {
    setOpen((open) => (open === "settings" ? "transcript" : open));
    findInText("");
  };
  useKeys({ arranging, onFind });
  /** What was being done belongs to this recording. */
  useEffect(
    () => () => {
      choose(BACKDROP);
      closeDialogs();
      findInText(null);
    },
    [],
  );

  useLayoutEffect(() => {
    const el = mainRef.current;
    if (!el) return;
    const sync = () => {
      const rect = el.getBoundingClientRect();
      setMainSize((prev) =>
        Math.round(prev.width) === Math.round(rect.width) && Math.round(prev.height) === Math.round(rect.height)
          ? prev
          : { width: rect.width, height: rect.height },
      );
      if (!wide) {
        const stage = compactPreviewRef.current?.querySelector(".stage");
        if (stage) setMeasuredCompactStage(Math.round(stage.getBoundingClientRect().height));
      }
    };
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(el);
    return () => observer.disconnect();
  }, [wide]);

  const commitPanes = useCallback((patch: Partial<PaneSizes>) => {
    const next = { ...panesRef.current, ...patch };
    panesRef.current = next;
    setPanes(next);
    savePaneSizes(next);
  }, []);

  const desktop = resolveDesktopPanes(mainSize.width, panes);
  const compact = resolveCompactStage(mainSize.height, panes.compactStage);
  const compactStageValue = compact.height ?? Math.min(compact.max, Math.max(compact.min, measuredCompactStage ?? Math.round(mainSize.height * 0.36)));

  const updateLeft = (left: number, commit = false) => {
    const patch: Partial<PaneSizes> = {
      left,
      ...(panesRef.current.right !== null && panesRef.current.right > desktop.right ? { right: desktop.right } : {}),
    };
    if (commit) commitPanes(patch);
    else setPanes((p) => ({ ...p, ...patch }));
  };

  const updateRight = (right: number, commit = false) => {
    const patch: Partial<PaneSizes> = {
      right,
      ...(panesRef.current.left !== null && panesRef.current.left > desktop.left ? { left: desktop.left } : {}),
    };
    if (commit) commitPanes(patch);
    else setPanes((p) => ({ ...p, ...patch }));
  };

  usePlacementToast();
  const recited = useSession((s) => s.project?.murottal !== undefined);
  const settingsPanel = <SettingsPanel ref={settings} tab={tab} onTab={setTab} query={query} onQuery={setQuery} onFindText={onFindText} arranging={arranging} compact={!wide} />;
  const onOpenTranslate = () => openDialog("translate");

  return (
    <div className="flex h-dvh flex-col">
      <Header onLeave={leave} onOpenTranslate={onOpenTranslate} />
      <Status onOpenTranslate={onOpenTranslate} />
      {wide ? (
        <main
          ref={mainRef}
          className="grid min-h-0 flex-1"
          style={{ gridTemplateColumns: `${desktop.left}px 1px minmax(0, 1fr) 1px ${desktop.right}px` }}
        >
          <TextPanel id={textPaneId} view={view} onView={setView} onOpenTranslate={onOpenTranslate} className="min-w-0" />
          <SplitHandle
            orientation="vertical"
            label={m.resizeTextPanel}
            hint={m.resizeResetHint}
            controls={textPaneId}
            value={desktop.left}
            min={desktop.leftMin}
            max={desktop.leftMax}
            sign={1}
            onChange={(left) => updateLeft(left, false)}
            onCommit={(left) => updateLeft(left, true)}
            onReset={() => commitPanes({ left: null })}
          />
          <section aria-label={m.previewRegion} className="preview flex min-h-0 min-w-0 flex-col justify-center gap-4 p-5">
            <Stage arranging={arranging} onArrange={onArrange} />
            <Transport />
            <CutTools arranging={arranging} />
            <Timeline arranging={arranging} onArrange={onArrange} />
          </section>
          <SplitHandle
            orientation="vertical"
            label={m.resizeSettingsPanel}
            hint={m.resizeResetHint}
            controls={settingsPaneId}
            value={desktop.right}
            min={desktop.rightMin}
            max={desktop.rightMax}
            sign={-1}
            onChange={(right) => updateRight(right, false)}
            onCommit={(right) => updateRight(right, true)}
            onReset={() => commitPanes({ right: null })}
          />
          <section id={settingsPaneId} aria-label={m.subtitlesRegion} className="flex min-h-0 min-w-0 flex-col bg-kumo-base">
            {settingsPanel}
          </section>
        </main>
      ) : (
        <main ref={mainRef} className="flex min-h-0 flex-1 flex-col">
          <section
            id={previewPaneId}
            ref={compactPreviewRef}
            aria-label={m.previewRegion}
            className="compact flex shrink-0 flex-col gap-2 p-3"
            style={compact.height !== null ? ({ "--compact-stage-h": `${compact.height}px` } as CSSProperties) : undefined}
          >
            <Stage arranging={arranging} onArrange={onArrange} />
            <Transport tools={{ open: cutting, toggle: () => setCutting(!cutting) }} />
            {cutting && (
              <div className="appear [--from:-0.25rem]">
                <CutTools arranging={arranging} />
              </div>
            )}
            <Timeline closeup={cutting} arranging={arranging} onArrange={onArrange} />
          </section>
          <SplitHandle
            orientation="horizontal"
            label={m.resizePreviewPanel}
            hint={m.resizeResetHint}
            controls={previewPaneId}
            value={compactStageValue}
            min={compact.min}
            max={compact.max}
            sign={1}
            onChange={(compactStage) => setPanes((p) => ({ ...p, compactStage }))}
            onCommit={(compactStage) => commitPanes({ compactStage })}
            onReset={() => commitPanes({ compactStage: null })}
          />
          <div className="border-b border-kumo-hairline bg-kumo-base px-3 py-2">
            <Segments
              isAlone
              label={m.textAndSettingsLabel}
              options={[
                ["transcript", recited ? m.tabAyahs : m.tabTranscript],
                ["subtitles", m.tabSubtitles],
                ["settings", m.tabSettings],
              ]}
              value={open}
              onChange={setOpen}
            />
          </div>
          {open === "settings" ? settingsPanel : <TextPanel view={open} onOpenTranslate={onOpenTranslate} className="flex-1" />}
        </main>
      )}
      <TranslateDialog {...useDialog("translate")} />
      <RegenerateDialog {...useDialog("again")} />
      <ShortcutsDialog />
      <InstallGuide />
      {dialog}
    </div>
  );
}

/** Leaving stops a running transcription or translation, so it asks first; also for the browser's own back button. */
function useLeave() {
  const busy = useSession((s) => s.progress !== null || s.translation !== null);
  const [asking, setAsking] = useState(false);
  const m = useT();

  useEffect(() => {
    if (!busy) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener("beforeunload", warn);
    return () => removeEventListener("beforeunload", warn);
  }, [busy]);

  useEffect(() => {
    const back = () => {
      if (location.hash) return;
      if (!busy) return closeProject();
      history.forward();
      setAsking(true);
    };
    addEventListener("popstate", back);
    return () => removeEventListener("popstate", back);
  }, [busy]);

  const dialog = (
    <Dialog.Root open={asking && busy} onOpenChange={setAsking}>
      <Dialog size="sm" className="p-6">
        <Dialog.Title className="text-lg font-semibold">{m.leaveTitle}</Dialog.Title>
        <Dialog.Description className="mt-2 text-kumo-subtle">{m.leaveDesc}</Dialog.Description>
        <div className="mt-6 flex justify-end gap-2">
          <Dialog.Close render={<Button variant="secondary">{m.keepGoing}</Button>} />
          <Button
            variant="primary"
            onClick={() => {
              stopTranscription();
              closeProject();
            }}
          >
            {m.stopAndLeave}
          </Button>
        </div>
      </Dialog>
    </Dialog.Root>
  );
  return [() => (busy ? setAsking(true) : closeProject()), dialog] as const;
}

/** In these, all keys are their own, also those to undo something. */
const ELSEWHERE = "textarea, input:not([type=range], [type=color], [type=checkbox], [type=radio]), [role=menu], [role=listbox], [role=dialog]";
/** A field for a number, while nothing is typed in it: it has no use for spaces, nor anything of its own to undo. */
const NUMBER = "[role=spinbutton]:not([data-typing])";
/** While it's open, what is behind it gets none: not even after a click beside it, which takes the focus out of it. */
const DIALOG = "[role=dialog][data-open]";
/** These have a use for some of the others. */
const CONTROLS = "input, select, [role=slider]:not([data-position]), [role=separator]";

/** `arranging`: what is chosen on the picture goes before what is played. */
function useKeys({ arranging, onFind }: { arranging: boolean; onFind: () => void }) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as Element;
      const isNumber = target.matches(NUMBER);
      if (e.defaultPrevented || (!isNumber && target.closest(ELSEWHERE)) || document.querySelector(DIALOG)) return;
      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        const key = e.key.toLowerCase();
        if (key === "d" && arranging && !e.shiftKey && !e.repeat && copyChosen()) return e.preventDefault();
        if (key !== "z" && key !== "y") return;
        e.preventDefault();
        if (key === "y" || e.shiftKey) redo();
        else undo();
        return;
      }
      if (e.altKey || e.ctrlKey || e.metaKey || (isNumber && e.key !== " ")) return;
      // On some keyboards, / is typed with Shift.
      if (e.key === "/") {
        e.preventDefault();
        return onFind();
      }
      if (e.key === "?") return openDialog("shortcuts");
      if (!isNumber && target.closest(CONTROLS)) return;
      // So is + on many.
      if (e.key === "+" || e.key === "=" || e.key === "-") return zoomBy(e.key === "-" ? 1 / ZOOM_STEP : ZOOM_STEP);
      if (e.shiftKey) return;
      // In a list to choose from, letters go to what starts with them.
      const isLetter = !e.repeat && !target.closest("[role=combobox]");
      if (e.key === "s" && isLetter) return void ((arranging && splitChosen()) || splitNow());
      if (e.key === "[" && isLetter && !arranging) return void trimCurrent(-1);
      if (e.key === "]" && isLetter && !arranging) return void trimCurrent(1);
      if (e.key === "t" && isLetter) {
        // Or it would be the first letter of the text.
        e.preventDefault();
        return addText();
      }
      // With words selected, it would seem to delete these.
      if ((e.key === "Delete" || e.key === "Backspace") && !e.repeat && document.getSelection()?.isCollapsed !== false) {
        return void ((arranging && removeChosen()) || removeCurrent());
      }
      if (e.key === " " && !target.closest("button, a, [role=tab], [role=switch], [role=combobox]")) {
        e.preventDefault();
        togglePlay();
      }
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      if (target.closest("[role=tablist], [role=combobox]")) return;
      e.preventDefault();
      seek(currentTime() + (e.key === "ArrowLeft" ? -5 : 5));
    };
    addEventListener("keydown", onKeyDown);
    return () => removeEventListener("keydown", onKeyDown);
  }, [arranging, onFind]);
}
