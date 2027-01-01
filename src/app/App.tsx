import { Toasty, TooltipProvider } from "@cloudflare/kumo";
import { useEffect } from "react";
import { openSaved, session, useSession } from "../state/session.ts";
import { useStore } from "../state/store.ts";
import { saving } from "./ExportVideo.tsx";
import { t } from "./i18n.ts";
import { showError, toasts } from "./parts.tsx";
import { Start } from "./Start.tsx";
import { Workspace } from "./Workspace.tsx";

export function App() {
  const id = useSession((s) => s.project?.id);
  const name = useSession((s) => s.project?.name);
  const unsaved = useSession((s) => s.unsaved);
  /** How much of a recording is transcribed, in percent. */
  const heard = useSession((s) => (s.progress?.phase === "listen" ? Math.floor(s.progress.done * 100) : null));
  const saved = useStore(saving, (s) => s.percent);

  // The address names the open transcript: reloading comes back to it, and the back button leaves it.
  useEffect(() => {
    const hash = id ? `#${id}` : "";
    if (location.hash !== hash) history.pushState(null, "", hash || location.pathname + location.search);
  }, [id]);
  useEffect(() => {
    const forward = () => {
      const wanted = location.hash.slice(1);
      if (wanted && wanted !== session.get().project?.id) openSaved(wanted).catch(() => {});
    };
    addEventListener("popstate", forward);
    return () => removeEventListener("popstate", forward);
  }, []);
  useEffect(() => {
    if (unsaved) {
      const m = t();
      showError(m.unsavedTitle, m.unsavedDesc);
    }
  }, [unsaved]);
  // It also shows how far a transcription or a video is, for those who do something else in the meantime.
  const done = saved ?? heard;
  useEffect(() => {
    document.title = [done !== null && `${done}%`, name, "Kajian Transcriber"].filter(Boolean).join(" – ");
  }, [name, done]);

  return (
    <TooltipProvider>
      <Toasty toastManager={toasts}>{id ? <Workspace key={id} /> : <Start />}</Toasty>
    </TooltipProvider>
  );
}
