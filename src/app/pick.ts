import { useEffect, useRef, useState } from "react";
import { type FileLink, rememberLink } from "../state/link.ts";
import { t } from "./i18n.ts";

/** What the file dialog offers. Phones only offer the photo library for "video/*", so the extensions are named too. */
const ACCEPT =
  "audio/*,video/*,.mp3,.m4a,.aac,.wav,.flac,.ogg,.oga,.opus,.mp4,.m4v,.mov,.mkv,.webm,.mts,.m2ts,.ts,.3gp";

/** Formats of Windows, and of old phones and discs, that no browser can read, by how their files begin. */
const UNREADABLE: readonly [name: string, start: RegExp][] = [
  ["AVI", /^RIFF....AVI/s],
  ["WMV / WMA", /^0&²u/],
  ["FLV", /^FLV/],
  ["MPG / VOB", /^\0\0\x01º/],
  ["RealMedia", /^\.RMF/],
  ["AMR", /^#!AMR/],
];

/** What is wrong with a file, as far as its type and its first bytes tell. Names say little: WhatsApp calls MP3 .mpeg. */
export async function problemWith(file: File): Promise<string | null> {
  const m = t();
  const listed = ACCEPT.split(",").some((ext) => ext.startsWith(".") && file.name.toLowerCase().endsWith(ext));
  if (file.type && !/^(audio|video)\//.test(file.type) && !listed) return m.fileNotMedia(file.name);
  try {
    const start = new TextDecoder("latin1").decode(await file.slice(0, 16).arrayBuffer());
    const format = UNREADABLE.find(([, pattern]) => pattern.test(start))?.[0];
    return format ? m.fileFormatUnsupported(format) : null;
  } catch {
    return m.fileUnopenable(file.name);
  }
}

type OpenPicker = (options: { types: { description?: string; accept: Record<string, string[]> }[] }) => Promise<FileLink[]>;

/** Asks for a recording with the file dialog; one that gives a link to the file, where the browser has it. */
export function chooseFile(onFile: (file: File) => void) {
  const picker = (window as unknown as { showOpenFilePicker?: OpenPicker }).showOpenFilePicker;
  const withInput = () => chooseWithInput(ACCEPT, false, ([file]) => onFile(file));
  if (!picker) return withInput();
  const extensions = ACCEPT.split(",").filter((type) => type.startsWith("."));
  picker({ types: [{ accept: { "audio/*": extensions, "video/*": extensions } }] })
    .then(async ([link]) => {
      const file = await link.getFile();
      rememberLink(file, link);
      return file;
    })
    .then(onFile, (error: unknown) => {
      // AbortError: the user closed the dialog.
      if (!(error instanceof DOMException && error.name === "AbortError")) withInput();
    });
}

/** What can be put on the picture. */
const ADDED = { image: "image/*,.svg", video: "video/*,.mp4,.m4v,.mov,.mkv,.webm" } as const;

/** Asks for images or videos to put on the picture, or for only one. */
export const chooseAdded = (kind: keyof typeof ADDED, onFiles: (files: File[]) => void, isMany = true) => chooseWithInput(ADDED[kind], isMany, onFiles);

/** Asks for a file of any kind. */
export const chooseAny = (onFiles: (files: File[]) => void) => chooseWithInput("", false, onFiles);

/** The dropped file. Has to be called while the drop event is handled. */
export async function droppedFile(data: DataTransfer): Promise<File | undefined> {
  const file = data.files[0];
  const item = [...data.items].find((i) => i.kind === "file") as (DataTransferItem & { getAsFileSystemHandle?(): Promise<FileSystemHandle | null> }) | undefined;
  const link = await item?.getAsFileSystemHandle?.().catch(() => null);
  if (file && link?.kind === "file") rememberLink(file, link as FileLink);
  return file;
}

/** Takes files that are dropped anywhere on the page, which they would otherwise replace. True while they are above it. */
export function useDrop(onDrop: (dropped: DataTransfer, at: { x: number; y: number }) => void): boolean {
  const [isOver, setOver] = useState(false);
  const latest = useRef(onDrop);
  latest.current = onDrop;
  useEffect(() => {
    const hasFiles = (e: DragEvent) => e.dataTransfer?.types.includes("Files") ?? false;
    const over = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      setOver(true);
    };
    const leave = (e: DragEvent) => {
      if (!e.relatedTarget) setOver(false);
    };
    const drop = (e: DragEvent) => {
      if (!e.dataTransfer || !hasFiles(e)) return;
      e.preventDefault();
      setOver(false);
      latest.current(e.dataTransfer, { x: e.clientX, y: e.clientY });
    };
    addEventListener("dragover", over);
    addEventListener("dragleave", leave);
    addEventListener("drop", drop);
    return () => {
      removeEventListener("dragover", over);
      removeEventListener("dragleave", leave);
      removeEventListener("drop", drop);
    };
  }, []);
  return isOver;
}

function chooseWithInput(accept: string, isMany: boolean, onFiles: (files: File[]) => void) {
  const input = document.createElement("input");
  Object.assign(input, { type: "file", accept, multiple: isMany, hidden: true });
  input.onchange = () => {
    const files = [...(input.files ?? [])];
    input.remove();
    if (files.length > 0) onFiles(files);
  };
  input.oncancel = () => input.remove();
  document.body.append(input);
  input.click();
}
