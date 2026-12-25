// A small zip writer. Files are stored as they are: a site this size does not need packing,
// and every unzipper reads it.

const TABLE = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

export function crc32(bytes) {
  let c = 0xffffffff;
  for (const byte of bytes) c = TABLE[(c ^ byte) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * :param files: [{path, bytes}], with forward slashes in the paths.
 * :param now: The time to stamp the files with.
 * :return: The zip's bytes.
 */
export function zip(files, now = new Date()) {
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const parts = [];
  const central = [];
  let offset = 0;
  const header = (size, fields) => {
    const bytes = new Uint8Array(size);
    const view = new DataView(bytes.buffer);
    for (const [at, width, value] of fields) width === 4 ? view.setUint32(at, value, true) : view.setUint16(at, value, true);
    return bytes;
  };
  for (const { path, bytes } of files) {
    const name = new TextEncoder().encode(path);
    const crc = crc32(bytes);
    // Version 2.0, UTF-8 names, stored, time, date, checksum, both sizes, name length.
    const shared = at => [[at, 2, 20], [at + 2, 2, 0x0800], [at + 6, 2, time], [at + 8, 2, date], [at + 10, 4, crc], [at + 14, 4, bytes.length], [at + 18, 4, bytes.length], [at + 22, 2, name.length]];
    const local = header(30, [[0, 4, 0x04034b50], ...shared(4)]);
    parts.push(local, name, bytes);
    central.push(header(46, [[0, 4, 0x02014b50], [4, 2, 20], ...shared(6), [42, 4, offset]]), name);
    offset += local.length + name.length + bytes.length;
  }
  const size = central.reduce((sum, part) => sum + part.length, 0);
  const end = header(22, [[0, 4, 0x06054b50], [8, 2, files.length], [10, 2, files.length], [12, 4, size], [16, 4, offset]]);
  const out = new Uint8Array(offset + size + end.length);
  let at = 0;
  for (const part of [...parts, ...central, end]) { out.set(part, at); at += part.length; }
  return out;
}
