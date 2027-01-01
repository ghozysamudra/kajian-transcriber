import { Button, Dialog, Tabs } from "@cloudflare/kumo";
import { useEffect, useState } from "react";
import { clock } from "../export/plain.ts";
import type { Lang } from "../pipeline/types.ts";
import { cutPartsOf, partAt } from "../state/cut.ts";
import { loadSettings } from "../state/library.ts";
import { type AgainOptions, regenerate, session, useSession } from "../state/session.ts";
import { currentPart } from "./cutting.ts";
import { ARABIC, LanguagePicker, SpeedPicker, useModelNote } from "./hearing.tsx";
import { t, useT } from "./i18n.ts";
import { Row, showError, toasts, undoable } from "./parts.tsx";
import { Relink } from "./Relink.tsx";
import { SurahPicker } from "./SurahPicker.tsx";

/** Hears the recording again, and says how it went. */
async function hear(options: AgainOptions) {
  const id = session.get().project?.id;
  try {
    const result = await regenerate(options);
    const { project } = session.get();
    if (!project || project.id !== id) return;
    const m = t();
    if (result === "stopped") toasts.add({ title: m.textUnchanged });
    else if (result === "nothing") toasts.add({ title: m.textUnchanged, description: m.regeneratedNothing });
    // Of a recitation, the verses are still found; then it's said how many there are.
    else if (!project.murottal) undoable(m.regenerated);
  } catch (error) {
    if (session.get().project?.id === id) showError(t().textUnchanged, error);
  }
}

/** Asks what is heard again, and in which languages. */
export function RegenerateDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const m = useT();
  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog size="sm" className="p-6">
        <Dialog.Title className="text-lg font-semibold">{m.regenerate}</Dialog.Title>
        <Dialog.Description className="mt-1 text-sm text-pretty text-kumo-subtle">{m.regenerateDesc}</Dialog.Description>
        {open && <Choices onDone={() => onOpenChange(false)} />}
      </Dialog>
    </Dialog.Root>
  );
}

function Choices({ onDone }: { onDone: () => void }) {
  const project = useSession((s) => s.project);
  const hasSource = useSession((s) => s.source !== null);
  const [langs, setLangs] = useState<Lang[]>(project?.langs ?? []);
  const [fast, setFast] = useState(() => loadSettings().fast);
  const [surah, setSurah] = useState(project?.murottal?.surah);
  const [part] = useState(currentPart);
  const [onlyPart, setOnlyPart] = useState(false);
  const recited = project?.murottal !== undefined;
  const models = useModelNote(recited ? ARABIC : langs, recited);
  const m = useT();
  useEffect(() => {
    if (!project) onDone();
  }, [project, onDone]);
  if (!project) return null;

  // Verses are found in the whole recitation: one of them may go on in the next part.
  const canChoose = !recited && (project.clips?.length ?? 1) > 1;
  const { start, end } = partAt(project, part);
  const notes = [
    canChoose && onlyPart && m.regeneratePartNote(clock(start), clock(end)),
    cutPartsOf(project).length > 0 && !onlyPart && m.regenerateSkips,
    Object.keys(project.translations ?? {}).length > 0 && m.regenerateTranslations,
    models,
  ].filter(Boolean);
  const begin = () => {
    void hear({ langs: recited ? ARABIC : langs, fast, surah, part: canChoose && onlyPart ? part : undefined });
    onDone();
  };

  return (
    <>
      {hasSource ? (
        <div className="mt-5 flex flex-col gap-5">
          {canChoose && (
            <Row label={m.regenerateScope}>
              <Tabs
                size="sm"
                aria-label={m.regenerateScope}
                tabs={[
                  { value: "all", label: m.regenerateAll },
                  { value: "part", label: m.regeneratePart },
                ]}
                value={onlyPart ? "part" : "all"}
                onValueChange={(value) => setOnlyPart(value === "part")}
              />
            </Row>
          )}
          {recited ? (
            <Row label={m.surahLabel}>
              <SurahPicker any size="sm" className="w-52" label={m.surahLabel} value={surah} onChange={setSurah} />
            </Row>
          ) : (
            <LanguagePicker value={langs} onChange={setLangs} />
          )}
          <SpeedPicker fast={fast} onChange={setFast} />
          {notes.length > 0 && <p className="text-sm text-pretty text-kumo-subtle">{notes.join(" ")}</p>}
        </div>
      ) : (
        <div className="mt-4 flex flex-col items-start gap-3 rounded-lg bg-kumo-tint p-4 text-sm text-kumo-subtle">
          <Relink note={m.regenerateChooseAgain} className="text-pretty" />
        </div>
      )}
      <div className="mt-6 flex justify-end gap-2">
        <Dialog.Close render={<Button variant="secondary">{m.cancel}</Button>} />
        {hasSource && (
          <Button variant="primary" disabled={!recited && langs.length === 0} onClick={begin}>
            {m.regenerateStart}
          </Button>
        )}
      </div>
    </>
  );
}
