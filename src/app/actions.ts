import { LANG_NAMES, type Lang } from "../pipeline/types.ts";
import { attachFile, changeLanguage, continueTranscription, session, undo } from "../state/session.ts";
import { showError, toasts } from "./parts.tsx";
import { chooseFile } from "./pick.ts";

/** Hears a part of the recording again in one language, and says how it went. */
export function hearAgain(from: number, to: number, lang: Lang) {
  void toasts
    .promise(changeLanguage(from, to, lang), {
      loading: { title: `Listening again as ${LANG_NAMES[lang]}…` },
      success: { title: `Heard again as ${LANG_NAMES[lang]}`, actions: [{ children: "Undo", size: "sm", variant: "secondary", onClick: undo }] },
      error: (error: Error) => ({ title: "The text stays as it was", description: error.message, variant: "error" as const }),
    })
    ?.catch(() => {});
}

/** Gives a saved transcript its recording back. */
export function chooseAgain() {
  chooseFile((file) => {
    const { project } = session.get();
    attachFile(file);
    if (project && file.size !== project.size) {
      showError("This looks like another file", `The transcript was made from a file of a different size. If the words don’t fit, choose the file of “${project.name}”.`);
    }
  });
}

/** Goes on with a transcription that was stopped. */
export function goOn() {
  const { project, source } = session.get();
  if (source) return void continueTranscription();
  chooseFile((file) => {
    if (file.size !== project?.size) return showError("This is another file", `Choose the file of “${project?.name}” to go on with it.`);
    attachFile(file);
    void continueTranscription();
  });
}
