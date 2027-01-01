import { Button } from "@cloudflare/kumo";
import { canGoTo, redo, rename, undo, useSession } from "../state/session.ts";
import { ExportMenu } from "./ExportMenu.tsx";
import { useT } from "./i18n.ts";
import { BackIcon, RedoIcon, TranslateIcon, UndoIcon } from "./icons.tsx";
import { REDO_KEYS, UNDO_KEYS } from "./keys.ts";
import { MoreMenu } from "./MoreMenu.tsx";
import { IconButton } from "./parts.tsx";

export function Header({ onLeave, onOpenTranslate }: { onLeave: () => void; onOpenTranslate: () => void }) {
  const name = useSession((s) => s.project?.name ?? "");
  const empty = useSession((s) => !s.project?.words.length);
  const translating = useSession((s) => s.translation !== null);
  const canUndo = useSession((s) => canGoTo(s.past.at(-1), s));
  const canRedo = useSession((s) => canGoTo(s.future[0], s));
  // Verses have translations of their own, which nobody has to make.
  const recited = useSession((s) => s.project?.murottal !== undefined);
  const m = useT();
  return (
    <header className="flex h-14 shrink-0 items-center gap-2 border-b border-kumo-hairline bg-kumo-base px-3 max-sm:gap-1">
      <IconButton label={m.allTranscripts} icon={BackIcon} onClick={onLeave} />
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
      <div className="flex shrink-0 items-center gap-1 max-sm:gap-0">
        <IconButton label={m.undo} keys={UNDO_KEYS} icon={UndoIcon} disabled={!canUndo} onClick={undo} />
        <IconButton className="max-[22.5rem]:hidden" label={m.redo} keys={REDO_KEYS} icon={RedoIcon} disabled={!canRedo} onClick={redo} />
        <MoreMenu />
      </div>
      {!recited && (
        <Button variant="secondary" className="max-sm:hidden" icon={TranslateIcon} disabled={empty || translating} onClick={onOpenTranslate}>
          <span className="max-md:sr-only">{m.translateBtn}</span>
        </Button>
      )}
      <ExportMenu />
    </header>
  );
}
