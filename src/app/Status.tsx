import { Banner, Button, Meter } from "@cloudflare/kumo";
import { useEffect, useRef } from "react";
import { clock } from "../export/plain.ts";
import { heardOf, lengthOf } from "../state/cut.ts";
import {
  clearTranslationError,
  closeProject,
  isUnfinished,
  type Session,
  session,
  stopTranscription,
  stopTranslation,
  useSession,
} from "../state/session.ts";
import { loadTranslateConfig } from "../translate/config.ts";
import { goOn } from "./actions.ts";
import { type Messages, t, useT } from "./i18n.ts";
import { WarningIcon } from "./icons.tsx";
import { megabytes, minutes, toasts } from "./parts.tsx";
import { formatGeminiError, runTranslationWithToast } from "./TranslateDialog.tsx";

/**
 * Says so when a recording is transcribed: until then, people do something else. What is heard again says it by itself, and
 * so do the verses of a recitation.
 */
function useDoneToast() {
  const isHearing = useSession((s) => s.progress !== null && !s.progress.again);
  const wasHearing = useRef(false);
  useEffect(() => {
    const { project, error } = session.get();
    const isDone = wasHearing.current && !isHearing && project && !project.murottal && project.words.length > 0 && !error;
    wasHearing.current = isHearing;
    if (!isDone || isUnfinished({ heard: heardOf(project), duration: lengthOf(project) })) return;
    const m = t();
    toasts.add({ variant: "success", title: m.transcribed, description: m.transcribedDesc(project.words.length.toLocaleString(m.langTag), clock(lengthOf(project))) });
  }, [isHearing]);
}

/** How far transcription or translation is, or why either stopped. */
export function Status({ onOpenTranslate }: { onOpenTranslate: () => void }) {
  const progress = useSession((s) => s.progress);
  const error = useSession((s) => s.error);
  const translation = useSession((s) => s.translation);
  const translationError = useSession((s) => s.translationError);
  const duration = useSession((s) => (s.project ? lengthOf(s.project) : 0));
  const heard = useSession((s) => (s.project ? heardOf(s.project) : 0));
  const empty = useSession((s) => !s.project?.words.length);
  const m = useT();
  useDoneToast();

  const retryTranslation = () => {
    if (!translationError) return;
    const saved = loadTranslateConfig();
    if (!saved.apiKey) return onOpenTranslate();
    void runTranslationWithToast({
      targetLang: translationError.targetLang,
      apiKey: saved.apiKey,
      model: saved.model,
      glossary: saved.glossary,
    });
  };

  return (
    <>
      {error && (
        <div className="shrink-0 border-b border-kumo-hairline p-3">
          <Banner
            variant="error"
            icon={<WarningIcon filled />}
            title={empty ? m.errorEmptyTitle : m.errorStoppedTitle}
            description={error.message}
            action={
              !error.final ? (
                <Banner.Action onClick={goOn}>{m.tryAgain}</Banner.Action>
              ) : empty ? (
                <Banner.Action onClick={closeProject}>{m.chooseAnotherFile}</Banner.Action>
              ) : undefined
            }
          />
        </div>
      )}

      {!error && (progress || isUnfinished({ heard, duration })) && (() => {
        const { label, detail, value } = progress
          ? describe(progress, duration, m)
          : { label: m.statusNotFinished, detail: m.statusOfTotal(clock(heard), clock(duration)), value: heard / duration };
        return (
          <div className="flex shrink-0 items-center gap-4 border-b border-kumo-hairline bg-kumo-base px-4 py-2.5">
            <Meter className="flex-1" label={label} value={value * 100} max={100} customValue={detail} />
            <Button size="sm" onClick={progress ? stopTranscription : goOn}>
              {progress ? m.stop : m.continueBtn}
            </Button>
          </div>
        );
      })()}

      {translationError && (
        <div className="shrink-0 border-b border-kumo-hairline p-3">
          <Banner
            variant="error"
            icon={<WarningIcon filled />}
            title={m.errorTranslationTitle}
            description={formatGeminiError(translationError.code, translationError.message, m)}
            action={
              <div className="flex items-center gap-1.5">
                <Banner.Action onClick={onOpenTranslate}>{m.translationSettingsBtn}</Banner.Action>
                {translationError.code !== "invalid_key" && (
                  <Banner.Action onClick={retryTranslation}>{m.tryAgain}</Banner.Action>
                )}
                <Banner.Action onClick={clearTranslationError}>{m.close}</Banner.Action>
              </div>
            }
          />
        </div>
      )}

      {translation && (
        <div className="flex shrink-0 items-center gap-4 border-b border-kumo-hairline bg-kumo-base px-4 py-2.5">
          <Meter
            className="flex-1"
            label={m.statusTranslating(m.langs[translation.targetLang], Math.floor(translation.done * 100))}
            value={translation.done * 100}
            max={100}
            customValue={
              translation.waitingSeconds
                ? m.statusTranslatingWaiting(translation.waitingSeconds)
                : m.statusTranslatingBatch(translation.batch, translation.totalBatches)
            }
          />
          <Button size="sm" onClick={stopTranslation}>
            {m.stop}
          </Button>
        </div>
      )}
    </>
  );
}

function describe(progress: NonNullable<Session["progress"]>, duration: number, m: Messages): { label: string; detail: string; value: number } {
  if (progress.phase === "download") {
    const { done, total } = progress;
    return { label: m.statusDownloading, detail: m.statusDownloadingDetail(megabytes(done), megabytes(total)), value: done / total };
  }
  if (progress.phase === "listen") {
    const { done, left, again } = progress;
    const percent = Math.floor(done * 100);
    return { label: again ? m.statusRegenerating(percent) : m.statusTranscribing(percent), detail: left === undefined ? m.statusSoundDuration(clock(duration)) : m.statusLeft(minutes(left)), value: done };
  }
  return { label: m.statusStarting, detail: "", value: 0 };
}
