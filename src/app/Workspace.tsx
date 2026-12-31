import { Button, Dialog, Tabs } from "@cloudflare/kumo";
import { useEffect, useState } from "react";
import { currentTime, seek, togglePlay } from "../state/playback.ts";
import { closeProject, redo, stopTranscription, undo, useSession } from "../state/session.ts";
import { Header } from "./Header.tsx";
import { useT } from "./i18n.ts";
import { LinesPanel } from "./LinesPanel.tsx";
import { LookPanel } from "./LookPanel.tsx";
import { useMedia } from "./parts.tsx";
import { Stage, Transport } from "./Player.tsx";
import { Status } from "./Status.tsx";
import { TextPanel, type TextView } from "./TextPanel.tsx";
import { Timeline } from "./Timeline.tsx";

type Panel = "lines" | "look";

export function Workspace() {
  const wide = useMedia("(min-width: 70rem)");
  const [view, setView] = useState<TextView>("transcript");
  const [panel, setPanel] = useState<Panel>("lines");
  /** On small screens, one of the four is open below the player. */
  const [open, setOpen] = useState<TextView | Panel>("transcript");
  const [leave, dialog] = useLeave();
  const m = useT();
  useKeys();

  const panels = [
    { value: "lines", label: m.tabLength },
    { value: "look", label: m.tabLook },
  ];

  return (
    <div className="flex h-dvh flex-col">
      <Header onLeave={leave} />
      <Status />
      {wide ? (
        <main className="grid min-h-0 flex-1 grid-cols-[minmax(20rem,1fr)_minmax(0,1.5fr)_20rem]">
          <TextPanel view={view} onView={setView} className="border-e border-kumo-hairline" />
          <section aria-label={m.previewRegion} className="preview flex min-h-0 flex-col justify-center gap-4 p-5">
            <Stage />
            <Transport />
            <Timeline />
          </section>
          <section aria-label={m.subtitlesRegion} className="flex min-h-0 flex-col border-s border-kumo-hairline bg-kumo-base">
            <div className="flex h-13 shrink-0 items-center px-4">
              <Tabs size="sm" aria-label={m.subtitleSettingsLabel} tabs={panels} value={panel} onValueChange={(value) => setPanel(value as Panel)} />
            </div>
            <div key={panel} className="scroll-area min-h-0 flex-1 border-t border-kumo-hairline">
              {panel === "lines" ? <LinesPanel /> : <LookPanel />}
            </div>
          </section>
        </main>
      ) : (
        <main className="flex min-h-0 flex-1 flex-col">
          <section aria-label={m.previewRegion} className="compact flex shrink-0 flex-col gap-2 p-3">
            <Stage />
            <Transport />
            <Timeline compact />
          </section>
          <div className="border-y border-kumo-hairline bg-kumo-base px-3 py-2">
            <Tabs
              size="sm"
              aria-label={m.textAndSettingsLabel}
              tabs={[{ value: "transcript", label: m.tabTranscript }, { value: "subtitles", label: m.tabSubtitles }, ...panels]}
              value={open}
              onValueChange={(value) => setOpen(value as TextView | Panel)}
            />
          </div>
          {open === "transcript" || open === "subtitles" ? (
            <TextPanel view={open} className="flex-1" />
          ) : (
            <div key={open} className="scroll-area min-h-0 flex-1 bg-kumo-base">
              {open === "lines" ? <LinesPanel /> : <LookPanel />}
            </div>
          )}
        </main>
      )}
      {dialog}
    </div>
  );
}

/** Leaving stops a transcription, so it asks first; also for the browser's own back button. */
function useLeave() {
  const busy = useSession((s) => s.progress !== null);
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

function useKeys() {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as Element;
      if (e.defaultPrevented || target.closest("input, textarea, select, [role=slider], [role=menu], [role=listbox], [role=dialog]")) return;
      if ((e.ctrlKey || e.metaKey) && !e.altKey) {
        const key = e.key.toLowerCase();
        if (key !== "z" && key !== "y") return;
        e.preventDefault();
        if (key === "y" || e.shiftKey) redo();
        else undo();
        return;
      }
      if (e.altKey || e.shiftKey || e.ctrlKey || e.metaKey) return;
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
  }, []);
}
