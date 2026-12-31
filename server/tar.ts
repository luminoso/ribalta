import { gunzipSync, gzipSync } from "node:zlib";

const BLOCK = 512;
const MAX_BYTES = 2_000_000_000;

/** A .tar.gz of a few files with short names, which any archive tool can open. */
export function pack(files: Record<string, Uint8Array>): Buffer {
  const parts: Buffer[] = [];
  for (const [name, data] of Object.entries(files)) {
    const head = Buffer.alloc(BLOCK);
    const octal = (n: number, length: number) => `${n.toString(8).padStart(length - 1, "0")}\0`;
    head.write(name, 0);
    head.write(octal(0o600, 8), 100);
    head.write(octal(0, 8), 108);
    head.write(octal(0, 8), 116);
    head.write(octal(data.length, 12), 124);
    head.write(octal(Math.floor(Date.now() / 1000), 12), 136);
    head.write("        0", 148);
    head.write("ustar\0" + "00", 257);
    // The checksum counts its own field as eight spaces.
    const sum = head.reduce((n, byte) => n + byte, 0);
    head.write(`${sum.toString(8).padStart(6, "0")}\0 `, 148);
    parts.push(head, Buffer.from(data), Buffer.alloc((BLOCK - (data.length % BLOCK)) % BLOCK));
  }
  parts.push(Buffer.alloc(BLOCK * 2));
  // Posters are compressed already, so more effort would only take longer.
  return gzipSync(Buffer.concat(parts), { level: 1 });
}

export function unpack(archive: Uint8Array): Map<string, Buffer> {
  const tar = gunzipSync(archive, { maxOutputLength: MAX_BYTES });
  const files = new Map<string, Buffer>();
  for (let at = 0; at + BLOCK <= tar.length && tar[at] !== 0;) {
    const text = (from: number, length: number) =>
      tar
        .toString("utf8", at + from, at + from + length)
        .split("\0", 1)
        .join("");
    const size = parseInt(text(124, 12), 8);
    if (!(size >= 0) || at + BLOCK + size > tar.length) throw new Error("the archive is cut off");
    // An archive packed again by hand may say "./events.db".
    files.set(text(0, 100).replace(/^\.\//, ""), tar.subarray(at + BLOCK, at + BLOCK + size));
    at += BLOCK + Math.ceil(size / BLOCK) * BLOCK;
  }
  return files;
}
