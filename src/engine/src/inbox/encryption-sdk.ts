// Reads an AWS Encryption SDK message: what Cognito hands a custom sender
// trigger as request.code, the code encrypted under the pool's KMS key. Only
// the form the emulator writes is read (its state/lambda_triggers/esdk.rs):
// message format version 2, algorithm suite 0x0478 (AES-256-GCM, keys derived
// with HKDF-SHA512, key commitment, no signature), framed content. Anything
// else is refused rather than guessed at.
//
// Format: https://docs.aws.amazon.com/encryption-sdk/latest/developer-guide/message-format.html

import { createDecipheriv, hkdfSync, timingSafeEqual } from "node:crypto"

import { EngineError } from "../errors.ts"

/** The one algorithm suite read here: AES-256-GCM, HKDF-SHA512, key commitment. */
const suiteId = 0x0478
const messageVersion = 2
const framedContent = 2
/** The sequence-number field that marks a frame as the message's last. */
const finalFrameMarker = 0xffffffff
const messageIdLength = 32
const keyLength = 32
const ivLength = 12
const tagLength = 16

/** One encrypted copy of the data key, as the header lists it. */
export interface EncryptedDataKey {
  /** Who can unwrap it: "aws-kms". */
  providerId: string
  /** For aws-kms: the KMS key's ARN. */
  providerInfo: string
  ciphertext: Buffer
}

/** A message's header, read but not yet authenticated. */
export interface EncryptedMessage {
  messageId: Buffer
  /** The encryption context the data key was encrypted with. */
  context: Record<string, string>
  dataKeys: EncryptedDataKey[]
  frameLength: number
  /** The commitment the content key must match. */
  commitment: Buffer
  /** The header's bytes its authentication tag covers. */
  headerBytes: Buffer
  headerTag: Buffer
  /** The framed body, after the header. */
  body: Buffer
}

/** Reads big-endian fields from a buffer, front to back. */
class Reader {
  private readonly bytes: Buffer
  at = 0

  constructor(bytes: Buffer) {
    this.bytes = bytes
  }

  take(length: number): Buffer {
    if (this.at + length > this.bytes.length) {
      throw invalid("it ends early")
    }
    const slice = this.bytes.subarray(this.at, this.at + length)
    this.at += length
    return slice
  }

  u8(): number {
    return this.take(1).readUInt8(0)
  }

  u16(): number {
    return this.take(2).readUInt16BE(0)
  }

  u32(): number {
    return this.take(4).readUInt32BE(0)
  }

  /** A field that starts with its own 2-byte length. */
  sized(): Buffer {
    return this.take(this.u16())
  }

  rest(): Buffer {
    return this.take(this.bytes.length - this.at)
  }
}

function invalid(reason: string): EngineError {
  return new EngineError("invalid", `the encrypted code can't be read: ${reason}`)
}

/** Reads a message's header, refusing any version, suite or content type but the emulator's. */
export function readEncryptedMessage(bytes: Buffer): EncryptedMessage {
  const reader = new Reader(bytes)
  const version = reader.u8()
  if (version !== messageVersion) {
    throw invalid(`message format version ${version} isn't ${messageVersion}`)
  }
  const suite = reader.u16()
  if (suite !== suiteId) {
    throw invalid(`algorithm suite 0x${suite.toString(16).padStart(4, "0")} isn't 0x0478`)
  }
  const messageId = reader.take(messageIdLength)
  const context = readContext(reader.sized())
  const dataKeyCount = reader.u16()
  const dataKeys: EncryptedDataKey[] = []
  for (let i = 0; i < dataKeyCount; i++) {
    const providerId = reader.sized().toString("utf8")
    const providerInfo = reader.sized().toString("utf8")
    const ciphertext = reader.sized()
    dataKeys.push({ providerId, providerInfo, ciphertext })
  }
  const contentType = reader.u8()
  if (contentType !== framedContent) {
    throw invalid(`content type ${contentType} isn't framed`)
  }
  const frameLength = reader.u32()
  const commitment = reader.take(keyLength)
  const headerBytes = bytes.subarray(0, reader.at)
  const headerTag = reader.take(tagLength)
  return {
    messageId,
    context,
    dataKeys,
    frameLength,
    commitment,
    headerBytes,
    headerTag,
    body: reader.rest(),
  }
}

/** The encryption context: a count, then each key and value with its length. */
function readContext(bytes: Buffer): Record<string, string> {
  const context: Record<string, string> = {}
  if (bytes.length === 0) {
    return context
  }
  const reader = new Reader(bytes)
  const pairs = reader.u16()
  for (let i = 0; i < pairs; i++) {
    const key = reader.sized().toString("utf8")
    context[key] = reader.sized().toString("utf8")
  }
  return context
}

/**
 * Decrypts a message with its unwrapped data key. Checks the key commitment,
 * the header's tag and every frame's tag; any mismatch is refused.
 */
export function decryptMessage(message: EncryptedMessage, dataKey: Buffer): string {
  const suite = Buffer.alloc(2)
  suite.writeUInt16BE(suiteId)
  const contentKey = derive(dataKey, message.messageId, Buffer.concat([suite, label("DERIVEKEY")]))
  const commitKey = derive(dataKey, message.messageId, label("COMMITKEY"))
  if (!timingSafeEqual(commitKey, message.commitment)) {
    throw invalid("its key commitment doesn't match")
  }
  const headerIv = Buffer.alloc(ivLength)
  open(contentKey, headerIv, message.headerBytes, Buffer.alloc(0), message.headerTag)

  const reader = new Reader(message.body)
  const parts: Buffer[] = []
  for (let expected = 1; ; expected++) {
    const first = reader.u32()
    const final = first === finalFrameMarker
    const sequence = final ? reader.u32() : first
    if (sequence !== expected) {
      throw invalid(`frame ${sequence} came where frame ${expected} belongs`)
    }
    const iv = reader.take(ivLength)
    const length = final ? reader.u32() : message.frameLength
    const content = reader.take(length)
    const tag = reader.take(tagLength)
    const kind = final ? "AWSKMSEncryptionClient Final Frame" : "AWSKMSEncryptionClient Frame"
    const aad = frameAad(message.messageId, kind, sequence, length)
    parts.push(open(contentKey, iv, aad, content, tag))
    if (final) {
      break
    }
  }
  if (reader.rest().length > 0) {
    throw invalid("bytes follow its final frame")
  }
  return Buffer.concat(parts).toString("utf8")
}

function label(text: string): Buffer {
  return Buffer.from(text, "utf8")
}

/** HKDF-SHA512 with the message ID as salt, as suite 0x0478 derives its keys. */
function derive(dataKey: Buffer, salt: Buffer, info: Buffer): Buffer {
  return Buffer.from(hkdfSync("sha512", dataKey, salt, info, keyLength))
}

/** What a frame's tag covers: the message ID, the frame's kind, its sequence number and length. */
function frameAad(messageId: Buffer, kind: string, sequence: number, length: number): Buffer {
  const sequenceBytes = Buffer.alloc(4)
  sequenceBytes.writeUInt32BE(sequence)
  const lengthBytes = Buffer.alloc(8)
  lengthBytes.writeBigUInt64BE(BigInt(length))
  return Buffer.concat([messageId, label(kind), sequenceBytes, lengthBytes])
}

/** AES-256-GCM decryption, refusing a tag that doesn't match. */
function open(key: Buffer, iv: Buffer, aad: Buffer, ciphertext: Buffer, tag: Buffer): Buffer {
  const decipher = createDecipheriv("aes-256-gcm", key, iv)
  decipher.setAAD(aad)
  decipher.setAuthTag(tag)
  try {
    return Buffer.concat([decipher.update(ciphertext), decipher.final()])
  } catch {
    throw invalid("its authentication tag doesn't match")
  }
}
