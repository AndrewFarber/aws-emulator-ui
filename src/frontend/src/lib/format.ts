export { formatFileSize } from "@ui-sdk/react/file-input"

const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" })

export function formatDate(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) || d.getFullYear() < 1971 ? "—" : dateTime.format(d)
}

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}

/** A size in bytes, in KiB when it's a whole number of them: "256 KiB", "1000 bytes". */
export function sizeLabel(bytes: number): string {
  if (bytes >= 1_024 && bytes % 1_024 === 0) return `${bytes / 1_024} KiB`
  return bytes === 1 ? "1 byte" : `${bytes} bytes`
}
