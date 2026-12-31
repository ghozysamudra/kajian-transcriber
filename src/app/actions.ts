import type { Lang } from "../pipeline/types.ts";
import { attachFile, changeLanguage, continueTranscription, forgetLink, reopenFile, session, undo } from "../state/session.ts";
import { t } from "./i18n.ts";
import { showError, toasts } from "./parts.tsx";
import { chooseFile } from "./pick.ts";

/** Hears a part of the recording again in one language, and says how it went. */
export function hearAgain(from: number, to: number, lang: Lang) {
  const m = t();
  const langName = m.langs[lang];
  void toasts
    .promise(changeLanguage(from, to, lang), {
      loading: { title: m.listeningAgainAs(langName) },
      success: { title: m.heardAgainAs(langName), actions: [{ children: m.undo, size: "sm", variant: "secondary", onClick: undo }] },
      error: (error: Error) => ({ title: m.textUnchanged, description: error.message, variant: "error" as const }),
    })
    ?.catch(() => {});
}

/** Gives a saved transcript its recording back. */
export function chooseAgain() {
  chooseFile((file) => {
    const { project } = session.get();
    attachFile(file);
    if (project && file.size !== project.size) {
      const m = t();
      showError(m.differentFileTitle, m.differentFileDesc(project.name));
    }
  });
}

/** Opens the recording of a saved transcript where it was. Returns whether it is open. */
export async function reopen(): Promise<boolean> {
  const id = session.get().project?.id;
  try {
    return await reopenFile();
  } catch {
    if (session.get().project?.id !== id) return false;
    forgetLink();
    const m = t();
    showError(m.linkBrokenTitle, m.linkBrokenDesc);
    return false;
  }
}

/** Goes on with a transcription that was stopped. */
export function goOn() {
  const { project, source } = session.get();
  if (source) return void continueTranscription();
  if (project?.link) {
    void reopen().then((opened) => {
      if (opened) void continueTranscription();
    });
    return;
  }
  chooseFile((file) => {
    if (file.size !== project?.size) {
      const m = t();
      return showError(m.wrongFileContinueTitle, m.wrongFileContinueDesc(project?.name ?? ""));
    }
    attachFile(file);
    void continueTranscription();
  });
}
