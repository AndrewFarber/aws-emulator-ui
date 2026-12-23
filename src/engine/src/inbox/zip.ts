// A zip archive holding one file, stored without compression: what Lambda's
// CreateFunction takes as a function's code (Code.ZipFile). The forwarder is a
// few lines of Python, so compressing it would gain nothing.
//
// Format: PKWARE's APPNOTE.TXT, sections 4.3.7 (local file header), 4.3.12
// (central directory header) and 4.3.16 (end of central directory record).

import { crc32 } from "node:zlib"

const localHeaderSignature = 0x04034b50
const centralHeaderSignature = 0x02014b50
const endSignature = 0x06054b50
/** Version 2.0: the lowest that any zip reader accepts for a stored file. */
const zipVersion = 20
/** A regular file readable by everyone, as Unix mode bits in the high 16 bits. */
const fileAttributes = 0o100644 * 0x10000

/** A zip archive with one file, name, holding text. */
export function zipOneFile(name: string, text: string): Buffer {
  const data = Buffer.from(text, "utf8")
  const nameBytes = Buffer.from(name, "utf8")
  const checksum = crc32(data)

  const local = Buffer.alloc(30)
  local.writeUInt32LE(localHeaderSignature, 0)
  local.writeUInt16LE(zipVersion, 4)
  local.writeUInt32LE(checksum, 14)
  local.writeUInt32LE(data.length, 18)
  local.writeUInt32LE(data.length, 22)
  local.writeUInt16LE(nameBytes.length, 26)

  const central = Buffer.alloc(46)
  central.writeUInt32LE(centralHeaderSignature, 0)
  // Made by Unix (3), so readers take the mode bits in the external attributes.
  central.writeUInt16LE((3 << 8) | zipVersion, 4)
  central.writeUInt16LE(zipVersion, 6)
  central.writeUInt32LE(checksum, 16)
  central.writeUInt32LE(data.length, 20)
  central.writeUInt32LE(data.length, 24)
  central.writeUInt16LE(nameBytes.length, 28)
  central.writeUInt32LE(fileAttributes, 38)

  const centralOffset = local.length + nameBytes.length + data.length
  const end = Buffer.alloc(22)
  end.writeUInt32LE(endSignature, 0)
  end.writeUInt16LE(1, 8)
  end.writeUInt16LE(1, 10)
  end.writeUInt32LE(central.length + nameBytes.length, 12)
  end.writeUInt32LE(centralOffset, 16)

  return Buffer.concat([local, nameBytes, data, central, nameBytes, end])
}
