import { ArrowLeftIcon, ArrowUUpLeftIcon, ArrowUUpRightIcon } from "@phosphor-icons/react";
import { redo, rename, undo, useSession } from "../state/session.ts";
import { ExportMenu } from "./ExportMenu.tsx";
import { IconButton, ModeButton } from "./parts.tsx";

export function Header({ onLeave }: { onLeave: () => void }) {
  const name = useSession((s) => s.project?.name ?? "");
  const canUndo = useSession((s) => s.past.length > 0);
  const canRedo = useSession((s) => s.future.length > 0);
  return (
    <header className="flex h-14 shrink-0 items-center gap-2 border-b border-kumo-hairline bg-kumo-base px-3">
      <IconButton label="All transcripts" icon={ArrowLeftIcon} onClick={onLeave} />
      <h1 className="min-w-0 flex-1">
        <input
          aria-label="Name of the transcript"
          className="w-full max-w-120 truncate rounded-md bg-transparent px-2 py-1 font-medium outline-kumo-focus hover:bg-kumo-tint focus:bg-kumo-control focus:outline-2 field-sizing-content"
          value={name}
          spellCheck={false}
          onChange={(e) => rename(e.target.value)}
          onKeyDown={(e) => (e.key === "Enter" || e.key === "Escape") && e.currentTarget.blur()}
        />
      </h1>
      <div className="flex items-center gap-1">
        <IconButton label="Undo" icon={ArrowUUpLeftIcon} disabled={!canUndo} onClick={undo} />
        <IconButton label="Redo" icon={ArrowUUpRightIcon} disabled={!canRedo} onClick={redo} />
        <span className="max-sm:hidden">
          <ModeButton />
        </span>
      </div>
      <ExportMenu />
    </header>
  );
}
