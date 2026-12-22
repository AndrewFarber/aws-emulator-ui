// A .zip deployment package built in the browser, with no dependency: a
// "stored" ZIP archive (no compression) holding one file. The layout follows
// PKWARE's APPNOTE.TXT: a local file header and the file's bytes, then the
// central directory (one entry), then the end of central directory record.

/** The CRC-32 lookup table (polynomial 0xEDB88320, as ZIP uses), built once. */
const crcTable = buildCrcTable()

function buildCrcTable(): Uint32Array {
  const table = new Uint32Array(256)
  for (let n = 0; n < 256; n++) {
    let c = n
    for (let bit = 0; bit < 8; bit++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
    }
    table[n] = c >>> 0
  }
  return table
}

/** The CRC-32 checksum of bytes, as ZIP stores it for each file. */
export function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff
  for (const byte of bytes) {
    crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8)
  }
  return (crc ^ 0xffffffff) >>> 0
}

/** Record signatures and fixed values from the ZIP format. */
const localHeaderSignature = 0x04034b50
const centralHeaderSignature = 0x02014b50
const endOfCentralSignature = 0x06054b50
/** Version 2.0: what a reader needs for a stored file. */
const zipVersion = 20
/** "Made by" Unix (3, high byte), version 3.0, so readers take the file mode below. */
const madeByUnix = 0x031e
/** Bit 11: the file name is UTF-8. */
const utf8NameFlag = 0x0800
/** Method 0: stored, not compressed. */
const storedMethod = 0
/** 1980-01-01 00:00, the earliest date ZIP can hold; a fixed date keeps the package stable. */
const dosTime = 0
const dosDate = (0 << 9) | (1 << 5) | 1
/** A regular file readable by everyone (0644), in the high 16 bits as Unix ZIP tools write it. */
const unixFileAttributes = (0o100644 << 16) >>> 0

/** Fixed sizes of the three records, before their variable-length name. */
const localHeaderSize = 30
const centralHeaderSize = 46
const endOfCentralSize = 22

/** A .zip archive holding one file, fileName, with text as its UTF-8 content. */
export function zipOneFile(fileName: string, text: string): Uint8Array<ArrayBuffer> {
  const encoder = new TextEncoder()
  const name = encoder.encode(fileName)
  const data = encoder.encode(text)
  const checksum = crc32(data)

  const centralOffset = localHeaderSize + name.length + data.length
  const centralSize = centralHeaderSize + name.length
  const zip = new Uint8Array(centralOffset + centralSize + endOfCentralSize)
  const view = new DataView(zip.buffer)
  let at = 0

  // Little-endian writers that move along the buffer.
  const u16 = (value: number) => {
    view.setUint16(at, value, true)
    at += 2
  }
  const u32 = (value: number) => {
    view.setUint32(at, value, true)
    at += 4
  }
  const bytes = (value: Uint8Array) => {
    zip.set(value, at)
    at += value.length
  }

  // Local file header, then the file itself.
  u32(localHeaderSignature)
  u16(zipVersion) // version needed to extract
  u16(utf8NameFlag)
  u16(storedMethod)
  u16(dosTime)
  u16(dosDate)
  u32(checksum)
  u32(data.length) // compressed size: the same, since stored
  u32(data.length) // uncompressed size
  u16(name.length)
  u16(0) // extra field length
  bytes(name)
  bytes(data)

  // Central directory: one entry, pointing back at the local header (offset 0).
  u32(centralHeaderSignature)
  u16(madeByUnix)
  u16(zipVersion)
  u16(utf8NameFlag)
  u16(storedMethod)
  u16(dosTime)
  u16(dosDate)
  u32(checksum)
  u32(data.length)
  u32(data.length)
  u16(name.length)
  u16(0) // extra field length
  u16(0) // comment length
  u16(0) // disk number
  u16(0) // internal attributes
  u32(unixFileAttributes)
  u32(0) // local header offset
  bytes(name)

  // End of central directory record.
  u32(endOfCentralSignature)
  u16(0) // this disk
  u16(0) // disk where the central directory starts
  u16(1) // entries on this disk
  u16(1) // entries in total
  u32(centralSize)
  u32(centralOffset)
  u16(0) // comment length
  return zip
}
