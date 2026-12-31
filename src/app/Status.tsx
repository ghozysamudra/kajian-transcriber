import { Banner, Button, Meter } from "@cloudflare/kumo";
import { WarningIcon } from "@phosphor-icons/react";
import type { Progress } from "../asr/transcribe.ts";
import { clock } from "../export/plain.ts";
import { closeProject, isUnfinished, stopTranscription, useSession } from "../state/session.ts";
import { goOn } from "./actions.ts";
import { type Messages, useT } from "./i18n.ts";
import { megabytes, minutes } from "./parts.tsx";

/** How far the transcription is, or why it stopped. */
export function Status() {
  const progress = useSession((s) => s.progress);
  const error = useSession((s) => s.error);
  const duration = useSession((s) => s.project?.duration ?? 0);
  const heard = useSession((s) => s.project?.heard ?? 0);
  const empty = useSession((s) => !s.project?.words.length);
  const m = useT();

  if (error) {
    return (
      <div className="shrink-0 border-b border-kumo-hairline p-3">
        <Banner
          variant="error"
          icon={<WarningIcon weight="fill" />}
          title={empty ? m.errorEmptyTitle : m.errorStoppedTitle}
          description={error.message}
          action={!error.final ? <Banner.Action onClick={goOn}>{m.tryAgain}</Banner.Action> : empty ? <Banner.Action onClick={closeProject}>{m.chooseAnotherFile}</Banner.Action> : undefined}
        />
      </div>
    );
  }
  if (!progress && !isUnfinished({ heard, duration })) return null;

  const { label, detail, value } = progress ? describe(progress, duration, m) : { label: m.statusNotFinished, detail: m.statusOfTotal(clock(heard), clock(duration)), value: heard / duration };
  return (
    <div className="flex shrink-0 items-center gap-4 border-b border-kumo-hairline bg-kumo-base px-4 py-2.5">
      <Meter className="flex-1" label={label} value={value * 100} max={100} customValue={detail} />
      <Button size="sm" onClick={progress ? stopTranscription : goOn}>
        {progress ? m.stop : m.continueBtn}
      </Button>
    </div>
  );
}

function describe(progress: Progress, duration: number, m: Messages): { label: string; detail: string; value: number } {
  if (progress.phase === "download") {
    const { done, total } = progress;
    return { label: m.statusDownloading, detail: m.statusDownloadingDetail(megabytes(done), megabytes(total)), value: done / total };
  }
  if (progress.phase === "listen") {
    const { done, left } = progress;
    return { label: m.statusTranscribing(Math.floor(done * 100)), detail: left === undefined ? m.statusSoundDuration(clock(duration)) : m.statusLeft(minutes(left)), value: done };
  }
  return { label: m.statusStarting, detail: "", value: 0 };
}
