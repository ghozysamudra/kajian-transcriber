/** What a file is called that is made of a transcript: like it, without what names of files can't have. */
export const fileNameOf = (name: string, ending: string, unnamed = "transcript") => `${name.replace(/[\s\\/:*?"<>|]+/g, " ").trim() || unnamed}${ending}`;

/** Saves a file where the browser puts what it downloads. */
export function download(file: Blob, name: string) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(file);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}
