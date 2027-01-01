import { attachFile, session, useSession } from "../state/session.ts";
import { addFiles } from "./arranging.ts";
import { useT } from "./i18n.ts";
import { droppedFile, useDrop } from "./pick.ts";

/** Files can be dropped anywhere on the page: images and videos go on the picture, where it says so. */
export function DropArea({ onArrange }: { onArrange: () => void }) {
  const isOpen = useSession((s) => s.source !== null);
  const m = useT();
  const isOver = useDrop((dropped) => {
    const { project, source } = session.get();
    const files = [...dropped.files];
    // A saved transcript whose recording isn't open gets it back.
    if (!source && files.length === 1 && files[0].size === project?.size) return void droppedFile(dropped).then((file) => file && attachFile(file));
    onArrange();
    void addFiles(files);
  });

  if (!isOver) return null;
  return <div className="appear pointer-events-none absolute inset-0 grid place-items-center rounded-lg border-2 border-dashed border-kumo-brand bg-black/80 p-6 text-center text-balance text-white [--from:0]">{isOpen ? m.layersDrop : m.layersDropAll}</div>;
}
