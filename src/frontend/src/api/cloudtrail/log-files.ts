// A trail's log files in the console: the day folders CloudTrail writes them
// in, and a file's records, unzipped with the platform's own
// DecompressionStream. Plain functions, no React, so `just test-frontend` tests them
// under plain Node.

/** The log files of one day, in every account and region folder that has that day. */
export type LogFileDay = {
  /** The day, as "2026-12-18". */
  day: string
  /** Its folders: [prefix/]AWSLogs/<account>/CloudTrail/<region>/2026/12/18/. */
  folders: string[]
}

/** A day folder's day, as "2026-12-18", or undefined when it doesn't end in YYYY/MM/DD/. */
export function dayOfFolder(folder: string): string | undefined {
  const match = /(\d{4})\/(\d{2})\/(\d{2})\/$/.exec(folder)
  return match ? `${match[1]}-${match[2]}-${match[3]}` : undefined
}

/** Day folders grouped by day, newest day first. Folders that aren't days are left out. */
export function groupDays(folders: string[]): LogFileDay[] {
  const byDay = new Map<string, string[]>()
  for (const folder of folders) {
    const day = dayOfFolder(folder)
    if (day) {
      byDay.set(day, [...(byDay.get(day) ?? []), folder])
    }
  }
  return [...byDay.entries()]
    .map(([day, dayFolders]) => ({ day, folders: dayFolders.sort() }))
    .sort((a, b) => b.day.localeCompare(a.day))
}

/** A file's name: the last part of its key. */
export function fileName(key: string): string {
  return key.slice(key.lastIndexOf("/") + 1)
}

/** The folder a key is in, with its trailing "/". */
export function folderOf(key: string): string {
  return key.slice(0, key.lastIndexOf("/") + 1)
}

/** Bytes from base64, as the engine sends an object's start. */
export function base64ToBytes(base64: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0))
}

/** Whether bytes start with gzip's magic number. */
function isGzip(bytes: Uint8Array): boolean {
  return bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b
}

/** A log file's text: unzipped when it's gzip (as CloudTrail writes them), as it is otherwise. */
export async function logFileText(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  if (!isGzip(bytes)) {
    return new TextDecoder().decode(bytes)
  }
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))
  return new Response(stream).text()
}

/** A log file's records, from its {"Records": [...]}; throws when it holds none. */
export function logFileRecords(text: string): unknown[] {
  const parsed: unknown = JSON.parse(text)
  const records = (parsed as { Records?: unknown } | null)?.Records
  if (!Array.isArray(records)) {
    throw new Error('Not a CloudTrail log file: it has no "Records" list')
  }
  return records
}
