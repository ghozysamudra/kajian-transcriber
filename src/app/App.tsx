import { Toasty, TooltipProvider } from "@cloudflare/kumo";
import { useEffect } from "react";
import { openSaved, session, useSession } from "../state/session.ts";
import { t } from "./i18n.ts";
import { showError, toasts } from "./parts.tsx";
import { Start } from "./Start.tsx";
import { Workspace } from "./Workspace.tsx";

export function App() {
  const id = useSession((s) => s.project?.id);
  const name = useSession((s) => s.project?.name);
  const unsaved = useSession((s) => s.unsaved);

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
  useEffect(() => {
    document.title = name ? `${name} – Kajian Transcriber` : "Kajian Transcriber";
  }, [name]);

  return (
    <TooltipProvider>
      <Toasty toastManager={toasts}>{id ? <Workspace key={id} /> : <Start />}</Toasty>
    </TooltipProvider>
  );
}
