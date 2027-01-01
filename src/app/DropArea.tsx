import { useEffect, useRef, useState } from "react";
import { attachFile, session, useSession } from "../state/session.ts";
import { addFiles } from "./arranging.ts";
import { useT } from "./i18n.ts";
import { droppedFile } from "./pick.ts";

/** Files can be dropped anywhere on the page: images and videos go on the picture, where it says so. */
export function DropArea({ onArrange }: { onArrange: () => void }) {
  const [over, setOver] = useState(false);
  const isOpen = useSession((s) => s.source !== null);
  const arrange = useRef(onArrange);
  arrange.current = onArrange;
  const m = useT();

  useEffect(() => {
    const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes("Files") ?? false;
    const onDragOver = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      setOver(true);
    };
    const onDragLeave = (e: DragEvent) => {
      if (!e.relatedTarget) setOver(false);
    };
    const onDrop = (e: DragEvent) => {
      if (!e.dataTransfer || !hasFiles(e)) return;
      e.preventDefault();
      setOver(false);
      const { project, source } = session.get();
      const files = [...e.dataTransfer.files];
      // A saved transcript whose recording isn't open gets it back.
      if (!source && files.length === 1 && files[0].size === project?.size) return void droppedFile(e.dataTransfer).then((file) => file && attachFile(file));
      arrange.current();
      void addFiles(files);
    };
    addEventListener("dragover", onDragOver);
    addEventListener("dragleave", onDragLeave);
    addEventListener("drop", onDrop);
    return () => {
      removeEventListener("dragover", onDragOver);
      removeEventListener("dragleave", onDragLeave);
      removeEventListener("drop", onDrop);
    };
  }, []);

  if (!over) return null;
  return <div className="pointer-events-none absolute inset-0 grid place-items-center rounded-lg border-2 border-dashed border-kumo-brand bg-black/80 p-6 text-center text-balance text-white">{isOpen ? m.layersDrop : m.layersDropAll}</div>;
}
