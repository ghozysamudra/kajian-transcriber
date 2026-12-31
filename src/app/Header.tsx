import { Button } from "@cloudflare/kumo";
import { ArrowLeftIcon, ArrowUUpLeftIcon, ArrowUUpRightIcon, TranslateIcon } from "@phosphor-icons/react";
import { isLocked, redo, rename, undo, useSession } from "../state/session.ts";
import { ExportMenu } from "./ExportMenu.tsx";
import { useT } from "./i18n.ts";
import { InstallButton } from "./InstallButton.tsx";
import { IconButton, LocaleButton, ModeButton } from "./parts.tsx";

export function Header({ onLeave, onOpenTranslate }: { onLeave: () => void; onOpenTranslate: () => void }) {
  const name = useSession((s) => s.project?.name ?? "");
  const empty = useSession((s) => !s.project?.words.length);
  const translating = useSession((s) => s.translation !== null);
  const canUndo = useSession((s) => s.past.length > 0 && !isLocked(s.project));
  const canRedo = useSession((s) => s.future.length > 0 && !isLocked(s.project));
  // Verses have translations of their own, which nobody has to make.
  const recited = useSession((s) => s.project?.murottal !== undefined);
  const m = useT();
  return (
    <header className="flex h-14 shrink-0 items-center gap-2 border-b border-kumo-hairline bg-kumo-base px-3">
      <IconButton label={m.allTranscripts} icon={ArrowLeftIcon} onClick={onLeave} />
      <h1 className="min-w-0 flex-1">
        <input
          aria-label={m.transcriptNameLabel}
          className="w-full max-w-120 truncate rounded-md bg-transparent px-2 py-1 font-medium outline-kumo-focus hover:bg-kumo-tint focus:bg-kumo-control focus:outline-2 field-sizing-content"
          value={name}
          spellCheck={false}
          onChange={(e) => rename(e.target.value)}
          onKeyDown={(e) => (e.key === "Enter" || e.key === "Escape") && e.currentTarget.blur()}
        />
      </h1>
      <div className="flex items-center gap-1">
        <IconButton label={m.undo} icon={ArrowUUpLeftIcon} disabled={!canUndo} onClick={undo} />
        <IconButton label={m.redo} icon={ArrowUUpRightIcon} disabled={!canRedo} onClick={redo} />
        <span className="max-sm:hidden">
          <InstallButton compact />
        </span>
        <LocaleButton />
        <span className="max-sm:hidden">
          <ModeButton />
        </span>
      </div>
      {!recited && (
        <Button variant="secondary" icon={TranslateIcon} disabled={empty || translating} onClick={onOpenTranslate}>
          <span className="max-md:sr-only">{m.translateBtn}</span>
        </Button>
      )}
      <ExportMenu />
    </header>
  );
}
