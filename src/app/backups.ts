import { clock } from "../export/plain.ts";
import { BACKUP, BackupError, fromBackup, toBackup } from "../state/backup.ts";
import { heardOf } from "../state/cut.ts";
import type { Project } from "../state/library.ts";
import { isUnfinished, openBackup } from "../state/session.ts";
import { download, fileNameOf } from "./download.ts";
import { t } from "./i18n.ts";
import { showError, toasts } from "./parts.tsx";
import { chooseAny } from "./pick.ts";

// Taking a transcript along as a file, and opening it again, and saying how that went.

export async function saveBackup(project: Project) {
  const name = fileNameOf(project.name, BACKUP);
  try {
    download(await toBackup(project), name);
  } catch (error) {
    return showError(t().saveFailedTitle, error);
  }
  const m = t();
  toasts.add({ title: m.savedFile(name), description: [isUnfinished(project) && m.partialExportNote(clock(heardOf(project))), m.backupNote].filter(Boolean).join(" ") });
}

export async function restoreBackup(file: File) {
  try {
    const { isCopy, kept } = await openBackup(await fromBackup(file), t().copyOf);
    const m = t();
    toasts.add({ title: m.restored(file.name), description: isCopy ? m.restoredCopy : undefined });
    await kept.catch(() => showError(m.addNotKeptTitle(file.name), m.addNotKeptDesc));
  } catch (error) {
    showError(t().restoreFailedTitle, error instanceof BackupError ? t().backupProblems[error.reason] : error);
  }
}

/** Any file can be chosen: phones don't know what kind a backup is, and wouldn't offer it. */
export const chooseBackup = () => chooseAny(([file]) => void restoreBackup(file));
