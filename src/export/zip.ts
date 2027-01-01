// Packs files into a ZIP archive, which is what Office documents are, and backups of transcripts; and reads these again.

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let bit = 0; bit < 8; bit++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  return c;
});

/** The checksum that is written next to each file; or of a file that goes on after what gave `before`. */
export function crc32(bytes: Uint8Array, before = 0): number {
  let c = before ^ 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = (c >>> 8) ^ TABLE[(c ^ bytes[i]) & 0xff];
  return (c ^ 0xffffffff) >>> 0;
}

/** That of a file, which can be larger than the memory. */
async function crcOf(file: Blob): Promise<number> {
  let crc = 0;
  const reader = file.stream().getReader();
  for (let next = await reader.read(); !next.done; next = await reader.read()) crc = crc32(next.value, crc);
  return crc;
}

/** Smaller, or null where the browser can't do that yet. */
async function deflated(bytes: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer> | null> {
  try {
    const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate-raw"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  } catch {
    return null;
  }
}

/** Numbers of two or four bytes, the lowest first. */
const numbers = (...fields: [size: 2 | 4, value: number][]) =>
  Uint8Array.from(fields.flatMap(([size, value]) => Array.from({ length: size }, (_, i) => (value >>> (8 * i)) & 0xff)));

/** 1 January 1980, as far back as the format goes: when a part was packed is of no interest. */
const DATE = 0x21;

/** Sizes and places have four bytes: what is larger needs a newer kind of archive. */
const LARGEST = 0xffffffff;

const [ENTRY, LISTED, END] = [0x04034b50, 0x02014b50, 0x06054b50];
/** How long these are, without names and what else can follow. */
const [ENTRY_SIZE, LISTED_SIZE, END_SIZE] = [30, 46, 22];

/**
 * Packs files by their names, in this order. Names are in ASCII, and folders get no entry of their own, which Word can take
 * badly. Texts are made smaller; others stay as they are, and are only read, not held in memory: images and videos are small
 * already.
 */
export async function zip(files: Record<string, string | Blob>, type: string): Promise<Blob> {
  const encoder = new TextEncoder();
  const parts: (Uint8Array<ArrayBuffer> | Blob)[] = [];
  const directory: Uint8Array<ArrayBuffer>[] = [];
  let at = 0;

  for (const [path, file] of Object.entries(files)) {
    const name = encoder.encode(path);
    const plain = typeof file === "string" ? encoder.encode(file) : file;
    const packed = plain instanceof Blob ? null : await deflated(plain);
    const data = packed ?? plain;
    const sizeOf = (data: Uint8Array | Blob) => (data instanceof Blob ? data.size : data.length);
    const crc = plain instanceof Blob ? await crcOf(plain) : crc32(plain);
    // The same next to the file and in the directory: version 2.0, no flags, how it's packed, when, checksum, sizes.
    const facts = numbers([2, 20], [2, 0], [2, packed ? 8 : 0], [2, 0], [2, DATE], [4, crc], [4, sizeOf(data)], [4, sizeOf(plain)], [2, name.length], [2, 0]);
    parts.push(numbers([4, ENTRY]), facts, name, data);
    // No comment, on the first disk, no attributes, and where it starts.
    directory.push(numbers([4, LISTED], [2, 20]), facts, numbers([2, 0], [2, 0], [2, 0], [4, 0], [4, at]), name);
    at += ENTRY_SIZE + name.length + sizeOf(data);
    if (at > LARGEST) throw new RangeError("An archive can't be larger than 4 GB.");
  }

  const count = Object.keys(files).length;
  const size = directory.reduce((sum, { length }) => sum + length, 0);
  const end = numbers([4, END], [2, 0], [2, 0], [2, count], [2, count], [4, size], [4, at], [2, 0]);
  return new Blob([...parts, ...directory, end], { type });
}

const viewOf = async (blob: Blob) => new DataView(await blob.arrayBuffer());

/**
 * What is in an archive that was made here, by its names. Each file is only read when it's asked for, and that fails when it
 * isn't what was packed. Fails at once if this is no archive, or only the first part of one.
 */
export async function unzip(archive: Blob): Promise<Map<string, () => Promise<Blob>>> {
  const files = new Map<string, () => Promise<Blob>>();
  const broken = () => new Error("The archive is damaged.");
  const endsAt = archive.size - END_SIZE;
  if (endsAt < 0) throw broken();
  const end = await viewOf(archive.slice(endsAt));
  const [count, size, start] = [end.getUint16(10, true), end.getUint32(12, true), end.getUint32(16, true)];
  if (end.getUint32(0, true) !== END || start + size !== endsAt) throw broken();

  const list = await viewOf(archive.slice(start, endsAt));
  let at = 0;
  for (let i = 0; i < count; i++) {
    if (at + LISTED_SIZE > size || list.getUint32(at, true) !== LISTED) throw broken();
    const [method, crc, packed, length] = [list.getUint16(at + 10, true), list.getUint32(at + 16, true), list.getUint32(at + 20, true), list.getUint32(at + 24, true)];
    const [nameLength, extra, comment, place] = [list.getUint16(at + 28, true), list.getUint16(at + 30, true), list.getUint16(at + 32, true), list.getUint32(at + 42, true)];
    const next = at + LISTED_SIZE + nameLength + extra + comment;
    if (next > size) throw broken();
    const name = new TextDecoder().decode(new Uint8Array(list.buffer, at + LISTED_SIZE, nameLength));
    files.set(name, async () => {
      const entry = await viewOf(archive.slice(place, place + ENTRY_SIZE));
      if (entry.byteLength < ENTRY_SIZE || entry.getUint32(0, true) !== ENTRY) throw broken();
      const from = place + ENTRY_SIZE + entry.getUint16(26, true) + entry.getUint16(28, true);
      const data = archive.slice(from, from + packed);
      const file = method === 8 ? await new Response(data.stream().pipeThrough(new DecompressionStream("deflate-raw"))).blob() : data;
      if (file.size !== length || (await crcOf(file)) !== crc) throw broken();
      return file;
    });
    at = next;
  }
  return files;
}
