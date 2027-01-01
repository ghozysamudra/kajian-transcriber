import { Button, DropdownMenu, Tooltip } from "@cloudflare/kumo";
import { ArrowsClockwiseIcon, CaretDownIcon, ClockCounterClockwiseIcon, type Icon, ScissorsIcon, TrashIcon } from "@phosphor-icons/react";
import { type ReactNode, useState } from "react";
import { exact } from "../export/plain.ts";
import { splitAt } from "../pipeline/clips.ts";
import { clipsOf, cutPartsOf } from "../state/cut.ts";
import { useTime } from "../state/playback.ts";
import { canCut, session, useSession } from "../state/session.ts";
import { removeCurrent, restore, splitNow } from "./cutting.ts";
import { useT } from "./i18n.ts";
import { toasts } from "./parts.tsx";
import { RegenerateDialog } from "./Regenerate.tsx";

/** Cuts the recording at the playhead, and has what is left of it heard again. */
export function CutTools() {
  const free = useSession(canCut);
  const parts = useSession((s) => s.project?.clips?.length ?? 1);
  const canSplit = useTime((time) => {
    const { project } = session.get();
    return project !== null && splitAt(clipsOf(project), time) !== null;
  });
  const [again, setAgain] = useState(false);
  const m = useT();
  const wait = free ? undefined : m.cutWait;

  return (
    <div role="group" aria-label={m.cutTools} className="flex items-center gap-2">
      <Tool icon={ScissorsIcon} label={m.splitHere} hint={m.splitHereHint} problem={wait ?? (canSplit ? undefined : m.splitNowhere)} onClick={splitNow} />
      <Tool icon={TrashIcon} label={m.removePart} hint={m.removePartHint} problem={wait ?? (parts > 1 ? undefined : m.removeNothing)} onClick={removeCurrent} />
      <Restore problem={wait} />
      <span className="flex-1" />
      <Tool main icon={ArrowsClockwiseIcon} label={m.regenerate} hint={m.regenerateHint} problem={wait} onClick={() => setAgain(true)} />
      <RegenerateDialog open={again} onOpenChange={setAgain} />
    </div>
  );
}

/** The name of a button; where there is little room, only its icon is seen. `main`: that is the last one to go. */
const Name = ({ main = false, children }: { main?: boolean; children: ReactNode }) => <span className={main ? "@max-xs:sr-only" : "@max-xl:sr-only"}>{children}</span>;

interface ToolProps {
  icon: Icon;
  label: string;
  hint: string;
  /** Why it can't be used now. */
  problem?: string;
  main?: boolean;
  onClick: () => void;
}

/** It can always be reached, and says why it does nothing now: below the pointer, and when it's pressed, as on a phone. */
function Tool({ icon, label, hint, problem, main, onClick }: ToolProps) {
  return (
    <Tooltip
      content={problem ?? hint}
      render={
        <Button size="sm" icon={icon} aria-disabled={problem !== undefined} className="aria-disabled:cursor-not-allowed aria-disabled:opacity-50" onClick={() => (problem ? toasts.add({ title: problem }) : onClick())}>
          <Name main={main}>{label}</Name>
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
          <Button size="sm" icon={ClockCounterClockwiseIcon} disabled={problem !== undefined}>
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
        <DropdownMenu.Item icon={ClockCounterClockwiseIcon} onClick={() => restore()}>
          {m.restoreAll}
        </DropdownMenu.Item>
      </DropdownMenu.Content>
    </DropdownMenu>
  );
}
