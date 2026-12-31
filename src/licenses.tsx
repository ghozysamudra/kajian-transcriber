import "./index.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Licenses } from "./app/Licenses.tsx";
import { initPwa } from "./pwa/install.ts";

initPwa();

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <Licenses />
  </StrictMode>,
);
