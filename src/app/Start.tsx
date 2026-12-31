import { Button, Checkbox, cn, LayerCard, Link, Loader } from "@cloudflare/kumo";
import { FileAudioIcon, FileVideoIcon, TrashIcon, UploadSimpleIcon } from "@phosphor-icons/react";
import { type DragEvent, useEffect, useState } from "react";
import { clock } from "../export/plain.ts";
import { missingBytes } from "../models/models.ts";
import { LANG_NAMES, LANGS, type Lang } from "../pipeline/types.ts";
import { deleteProject, listProjects, loadSettings, openProject, saveProject, type Summary } from "../state/library.ts";
import { isUnfinished, openSaved, startTranscription } from "../state/session.ts";
import { IconButton, megabytes, ModeButton, showError, toasts } from "./parts.tsx";
import { chooseFile, problemWith } from "./pick.ts";

export function Start() {
  return (
    <div className="min-h-dvh">
      <header className="flex h-14 items-center justify-between px-4 sm:px-6">
        <span className="flex items-center gap-2.5 font-medium">
          <img src={`${import.meta.env.BASE_URL}icon.svg`} alt="" className="size-6" />
          Kajian Transcriber
        </span>
        <ModeButton />
      </header>
      <main className="mx-auto flex max-w-152 flex-col gap-10 px-4 pt-[clamp(1.5rem,8vh,5rem)] pb-16">
        <div className="flex flex-col gap-6">
          <div className="flex flex-col gap-2">
            <h1 className="text-2xl font-semibold tracking-tight text-balance">Turn a kajian into text and subtitles</h1>
            <p className="text-lg text-pretty text-kumo-subtle">
              For recordings that mix Indonesian, Arabic and English. Your file stays on this device: nothing is uploaded.
            </p>
          </div>
          <NewTranscript />
        </div>
        <Saved />
        <footer className="text-xs text-kumo-subtle">
          <Link variant="current" href={`${import.meta.env.BASE_URL}licenses.txt`} target="_blank">
            Licenses
          </Link>
        </footer>
      </main>
    </div>
  );
}

function NewTranscript() {
  const [file, setFile] = useState<File | null>(null);
  const [langs, setLangs] = useState<Lang[]>(() => loadSettings().langs);
  const [over, setOver] = useState(false);
  const missing = useMissingModels(langs);

  const choose = async (chosen: File | undefined) => {
    if (!chosen) return;
    const problem = await problemWith(chosen);
    if (problem) showError("This file can’t be used", problem);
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
    void choose(e.dataTransfer.files[0]);
  };
  const FileIcon = file?.type.startsWith("video/") ? FileVideoIcon : FileAudioIcon;

  return (
    <LayerCard>
      <LayerCard.Primary className="flex flex-col gap-5 p-4 sm:p-5">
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
                Change
              </Button>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-3 px-4 py-9 text-center">
              <Button variant="primary" size="lg" icon={UploadSimpleIcon} onClick={() => chooseFile(choose)}>
                Choose a recording
              </Button>
              <p className="text-sm text-balance text-kumo-subtle">
                <span className="pointer-coarse:hidden">Or drop it here. </span>Audio and video both work: MP3, M4A, WAV, MP4, MOV, MKV and more.
              </p>
            </div>
          )}
        </div>
        <Checkbox.Group
          legend="Languages in the recording"
          orientation="horizontal"
          className="[&>div]:gap-x-5"
          value={langs}
          onValueChange={(value) => setLangs(LANGS.filter((l) => value.includes(l)))}
        >
          {LANGS.map((lang) => (
            <Checkbox.Item key={lang} value={lang} label={LANG_NAMES[lang]} />
          ))}
        </Checkbox.Group>
      </LayerCard.Primary>
      <LayerCard.Secondary className="my-0 flex items-center justify-between gap-4 px-4 py-3 sm:px-5">
        <p className="text-sm font-normal text-pretty text-kumo-subtle">
          {missing === null ? "" : missing > 0 ? `Speech models are downloaded once: ${megabytes(missing)}.` : "The speech models are on this device."}
        </p>
        <Button variant="primary" className="shrink-0" disabled={!file || langs.length === 0} onClick={() => file && void startTranscription(file, langs)}>
          Transcribe
        </Button>
      </LayerCard.Secondary>
    </LayerCard>
  );
}

/** Bytes to download before these languages can be transcribed; null while that is being looked up. */
function useMissingModels(langs: Lang[]): number | null {
  const [missing, setMissing] = useState<number | null>(null);
  useEffect(() => {
    let current = true;
    missingBytes([...langs, "vad"]).then(
      (n) => current && setMissing(n),
      () => {},
    );
    return () => {
      current = false;
    };
  }, [langs]);
  return missing;
}

function Saved() {
  const [list, setList] = useState<Summary[] | null>(null);
  const [opening, setOpening] = useState<string | null>(null);
  const refresh = () => void listProjects().then(setList);
  useEffect(refresh, []);
  if (!list?.length) return null;

  const remove = async ({ id, name }: Summary) => {
    const project = await openProject(id);
    await deleteProject(id);
    refresh();
    toasts.add({
      title: `Deleted “${name}”`,
      actions: project && [{ children: "Undo", size: "sm", variant: "secondary", onClick: () => void saveProject(project).then(refresh) }],
    });
  };
  const open = (id: string) => {
    setOpening(id);
    openSaved(id).catch((error) => {
      setOpening(null);
      showError("The transcript could not be opened", error);
    });
  };

  return (
    <section className="flex flex-col gap-3">
      <h2 className="font-medium">Transcripts on this device</h2>
      <ul className="overflow-hidden rounded-lg bg-kumo-base ring ring-kumo-hairline">
        {list.map((item) => {
          return (
            <li key={item.id} className="flex items-center gap-2 border-t border-kumo-hairline pe-2 first:border-t-0 hover:bg-kumo-tint">
              <button type="button" className="min-w-0 flex-1 cursor-pointer px-4 py-3 text-start outline-kumo-focus focus-visible:outline-2 focus-visible:-outline-offset-2" onClick={() => open(item.id)}>
                <span className="block truncate font-medium">{item.name}</span>
                <span className="block text-sm text-kumo-subtle">
                  {new Date(item.created).toLocaleDateString("en", { day: "numeric", month: "short", year: "numeric" })}
                  {" · "}
                  {isUnfinished(item) ? `${clock(item.heard)} of ${clock(item.duration)} transcribed` : clock(item.duration)}
                  {" · "}
                  {item.words.toLocaleString("en")} words
                </span>
              </button>
              {opening === item.id ? (
                <span className="p-2">
                  <Loader size={16} />
                </span>
              ) : (
                <IconButton
                  size="sm"
                  label={`Delete ${item.name}`}
                  icon={TrashIcon}
                  onClick={() => remove(item).catch((error) => showError("The transcript could not be deleted", error))}
                />
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
