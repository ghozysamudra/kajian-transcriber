import { Banner, Button, Meter } from "@cloudflare/kumo";
import { WarningIcon } from "@phosphor-icons/react";
import type { Progress } from "../asr/transcribe.ts";
import { clock } from "../export/plain.ts";
import { closeProject, isUnfinished, stopTranscription, useSession } from "../state/session.ts";
import { goOn } from "./actions.ts";
import { megabytes, minutes } from "./parts.tsx";

/** How far the transcription is, or why it stopped. */
export function Status() {
  const progress = useSession((s) => s.progress);
  const error = useSession((s) => s.error);
  const duration = useSession((s) => s.project?.duration ?? 0);
  const heard = useSession((s) => s.project?.heard ?? 0);
  const empty = useSession((s) => !s.project?.words.length);

  if (error) {
    return (
      <div className="shrink-0 border-b border-kumo-hairline p-3">
        <Banner
          variant="error"
          icon={<WarningIcon weight="fill" />}
          title={empty ? "This recording could not be transcribed" : "The transcription stopped"}
          description={error.message}
          action={!error.final ? <Banner.Action onClick={goOn}>Try again</Banner.Action> : empty ? <Banner.Action onClick={closeProject}>Choose another file</Banner.Action> : undefined}
        />
      </div>
    );
  }
  if (!progress && !isUnfinished({ heard, duration })) return null;

  const { label, detail, value } = progress ? describe(progress, duration) : { label: "Not finished", detail: `${clock(heard)} of ${clock(duration)}`, value: heard / duration };
  return (
    <div className="flex shrink-0 items-center gap-4 border-b border-kumo-hairline bg-kumo-base px-4 py-2.5">
      <Meter className="flex-1" label={label} value={value * 100} max={100} customValue={detail} />
      <Button size="sm" onClick={progress ? stopTranscription : goOn}>
        {progress ? "Stop" : "Continue"}
      </Button>
    </div>
  );
}

function describe(progress: Progress, duration: number): { label: string; detail: string; value: number } {
  if (progress.phase === "download") {
    const { done, total } = progress;
    return { label: "Downloading the speech models", detail: `${megabytes(done)} of ${megabytes(total)}, only this once`, value: done / total };
  }
  if (progress.phase === "listen") {
    const { done, left } = progress;
    return { label: `Transcribing, ${Math.floor(done * 100)}%`, detail: left === undefined ? `${clock(duration)} of sound` : `about ${minutes(left)} left`, value: done };
  }
  return { label: "Getting ready", detail: "", value: 0 };
}
