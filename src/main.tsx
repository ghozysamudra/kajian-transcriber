import "./index.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app/App.tsx";
import { initPwa } from "./pwa/install.ts";
import { openSaved } from "./state/session.ts";

initPwa();

const id = location.hash.slice(1);
if (id) await openSaved(id).catch(() => {});

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
