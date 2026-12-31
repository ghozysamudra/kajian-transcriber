import { Button } from "@cloudflare/kumo";
import { FileVideoIcon } from "@phosphor-icons/react";
import { useSession } from "../state/session.ts";
import { chooseAgain, reopen } from "./actions.ts";
import { useT } from "./i18n.ts";

/** A saved transcript is there, its recording is not open: opens it through its link, or has it chosen again. */
export function Relink({ note, className }: { note: string; className?: string }) {
  const linked = useSession((s) => Boolean(s.project?.link));
  const m = useT();
  return (
    <>
      <p className={className}>{linked ? m.reopenNote : note}</p>
      <div className="flex flex-wrap justify-center gap-2">
        {linked && (
          <Button size="sm" variant="primary" onClick={() => void reopen()}>
            {m.reopenRecording}
          </Button>
        )}
        <Button size="sm" icon={FileVideoIcon} onClick={chooseAgain}>
          {linked ? m.chooseAnotherFile : m.chooseRecording}
        </Button>
      </div>
    </>
  );
}
