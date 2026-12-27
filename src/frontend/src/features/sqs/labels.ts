// How the SQS console writes durations. Plain functions, no React,
// so `just test-frontend` tests them under plain Node.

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
