// A link to a recording on the disk, which outlives the page. Only Chromium browsers give one; elsewhere the recording has
// to be chosen again after a reload.

/** The parts that TypeScript does not know yet. */
export interface FileLink extends FileSystemFileHandle {
  queryPermission?(options: { mode: "read" }): Promise<PermissionState>;
  requestPermission?(options: { mode: "read" }): Promise<PermissionState>;
}

const links = new WeakMap<File, FileLink>();

/** Remembers where a file that was just chosen came from. */
export function rememberLink(file: File, link: FileLink) {
  links.set(file, link);
}

export const linkOf = (file: File) => links.get(file);

/**
 * The linked file, or null when the browser wants the user's permission first. `ask` asks for it, which only works from a
 * click. Throws when the file was moved or deleted.
 */
export async function openLink(link: FileLink, ask: boolean): Promise<File | null> {
  const mode = { mode: "read" } as const;
  let state = (await link.queryPermission?.(mode)) ?? "granted";
  if (state === "prompt" && ask) state = (await link.requestPermission?.(mode)) ?? state;
  return state === "granted" ? link.getFile() : null;
}
