/** What the file dialog offers. Phones only offer the photo library for "video/*", so the extensions are named too. */
const ACCEPT =
  "audio/*,video/*,.mp3,.m4a,.aac,.wav,.flac,.ogg,.oga,.opus,.mp4,.m4v,.mov,.mkv,.webm,.mts,.m2ts,.ts,.3gp";

/** Formats of Windows, and of old phones and discs, that no browser can read, by how their files begin. */
const UNREADABLE: readonly [name: string, start: RegExp][] = [
  ["AVI", /^RIFF....AVI/s],
  ["WMV and WMA", /^0&²u/],
  ["FLV", /^FLV/],
  ["MPG and VOB", /^\0\0\x01º/],
  ["RealMedia", /^\.RMF/],
  ["AMR", /^#!AMR/],
];

/** What is wrong with a file, as far as its type and its first bytes tell. Names say little: WhatsApp calls MP3 .mpeg. */
export async function problemWith(file: File): Promise<string | null> {
  const listed = ACCEPT.split(",").some((ext) => ext.startsWith(".") && file.name.toLowerCase().endsWith(ext));
  if (file.type && !/^(audio|video)\//.test(file.type) && !listed) return `“${file.name}” is neither sound nor video.`;
  try {
    const start = new TextDecoder("latin1").decode(await file.slice(0, 16).arrayBuffer());
    const format = UNREADABLE.find(([, pattern]) => pattern.test(start))?.[0];
    return format ? `${format} files can’t be read in a browser. Convert it to MP4 or MP3 first.` : null;
  } catch {
    return `“${file.name}” could not be opened.`;
  }
}

/** Asks for a recording with the file dialog. */
export function chooseFile(onFile: (file: File) => void) {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ACCEPT;
  input.hidden = true;
  input.onchange = () => {
    const file = input.files?.[0];
    input.remove();
    if (file) onFile(file);
  };
  input.oncancel = () => input.remove();
  document.body.append(input);
  input.click();
}
