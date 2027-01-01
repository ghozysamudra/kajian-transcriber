import { type Project, projectIds } from "./library.ts";
import { createStore } from "./store.ts";

// The images and videos that were added to recordings. They are kept in the browser, unlike the recordings themselves:
// most are small, and nobody wants to choose each of them again after a reload. Like the models they are in the cache
// storage, not with the transcripts: Safari can't put files into a database in private windows.

const CACHE = "kajian-files";
/** Says when a file was kept. */
const SINCE = "x-since";
const DAY = 86_400_000;

/** Fails where there is none: browsers offer it only on https and localhost. */
const openCache = async () => caches.open(CACHE);

const pathOf = (project: string, id: string) => `/added/${project}/${id}`;

interface Kept {
  request: Request;
  project: string;
  id: string;
}

async function kept(cache: Cache): Promise<Kept[]> {
  return (await cache.keys()).map((request) => {
    const [project, id] = new URL(request.url).pathname.split("/").slice(-2);
    return { request, project, id };
  });
}

/** Deletes files that belong to nothing, but none that another page may have just added: that says what for only later. */
async function deleteLost(cache: Cache, isLost: (file: Kept) => boolean) {
  for (const file of (await kept(cache)).filter(isLost)) {
    const since = Number((await cache.match(file.request))?.headers.get(SINCE));
    if (since < Date.now() - DAY) await cache.delete(file.request);
  }
}

export interface LayerFile {
  blob: Blob;
  /** For elements that show it. */
  url: string;
}

/** The files of the project that is open, by their names; null: it isn't there any more. */
export const files = createStore<{ loaded: Record<string, LayerFile | null> }>({ loaded: {} });

const use = (id: string, blob: Blob | null) => files.set({ loaded: { ...files.get().loaded, [id]: blob && { blob, url: URL.createObjectURL(blob) } } });

/** Uses a file, and keeps it with the project. Fails when the browser has no room for it: then it lasts as long as the page. */
export async function keepFile(project: string, id: string, blob: Blob) {
  use(id, blob);
  const cache = await openCache();
  await cache.put(pathOf(project, id), new Response(blob, { headers: { [SINCE]: String(Date.now()) } }));
}

/** Gets the files of a project that was opened, and deletes those that a page left behind when it was closed. */
export async function openFiles(project: string, inUse: readonly string[], isCurrent: () => boolean) {
  const cache = await openCache().catch(() => null);
  for (const id of inUse) {
    const blob = await cache?.match(pathOf(project, id)).then((found) => found?.blob()).catch(() => null);
    if (!isCurrent()) return;
    if (!(id in files.get().loaded)) use(id, blob ?? null);
  }
  if (cache) await deleteLost(cache, (file) => file.project === project && !inUse.includes(file.id)).catch(() => {});
}

/** The files that a project uses now, as far as they are still there. It doesn't have to be open. */
export async function addedFiles({ id, layers }: Pick<Project, "id" | "layers">): Promise<Map<string, Blob>> {
  const { loaded } = files.get();
  const cache = await openCache().catch(() => null);
  const found = new Map<string, Blob>();
  for (const { file } of layers ?? []) {
    if (!file || found.has(file)) continue;
    const blob = loaded[file]?.blob ?? (await cache?.match(pathOf(id, file)).then((kept) => kept?.blob()).catch(() => null));
    if (blob) found.set(file, blob);
  }
  return found;
}

/** Lets go of the files of the project that is closed, and deletes those that it doesn't use any more. */
export async function closeFiles(project: string, inUse: readonly string[]) {
  const { loaded } = files.get();
  for (const file of Object.values(loaded)) if (file) URL.revokeObjectURL(file.url);
  files.set({ loaded: {} });
  // Only those that were used here: the same project can be open in another page, where more were added.
  const gone = Object.keys(loaded).filter((id) => !inUse.includes(id));
  if (gone.length === 0) return;
  const cache = await openCache();
  for (const id of gone) await cache.delete(pathOf(project, id));
}

/** Deletes all files of a project. */
export async function clearFiles(project: string) {
  const cache = await openCache();
  for (const file of await kept(cache)) if (file.project === project) await cache.delete(file.request);
}

/** Deletes what belongs to no transcript any more, as when the page was closed before there was one. */
export async function sweepFiles() {
  const projects = await projectIds();
  await deleteLost(await openCache(), (file) => !projects.has(file.project));
}
