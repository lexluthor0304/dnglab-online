// Minimal ZIP writer. DNGs are already compressed, so entries are stored
// as-is: the archive is a Blob that references the file Blobs, and building
// it copies no image data. ZIP64 records are added once the archive passes
// 4 GiB, which a big batch easily does.

export type ZipEntry = { name: string; blob: Blob; crc: number };

const U16_MAX = 0xffff;
const U32_MAX = 0xffffffff;

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ (n >>> 1) : n >>> 1;
  return n;
});

export function crc32(bytes: Uint8Array): number {
  let c = U32_MAX;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ U32_MAX) >>> 0;
}

/** Little-endian record builder: [byte width, value] pairs. */
function record(...fields: Array<[2 | 4 | 8, number]>): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(fields.reduce((n, [width]) => n + width, 0));
  const view = new DataView(out.buffer);
  let pos = 0;
  for (const [width, value] of fields) {
    if (width === 2) view.setUint16(pos, value, true);
    else if (width === 4) view.setUint32(pos, value, true);
    else view.setBigUint64(pos, BigInt(value), true);
    pos += width;
  }
  return out;
}

/** Entries are added under unique names: a.dng, a (2).dng, … */
export function buildZip(entries: ZipEntry[], now = new Date()): Blob {
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const body: BlobPart[] = [];
  const central: Uint8Array<ArrayBuffer>[] = [];
  const used = new Set<string>();
  let offset = 0;

  for (const entry of entries) {
    const name = new TextEncoder().encode(uniqueName(entry.name, used));
    const size = entry.blob.size;
    const far = offset >= U32_MAX;
    const common: Array<[2 | 4, number]> = [
      [2, far ? 45 : 20], // version needed: 4.5 = ZIP64
      [2, 0x0800],        // names are UTF-8
      [2, 0],             // stored
      [2, time], [2, date],
      [4, entry.crc], [4, size], [4, size],
      [2, name.length],
    ];
    const local = record([4, 0x04034b50], ...common, [2, 0]);
    body.push(local, name, entry.blob);

    const extra = far ? record([2, 0x0001], [2, 8], [8, offset]) : record();
    central.push(
      record(
        [4, 0x02014b50], [2, 45], ...common, [2, extra.length],
        [2, 0], [2, 0], [2, 0], [4, 0], // comment, disk, attributes
        [4, far ? U32_MAX : offset],
      ),
      name,
      extra,
    );
    offset += local.length + name.length + size;
  }

  const cdSize = central.reduce((n, part) => n + part.length, 0);
  const count = entries.length;
  const tail: BlobPart[] = [];
  if (offset >= U32_MAX || cdSize >= U32_MAX || count >= U16_MAX) {
    tail.push(
      record([4, 0x06064b50], [8, 44], [2, 45], [2, 45], [4, 0], [4, 0], [8, count], [8, count], [8, cdSize], [8, offset]),
      record([4, 0x07064b50], [4, 0], [8, offset + cdSize], [4, 1]),
    );
  }
  const count16 = Math.min(count, U16_MAX);
  tail.push(record(
    [4, 0x06054b50], [2, 0], [2, 0], [2, count16], [2, count16],
    [4, Math.min(cdSize, U32_MAX)], [4, Math.min(offset, U32_MAX)], [2, 0],
  ));
  return new Blob([...body, ...central, ...tail], { type: "application/zip" });
}

function uniqueName(name: string, used: Set<string>): string {
  const dot = name.lastIndexOf(".");
  const [stem, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
  let candidate = name;
  // Compare case-insensitively: Windows and macOS would overwrite otherwise.
  for (let n = 2; used.has(candidate.toLowerCase()); n++) candidate = `${stem} (${n})${ext}`;
  used.add(candidate.toLowerCase());
  return candidate;
}
