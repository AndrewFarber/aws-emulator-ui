// KMS keys and data as the console handles them: every key spec with the
// usages AWS allows, public keys as PEM, plaintext typed as text or base64,
// rotation periods and the key filter. Plain functions, no React, so
// `just test-web` tests them under plain Node.

import type { KmsKey } from "../../api/kms/client.ts"

/** Every key spec CreateKey takes, with the usages AWS allows for it (the model's 20). */
export const keySpecs = [
  { spec: "SYMMETRIC_DEFAULT", usages: ["ENCRYPT_DECRYPT"] },
  { spec: "RSA_2048", usages: ["ENCRYPT_DECRYPT", "SIGN_VERIFY"] },
  { spec: "RSA_3072", usages: ["ENCRYPT_DECRYPT", "SIGN_VERIFY"] },
  { spec: "RSA_4096", usages: ["ENCRYPT_DECRYPT", "SIGN_VERIFY"] },
  { spec: "ECC_NIST_P256", usages: ["SIGN_VERIFY", "KEY_AGREEMENT"] },
  { spec: "ECC_NIST_P384", usages: ["SIGN_VERIFY", "KEY_AGREEMENT"] },
  { spec: "ECC_NIST_P521", usages: ["SIGN_VERIFY", "KEY_AGREEMENT"] },
  { spec: "ECC_SECG_P256K1", usages: ["SIGN_VERIFY"] },
  { spec: "ECC_NIST_EDWARDS25519", usages: ["SIGN_VERIFY"] },
  { spec: "SM2", usages: ["ENCRYPT_DECRYPT", "SIGN_VERIFY", "KEY_AGREEMENT"] },
  { spec: "ML_DSA_44", usages: ["SIGN_VERIFY"] },
  { spec: "ML_DSA_65", usages: ["SIGN_VERIFY"] },
  { spec: "ML_DSA_87", usages: ["SIGN_VERIFY"] },
  { spec: "ML_KEM_512", usages: ["ENCAPSULATE_DECAPSULATE"] },
  { spec: "ML_KEM_768", usages: ["ENCAPSULATE_DECAPSULATE"] },
  { spec: "ML_KEM_1024", usages: ["ENCAPSULATE_DECAPSULATE"] },
  { spec: "HMAC_224", usages: ["GENERATE_VERIFY_MAC"] },
  { spec: "HMAC_256", usages: ["GENERATE_VERIFY_MAC"] },
  { spec: "HMAC_384", usages: ["GENERATE_VERIFY_MAC"] },
  { spec: "HMAC_512", usages: ["GENERATE_VERIFY_MAC"] },
] as const

export type KeySpecName = (typeof keySpecs)[number]["spec"]

/** The usages a spec allows; none for a spec KMS doesn't have. */
export function usagesOf(spec: string): readonly string[] {
  return keySpecs.find((entry) => entry.spec === spec)?.usages ?? []
}

/** Whether a key has a public key to show: every spec but symmetric and HMAC. */
export function hasPublicKey(spec: string): boolean {
  return spec !== "SYMMETRIC_DEFAULT" && !spec.startsWith("HMAC_")
}

/** A DER public key (base64, as GetPublicKey returns it) as PEM text. */
export function pemFromDer(base64: string): string {
  const lines = base64.match(/.{1,64}/g) ?? []
  return `-----BEGIN PUBLIC KEY-----\n${lines.join("\n")}\n-----END PUBLIC KEY-----\n`
}

/** Whether text is base64 that decodes (padding optional, whitespace ignored). */
export function isBase64(text: string): boolean {
  const compact = text.replace(/\s/g, "")
  return compact !== "" && /^[A-Za-z0-9+/]*={0,2}$/.test(compact) && compact.length % 4 !== 1
}

/** The shortest and longest automatic rotation period, in days. */
export const rotationDays = { min: 90, max: 2560, default: 365 } as const

/** Why a rotation period can't be saved, or undefined when it can. */
export function rotationPeriodProblem(typed: string): string | undefined {
  const days = Number(typed)
  if (!Number.isInteger(days) || days < rotationDays.min || days > rotationDays.max) {
    return `Between ${rotationDays.min} and ${rotationDays.max} days.`
  }
  return undefined
}

/** Whether a key matches the filter text: an alias, its ID or ARN, or its description. */
export function keyMatches(key: KmsKey, filter: string): boolean {
  const wanted = filter.trim().toLowerCase()
  if (wanted === "") return true
  const fields = [key.id, key.arn, key.description ?? "", ...key.aliases]
  return fields.some((field) => field.toLowerCase().includes(wanted))
}
