// Packs files into a ZIP archive, which is what Office documents are.

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let bit = 0; bit < 8; bit++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1;
  return c;
});

/** The checksum that is written next to each file. */
export function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const byte of bytes) c = (c >>> 8) ^ TABLE[(c ^ byte) & 0xff];
  return (c ^ 0xffffffff) >>> 0;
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

/** Packs texts by their names, in this order. Names are in ASCII, and folders get no entry of their own, which Word can take badly. */
export async function zip(files: Record<string, string>, type: string): Promise<Blob> {
  const encoder = new TextEncoder();
  const parts: Uint8Array<ArrayBuffer>[] = [];
  const directory: Uint8Array<ArrayBuffer>[] = [];
  let at = 0;
  const sizeOf = (list: Uint8Array[]) => list.reduce((sum, { length }) => sum + length, 0);

  for (const [path, text] of Object.entries(files)) {
    const [name, bytes] = [encoder.encode(path), encoder.encode(text)];
    const packed = await deflated(bytes);
    const data = packed ?? bytes;
    // The same next to the file and in the directory: version 2.0, no flags, how it's packed, when, checksum, sizes.
    const facts = numbers([2, 20], [2, 0], [2, packed ? 8 : 0], [2, 0], [2, DATE], [4, crc32(bytes)], [4, data.length], [4, bytes.length], [2, name.length], [2, 0]);
    const entry = [numbers([4, 0x04034b50]), facts, name, data];
    parts.push(...entry);
    // No comment, on the first disk, no attributes, and where it starts.
    directory.push(numbers([4, 0x02014b50], [2, 20]), facts, numbers([2, 0], [2, 0], [2, 0], [4, 0], [4, at]), name);
    at += sizeOf(entry);
  }

  const count = Object.keys(files).length;
  const end = numbers([4, 0x06054b50], [2, 0], [2, 0], [2, count], [2, count], [4, sizeOf(directory)], [4, at], [2, 0]);
  return new Blob([...parts, ...directory, end], { type });
}
