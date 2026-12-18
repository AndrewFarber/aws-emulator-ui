// How the SQS console writes durations and sizes. Plain functions, no React,
// so `just test-web` tests them under plain Node.

/** Seconds in the largest unit that divides them: "30 s", "5 min", "2 h", "4 days". */
export function durationLabel(seconds: number): string {
  if (seconds >= 86_400 && seconds % 86_400 === 0) {
    const days = seconds / 86_400
    return days === 1 ? "1 day" : `${days} days`
  }
  if (seconds >= 3_600 && seconds % 3_600 === 0) return `${seconds / 3_600} h`
  if (seconds >= 60 && seconds % 60 === 0) return `${seconds / 60} min`
  return `${seconds} s`
}

/** A size in bytes, in KiB when it's a whole number of them: "256 KiB", "1000 bytes". */
export function sizeLabel(bytes: number): string {
  if (bytes >= 1_024 && bytes % 1_024 === 0) return `${bytes / 1_024} KiB`
  return bytes === 1 ? "1 byte" : `${bytes} bytes`
}
