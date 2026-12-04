export { formatFileSize } from "@ui-sdk/react/file-input"

const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" })

export function formatDate(iso: string): string {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) || d.getFullYear() < 1971 ? "—" : dateTime.format(d)
}

export function errorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err)
}
