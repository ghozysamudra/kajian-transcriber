import "./index.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App.tsx";
import { initPwa } from "./pwa/install.ts";
import { sweepFiles } from "./state/files.ts";
import { openSaved } from "./state/session.ts";

initPwa();

const id = location.hash.slice(1);
if (id) await openSaved(id).catch(() => {});

// Not while the page is busy with starting.
setTimeout(() => void sweepFiles().catch(() => {}), 10_000);

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
