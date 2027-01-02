import { Button, DropdownMenu, Tooltip } from "@cloudflare/kumo";
import type { ReactNode } from "react";
import { exact } from "../export/plain.ts";
import { splitAt } from "../pipeline/clips.ts";
import { isSplitAt } from "../scene/tracks.ts";
import { clipsOf, cutPartsOf } from "../state/cut.ts";
import { useTime } from "../state/playback.ts";
import { timingOf } from "../state/scene.ts";
import { canCut, session, useSession } from "../state/session.ts";
import { nameOf, removeChosen, splitChosen, useChosenLayer } from "./arranging.ts";
import { removeCurrent, restore, splitNow, trimCurrent } from "./cutting.ts";
import { openDialog } from "./dialogs.ts";
import { useT } from "./i18n.ts";
import { type AppIcon, CaretDownIcon, HistoryIcon, RefreshIcon, ScissorsIcon, TrashIcon, TrimEndIcon, TrimStartIcon } from "./icons.tsx";
import { toasts } from "./parts.tsx";

/** Cuts at the playhead, and has what is left of the recording heard again. `arranging`: a layer can be chosen, which is cut instead. */
export function CutTools({ arranging }: { arranging: boolean }) {
  const free = useSession(canCut);
  const parts = useSession((s) => s.project?.clips?.length ?? 1);
  const layer = useChosenLayer(arranging);
  const canSplit = useTime((time) => {
    const { project } = session.get();
    return project !== null && (layer ? isSplitAt(layer, time, timingOf(project)) : splitAt(clipsOf(project), time) !== null);
  });
  const m = useT();
  const wait = free ? undefined : m.cutWait;
  const nowhere = canSplit ? undefined : m.splitNowhere;

  return (
    <div role="group" aria-label={m.cutTools} className="flex items-center gap-2">
      {layer ? (
        <>
          <Tool icon={ScissorsIcon} label={m.splitHere} hint={m.splitLayerHint(nameOf(layer))} problem={nowhere} onClick={splitChosen} />
          <Tool icon={TrashIcon} label={m.removeLayer} hint={m.removeLayerHint(nameOf(layer))} onClick={removeChosen} />
        </>
      ) : (
        <>
          <Tool icon={ScissorsIcon} label={m.splitHere} hint={m.splitHereHint} problem={wait ?? nowhere} onClick={splitNow} />
          <Tool priority="compact" icon={TrimStartIcon} label={m.trimStart} hint={m.trimStartHint} problem={wait ?? nowhere} onClick={() => trimCurrent(-1)} />
          <Tool priority="compact" icon={TrimEndIcon} label={m.trimEnd} hint={m.trimEndHint} problem={wait ?? nowhere} onClick={() => trimCurrent(1)} />
          <Tool icon={TrashIcon} label={m.removePart} hint={m.removePartHint} problem={wait ?? (parts > 1 ? undefined : m.removeNothing)} onClick={removeCurrent} />
        </>
      )}
      <Restore problem={wait} />
      <span className="flex-1" />
      <Tool priority="main" icon={RefreshIcon} label={m.regenerate} hint={m.regenerateHint} problem={wait} onClick={() => openDialog("again")} />
    </div>
  );
}

/** The name of a button; where there is little room, only its icon is seen. `main` stays longest; `compact` collapses first. */
const Name = ({ priority = "normal", children }: { priority?: "main" | "normal" | "compact"; children: ReactNode }) => (
  <span className={priority === "main" ? "@max-xs:sr-only" : priority === "compact" ? "@max-3xl:sr-only" : "@max-xl:sr-only"}>{children}</span>
);

interface ToolProps {
  icon: AppIcon;
  label: string;
  hint: string;
  /** Why it can't be used now. */
  problem?: string;
  priority?: "main" | "normal" | "compact";
  onClick: () => void;
}

/** It can always be reached, and says why it does nothing now: below the pointer, and when it's pressed, as on a phone. */
function Tool({ icon, label, hint, problem, priority, onClick }: ToolProps) {
  return (
    <Tooltip
      content={problem ?? hint}
      render={
        <Button size="sm" icon={icon} aria-disabled={problem !== undefined} className="aria-disabled:cursor-not-allowed aria-disabled:opacity-50" onClick={() => (problem ? toasts.add({ title: problem }) : onClick())}>
          <Name priority={priority}>{label}</Name>
        </Button>
      }
    />
  );
}

/** What was cut away, to bring it back. */
function Restore({ problem }: { problem?: string }) {
  const clips = useSession((s) => s.project?.clips);
  const duration = useSession((s) => s.project?.duration ?? 0);
  const m = useT();
  if (!clips) return null;
  const away = cutPartsOf({ clips, duration });
  return (
    <DropdownMenu>
      <DropdownMenu.Trigger
        render={
          <Button size="sm" icon={HistoryIcon} disabled={problem !== undefined}>
            <Name>{m.restorePart}</Name>
            <CaretDownIcon size={12} aria-hidden />
          </Button>
        }
      />
      <DropdownMenu.Content align="start" className="min-w-56">
        {away.length > 0 && (
          <>
            <DropdownMenu.Group>
              <DropdownMenu.Label className="text-xs font-medium text-kumo-subtle">{m.cutAwayLabel}</DropdownMenu.Label>
              {away.map((part) => (
                <DropdownMenu.Item key={part.start} className="tabular-nums" onClick={() => restore(part)}>
                  {exact(part.start)} – {exact(part.end)}
                </DropdownMenu.Item>
              ))}
            </DropdownMenu.Group>
            <DropdownMenu.Separator />
          </>
        )}
        <DropdownMenu.Item icon={HistoryIcon} onClick={() => restore()}>
          {m.restoreAll}
        </DropdownMenu.Item>
      </DropdownMenu.Content>
    </DropdownMenu>
  );
}
