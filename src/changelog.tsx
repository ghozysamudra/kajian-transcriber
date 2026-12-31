import "./index.css";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { Changelog } from "./app/Changelog.tsx";

createRoot(document.getElementById("root") as HTMLElement).render(
  <StrictMode>
    <Changelog />
  </StrictMode>,
);
