import { Button, cn, LayerCard, Loader, Tabs } from "@cloudflare/kumo";
import { useEffect, useState } from "react";
import { clock } from "../export/plain.ts";
import type { Lang } from "../pipeline/types.ts";
import { isBackup } from "../state/backup.ts";
import { clearFiles } from "../state/files.ts";
import { deleteProject, listProjects, loadSettings, type Mode, openProject, type Project, projectIds, saveProject, saveSettings, type Summary } from "../state/library.ts";
import { isUnfinished, openSaved, startTranscription } from "../state/session.ts";
import { chooseBackup, restoreBackup, saveBackup } from "./backups.ts";
import { ARABIC, LanguagePicker, SpeedPicker, useModelNote } from "./hearing.tsx";
import { useT } from "./i18n.ts";
import { AudioIcon, BackupIcon, BookIcon, RestoreIcon, TextFileIcon, TrashIcon, UploadIcon, VideoIcon } from "./icons.tsx";
import { IconButton, megabytes, Row, showError, toasts } from "./parts.tsx";
import { chooseFile, droppedFile, problemWith, useDrop } from "./pick.ts";
import { SiteFooter, SiteHeader } from "./site.tsx";
import { SurahPicker } from "./SurahPicker.tsx";

/** Whether this page was seen. Its parts come in one after the other, but only once: who comes back to it wants to go on. */
let wasSeen = false;

export function Start() {
  const [mode, setMode] = useState<Mode>(() => loadSettings().mode);
  const [isNew] = useState(!wasSeen);
  useEffect(() => {
    wasSeen = true;
  }, []);
  const m = useT();
  return (
    <div className="min-h-dvh">
      <SiteHeader />
      <main data-new={isNew || undefined} className="mx-auto flex max-w-152 flex-col gap-10 px-4 pt-[clamp(1.5rem,8vh,5rem)] pb-16">
        <div className="flex flex-col gap-6">
          <div className="flex flex-col gap-2 in-data-new:arrive">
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
  const models = useModelNote(recited ? ARABIC : langs, recited);
  const m = useT();

  const choose = async (chosen: File | undefined) => {
    if (!chosen) return;
    if (await isBackup(chosen)) return void restoreBackup(chosen);
    const problem = await problemWith(chosen);
    if (problem) showError(m.fileUnusableTitle, problem);
    else setFile(chosen);
  };
  const isOver = useDrop((dropped) => void droppedFile(dropped).then(choose));
  const FileIcon = file?.type.startsWith("video/") ? VideoIcon : AudioIcon;

  return (
    <LayerCard className="[--after:60ms] in-data-new:arrive">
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
        <div className={cn("rounded-lg border border-dashed border-kumo-line transition-colors", isOver && "border-kumo-brand bg-kumo-brand/8", file && "border-solid")}>
          {file ? (
            <div className="appear flex items-center gap-3 p-3">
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
              <Button variant="primary" size="lg" icon={UploadIcon} onClick={() => chooseFile(choose)}>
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
          <LanguagePicker value={langs} onChange={setLangs} />
        )}
        <SpeedPicker fast={fast} onChange={setFast} />
      </LayerCard.Primary>
      <LayerCard.Secondary className="my-0 flex items-center justify-between gap-4 px-4 py-3 sm:px-5">
        <p className="text-sm font-normal text-pretty text-kumo-subtle">
          {models}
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

function Saved() {
  const [list, setList] = useState<Summary[] | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const m = useT();
  const refresh = () => void listProjects().then(setList);
  useEffect(refresh, []);
  if (!list) return null;

  const remove = async ({ id, name }: Summary) => {
    const project = await openProject(id);
    await deleteProject(id);
    refresh();
    let isBack = false;
    const restore = () => {
      isBack = true;
      void saveProject(project as Project).then(refresh);
    };
    toasts.add({
      title: m.deletedToast(name),
      actions: project && [{ children: m.undo, size: "sm", variant: "secondary", onClick: restore }],
      // As long as it can come back, the images and videos on it stay; also when it came back from a backup.
      onRemove: () => void (isBack || projectIds().then((ids) => (ids.has(id) ? undefined : clearFiles(id))).catch(() => {})),
    });
  };
  const open = (id: string) => {
    setOpening(id);
    openSaved(id).catch((error) => {
      setOpening(null);
      showError(m.openFailedTitle, error);
    });
  };

  const backUp = async ({ id }: Summary) => {
    const project = await openProject(id);
    if (project) await saveBackup(project);
  };
  const openButton = (
    <Button size="sm" className="shrink-0" icon={RestoreIcon} onClick={chooseBackup}>
      {m.openBackup}
    </Button>
  );

  if (list.length === 0) {
    return (
      <section className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 [--after:110ms] in-data-new:arrive">
        <p className="text-sm text-pretty text-kumo-subtle">{m.backupHint}</p>
        {openButton}
      </section>
    );
  }
  return (
    <section className="flex flex-col gap-3 [--after:110ms] in-data-new:arrive">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <h2 className="font-medium">{m.savedHeading}</h2>
        {openButton}
      </div>
      <ul className="overflow-hidden rounded-lg bg-kumo-base ring ring-kumo-hairline">
        {list.map((item) => {
          const KindIcon = item.mode === "murottal" ? BookIcon : TextFileIcon;
          return (
            <li key={item.id} className="flex items-center gap-2 border-t border-kumo-hairline pe-2 first:border-t-0 hover:bg-kumo-tint has-[>:first-child:active]:bg-kumo-fill">
              <button type="button" className="flex min-w-0 flex-1 cursor-pointer items-center gap-3 px-4 py-3 text-start outline-kumo-focus focus-visible:outline-2 focus-visible:-outline-offset-2" onClick={() => open(item.id)}>
                <KindIcon size={20} className="text-kumo-subtle" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{item.name}</span>
                  <span className="block text-sm text-kumo-subtle">
                    {new Date(item.created).toLocaleDateString(m.langTag, { day: "numeric", month: "short", year: "numeric" })}
                    {" · "}
                    {isUnfinished(item) ? m.savedTranscribedOf(clock(item.heard), clock(item.duration)) : clock(item.duration)}
                    {" · "}
                    {item.mode === "murottal" ? m.modes.murottal : m.savedWords(item.words.toLocaleString(m.langTag))}
                  </span>
                </span>
              </button>
              {opening === item.id ? (
                <span className="p-2">
                  <Loader size={16} />
                </span>
              ) : (
                <span className="flex">
                  <IconButton
                    size="sm"
                    className="pointer-coarse:size-10"
                    label={m.backUp(item.name)}
                    icon={BackupIcon}
                    onClick={() => backUp(item).catch((error) => showError(m.saveFailedTitle, error))}
                  />
                  <IconButton
                    size="sm"
                    className="pointer-coarse:size-10"
                    label={m.deleteItem(item.name)}
                    icon={TrashIcon}
                    onClick={() => remove(item).catch((error) => showError(m.deleteFailedTitle, error))}
                  />
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
