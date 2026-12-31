import { Button, Checkbox, cn, LayerCard, Loader, Tabs } from "@cloudflare/kumo";
import { FileAudioIcon, FileVideoIcon, TrashIcon, UploadSimpleIcon } from "@phosphor-icons/react";
import { type DragEvent, useEffect, useState } from "react";
import { clock } from "../export/plain.ts";
import { modelsFor } from "../asr/transcribe.ts";
import { missingBytes } from "../models/models.ts";
import { LANGS, type Lang } from "../pipeline/types.ts";
import { deleteProject, listProjects, loadSettings, type Mode, openProject, saveProject, saveSettings, type Summary } from "../state/library.ts";
import { isUnfinished, openSaved, startTranscription } from "../state/session.ts";
import { useT } from "./i18n.ts";
import { IconButton, megabytes, Row, showError, toasts } from "./parts.tsx";
import { chooseFile, droppedFile, problemWith } from "./pick.ts";
import { SiteFooter, SiteHeader } from "./site.tsx";
import { SurahPicker } from "./SurahPicker.tsx";

export function Start() {
  const [mode, setMode] = useState<Mode>(() => loadSettings().mode);
  const m = useT();
  return (
    <div className="min-h-dvh">
      <SiteHeader />
      <main className="mx-auto flex max-w-152 flex-col gap-10 px-4 pt-[clamp(1.5rem,8vh,5rem)] pb-16">
        <div className="flex flex-col gap-6">
          <div className="flex flex-col gap-2">
            <h1 className="text-2xl font-semibold tracking-tight text-balance">{mode === "murottal" ? m.murottalTitle : m.startTitle}</h1>
            <p className="text-lg text-pretty text-kumo-subtle">{mode === "murottal" ? m.murottalLead : m.startLead}</p>
          </div>
          <NewTranscript
            mode={mode}
            onMode={(mode) => {
              setMode(mode);
              saveSettings({ mode });
            }}
          />
        </div>
        <Saved />
        <SiteFooter />
      </main>
    </div>
  );
}

function NewTranscript({ mode, onMode }: { mode: Mode; onMode: (mode: Mode) => void }) {
  const recited = mode === "murottal";
  const [file, setFile] = useState<File | null>(null);
  const [langs, setLangs] = useState<Lang[]>(() => loadSettings().langs);
  const [fast, setFast] = useState<boolean>(() => loadSettings().fast);
  const [surah, setSurah] = useState<number>();
  const [over, setOver] = useState(false);
  const missing = useMissingModels(recited ? ARABIC : langs, recited);
  const m = useT();

  const choose = async (chosen: File | undefined) => {
    if (!chosen) return;
    const problem = await problemWith(chosen);
    if (problem) showError(m.fileUnusableTitle, problem);
    else setFile(chosen);
  };
  // A file that misses the box would otherwise replace the page.
  useEffect(() => {
    const stop = (e: globalThis.DragEvent) => e.preventDefault();
    addEventListener("dragover", stop);
    addEventListener("drop", stop);
    return () => {
      removeEventListener("dragover", stop);
      removeEventListener("drop", stop);
    };
  }, []);
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    void droppedFile(e.dataTransfer).then(choose);
  };
  const FileIcon = file?.type.startsWith("video/") ? FileVideoIcon : FileAudioIcon;

  return (
    <LayerCard>
      <LayerCard.Primary className="flex flex-col gap-5 p-4 sm:p-5">
        <Tabs
          aria-label={m.modeAria}
          className="w-full"
          listClassName="w-full [&>[role=tab]]:flex-1 [&>[role=tab]]:justify-center"
          tabs={[
            { value: "kajian", label: m.modes.kajian },
            { value: "murottal", label: m.modes.murottal },
          ]}
          value={mode}
          onValueChange={(value) => onMode(value as Mode)}
        />
        <div
          className={cn("rounded-lg border border-dashed border-kumo-line transition-colors", over && "border-kumo-brand bg-kumo-brand/8", file && "border-solid")}
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={onDrop}
        >
          {file ? (
            <div className="flex items-center gap-3 p-3">
              <FileIcon size={28} className="shrink-0 text-kumo-subtle" aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{file.name}</p>
                <p className="text-sm text-kumo-subtle">{megabytes(file.size)}</p>
              </div>
              <Button size="sm" onClick={() => chooseFile(choose)}>
                {m.changeFile}
              </Button>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-3 px-4 py-9 text-center">
              <Button variant="primary" size="lg" icon={UploadSimpleIcon} onClick={() => chooseFile(choose)}>
                {m.chooseARecording}
              </Button>
              <p className="text-sm text-balance text-kumo-subtle">
                <span className="pointer-coarse:hidden">{m.dropHintPrefix}</span>
                {m.dropHintFormats}
              </p>
            </div>
          )}
        </div>
        {recited ? (
          <Row label={m.surahLabel}>
            <SurahPicker any className="w-56" label={m.surahLabel} value={surah} onChange={setSurah} />
          </Row>
        ) : (
          <Checkbox.Group
            legend={m.languagesLegend}
            orientation="horizontal"
            className="[&>div]:gap-x-5"
            value={langs}
            onValueChange={(value) => setLangs(LANGS.filter((l) => value.includes(l)))}
          >
            {LANGS.map((lang) => (
              <Checkbox.Item key={lang} value={lang} label={m.langs[lang]} />
            ))}
          </Checkbox.Group>
        )}
        <Row label={m.transcribeModeLabel}>
          <Tabs
            size="sm"
            aria-label={m.transcribeModeAria}
            tabs={[
              { value: "accurate", label: m.transcribeModeAccurate },
              { value: "fast", label: m.transcribeModeFast },
            ]}
            value={fast ? "fast" : "accurate"}
            onValueChange={(value) => setFast(value === "fast")}
          />
        </Row>
      </LayerCard.Primary>
      <LayerCard.Secondary className="my-0 flex items-center justify-between gap-4 px-4 py-3 sm:px-5">
        <p className="text-sm font-normal text-pretty text-kumo-subtle">
          {missing === null ? "" : missing > 0 ? m.modelsDownloadOnce(megabytes(missing)) : m.modelsReady}
        </p>
        <Button
          variant="primary"
          className="shrink-0"
          disabled={!file || (!recited && langs.length === 0)}
          onClick={() => file && void startTranscription(file, { mode, langs, fast, surah })}
        >
          {m.transcribe}
        </Button>
      </LayerCard.Secondary>
    </LayerCard>
  );
}

const ARABIC: Lang[] = ["ar"];

/** Bytes to download before these languages can be transcribed; null while that is being looked up. */
function useMissingModels(langs: Lang[], recited: boolean): number | null {
  const [missing, setMissing] = useState<number | null>(null);
  useEffect(() => {
    let current = true;
    missingBytes(modelsFor(langs, recited)).then(
      (n) => current && setMissing(n),
      () => {},
    );
    return () => {
      current = false;
    };
  }, [langs, recited]);
  return missing;
}

function Saved() {
  const [list, setList] = useState<Summary[] | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const m = useT();
  const refresh = () => void listProjects().then(setList);
  useEffect(refresh, []);
  if (!list?.length) return null;

  const remove = async ({ id, name }: Summary) => {
    const project = await openProject(id);
    await deleteProject(id);
    refresh();
    toasts.add({
      title: m.deletedToast(name),
      actions: project && [{ children: m.undo, size: "sm", variant: "secondary", onClick: () => void saveProject(project).then(refresh) }],
    });
  };
  const open = (id: string) => {
    setOpening(id);
    openSaved(id).catch((error) => {
      setOpening(null);
      showError(m.openFailedTitle, error);
    });
  };

  return (
    <section className="flex flex-col gap-3">
      <h2 className="font-medium">{m.savedHeading}</h2>
      <ul className="overflow-hidden rounded-lg bg-kumo-base ring ring-kumo-hairline">
        {list.map((item) => {
          return (
            <li key={item.id} className="flex items-center gap-2 border-t border-kumo-hairline pe-2 first:border-t-0 hover:bg-kumo-tint">
              <button type="button" className="min-w-0 flex-1 cursor-pointer px-4 py-3 text-start outline-kumo-focus focus-visible:outline-2 focus-visible:-outline-offset-2" onClick={() => open(item.id)}>
                <span className="block truncate font-medium">{item.name}</span>
                <span className="block text-sm text-kumo-subtle">
                  {new Date(item.created).toLocaleDateString(m.langTag, { day: "numeric", month: "short", year: "numeric" })}
                  {" · "}
                  {isUnfinished(item) ? m.savedTranscribedOf(clock(item.heard), clock(item.duration)) : clock(item.duration)}
                  {" · "}
                  {item.mode === "murottal" ? m.modes.murottal : m.savedWords(item.words.toLocaleString(m.langTag))}
                </span>
              </button>
              {opening === item.id ? (
                <span className="p-2">
                  <Loader size={16} />
                </span>
              ) : (
                <IconButton
                  size="sm"
                  label={m.deleteItem(item.name)}
                  icon={TrashIcon}
                  onClick={() => remove(item).catch((error) => showError(m.deleteFailedTitle, error))}
                />
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
