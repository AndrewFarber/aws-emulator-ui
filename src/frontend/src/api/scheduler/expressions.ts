// EventBridge Scheduler's expressions (rate, cron, at), read the way Scheduler
// reads them: when they run next, in the schedule's time zone, and in words.
// AWS has no call for a schedule's next runs (its console works them out
// itself), so this does. Plain functions, no React, so `just test-frontend` tests
// them under plain Node.

/** A wall-clock time in a time zone. */
type Wall = {
  year: number
  month: number
  day: number
  hour: number
  minute: number
  second: number
}

/** A time zone's wall clock at an instant. */
function wallAt(ms: number, timeZone: string): Wall {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
  }).formatToParts(new Date(ms))
  const part = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0)
  return {
    year: part("year"),
    month: part("month"),
    day: part("day"),
    hour: part("hour"),
    minute: part("minute"),
    second: part("second"),
  }
}

/** The same wall time read as UTC, in milliseconds. */
function wallAsUtc(w: Wall): number {
  return Date.UTC(w.year, w.month - 1, w.day, w.hour, w.minute, w.second)
}

/**
 * The instant a wall time in a time zone names, or undefined when it doesn't
 * exist there (the hour a clock skips forward). A repeated hour (the clock
 * going back) gives its second occurrence, as Scheduler runs it.
 */
export function zonedInstant(w: Wall, timeZone: string): number | undefined {
  const asUtc = wallAsUtc(w)
  const candidates = [-14, -12, -10, -8, -6, -4, -2, 0, 2, 4, 6, 8, 10, 12, 14].flatMap((h) => {
    const guess = asUtc + h * 3_600_000
    const offset = wallAsUtc(wallAt(guess, timeZone)) - guess
    return [asUtc - offset]
  })
  const exact = [...new Set(candidates)]
    .filter((ms) => wallAsUtc(wallAt(ms, timeZone)) === asUtc)
    .sort((a, b) => a - b)
  return exact.at(-1)
}

/** Whether a name is an IANA time zone this runtime knows. */
export function knownTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone })
    return true
  } catch {
    return false
  }
}

// --- cron ---------------------------------------------------------------

const monthNames = [
  "JAN",
  "FEB",
  "MAR",
  "APR",
  "MAY",
  "JUN",
  "JUL",
  "AUG",
  "SEP",
  "OCT",
  "NOV",
  "DEC",
]
const dayNames = ["SUN", "MON", "TUE", "WED", "THU", "FRI", "SAT"]

/** One cron field, read: the values it allows, or a special day rule. */
type DayRule =
  | { kind: "any" }
  | { kind: "values"; values: Set<number> }
  | { kind: "last" } // L in day-of-month
  | { kind: "lastWeekday" } // LW
  | { kind: "nearestWeekday"; day: number } // 15W
  | { kind: "lastOfWeek"; weekday: number } // 6L: the month's last Friday
  | { kind: "nth"; weekday: number; nth: number } // 6#3: the month's third Friday

export type Cron = {
  minutes: Set<number>
  hours: Set<number>
  dayOfMonth: DayRule
  months: Set<number>
  dayOfWeek: DayRule
  /** Undefined for any year. */
  years?: Set<number>
}

/** A number or a name (JAN, MON) in a field. */
function fieldNumber(text: string, names: string[] | undefined, offset: number): number {
  const upper = text.toUpperCase()
  if (names?.includes(upper)) return names.indexOf(upper) + offset
  if (!/^\d+$/.test(text)) return Number.NaN
  return Number(text)
}

/** A list field (5,10-20/2,*): every value it allows within min..max, or why it's wrong. */
function listField(
  text: string,
  min: number,
  max: number,
  label: string,
  names?: string[],
  offset = 1,
): Set<number> | string {
  const values = new Set<number>()
  for (const item of text.split(",")) {
    const [range, stepText] = item.split("/")
    const step = stepText === undefined ? 1 : Number(stepText)
    if (!Number.isInteger(step) || step < 1)
      return `The ${label} field's step, ${stepText}, isn't a whole number.`
    let from: number
    let to: number
    if (range === "*") {
      from = min
      to = max
    } else if (range.includes("-")) {
      const [a, b] = range.split("-")
      from = fieldNumber(a, names, offset)
      to = fieldNumber(b, names, offset)
    } else {
      from = fieldNumber(range, names, offset)
      to = stepText === undefined ? from : max
    }
    if (!Number.isInteger(from) || !Number.isInteger(to) || from < min || to > max || from > to) {
      return `The ${label} field has ${item}; it takes ${min} to ${max}.`
    }
    for (let v = from; v <= to; v += step) values.add(v)
  }
  return values
}

function dayOfMonthField(text: string): DayRule | string {
  if (text === "?") return { kind: "any" }
  if (text === "L") return { kind: "last" }
  if (text === "LW") return { kind: "lastWeekday" }
  const nearest = /^(\d+)W$/.exec(text)
  if (nearest) {
    const day = Number(nearest[1])
    return day >= 1 && day <= 31
      ? { kind: "nearestWeekday", day }
      : `The day-of-month field has ${text}.`
  }
  const values = listField(text, 1, 31, "day-of-month")
  return typeof values === "string" ? values : { kind: "values", values }
}

function dayOfWeekField(text: string): DayRule | string {
  if (text === "?") return { kind: "any" }
  const day = (t: string) => fieldNumber(t, dayNames, 1)
  const last = /^(\w+)L$/.exec(text)
  if (last && text !== "L") {
    const weekday = day(last[1])
    return weekday >= 1 && weekday <= 7
      ? { kind: "lastOfWeek", weekday }
      : `The day-of-week field has ${text}.`
  }
  if (text === "L") return { kind: "lastOfWeek", weekday: 7 }
  const nth = /^(\w+)#(\d)$/.exec(text)
  if (nth) {
    const weekday = day(nth[1])
    const n = Number(nth[2])
    return weekday >= 1 && weekday <= 7 && n >= 1 && n <= 5
      ? { kind: "nth", weekday, nth: n }
      : `The day-of-week field has ${text}.`
  }
  const values = listField(text, 1, 7, "day-of-week", dayNames)
  return typeof values === "string" ? values : { kind: "values", values }
}

/** A cron expression's six fields read, or why Scheduler would refuse it. */
export function parseCron(fields: string): Cron | string {
  const parts = fields.trim().split(/\s+/)
  if (parts.length === 5) {
    return "Scheduler's cron has six fields (minutes hours day-of-month month day-of-week year); this has five, as crontab's does."
  }
  if (parts.length !== 6) return `Scheduler's cron has six fields; this has ${parts.length}.`
  const [min, hour, dom, month, dow, year] = parts
  if ((dom === "?") === (dow === "?")) {
    return "One of day-of-month and day-of-week must be ?, the other not."
  }
  const minutes = listField(min, 0, 59, "minutes")
  if (typeof minutes === "string") return minutes
  const hours = listField(hour, 0, 23, "hours")
  if (typeof hours === "string") return hours
  const dayOfMonth = dayOfMonthField(dom)
  if (typeof dayOfMonth === "string") return dayOfMonth
  const months = listField(month, 1, 12, "month", monthNames)
  if (typeof months === "string") return months
  const dayOfWeek = dayOfWeekField(dow)
  if (typeof dayOfWeek === "string") return dayOfWeek
  const years = year === "*" ? undefined : listField(year, 1970, 2199, "year")
  if (typeof years === "string") return years
  return { minutes, hours, dayOfMonth, months, dayOfWeek, ...(years && { years }) }
}

/** The number of days in a month. */
function daysIn(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate()
}

/** A date's weekday as cron counts it: 1 for Sunday to 7 for Saturday. */
function weekday(year: number, month: number, day: number): number {
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay() + 1
}

/** Whether a day matches a cron's two day fields. */
function dayMatches(c: Cron, year: number, month: number, day: number): boolean {
  const last = daysIn(year, month)
  const wd = weekday(year, month, day)
  const dom = c.dayOfMonth
  switch (dom.kind) {
    case "values":
      return dom.values.has(day)
    case "last":
      return day === last
    case "lastWeekday": {
      let d = last
      while (weekday(year, month, d) === 1 || weekday(year, month, d) === 7) d--
      return day === d
    }
    case "nearestWeekday": {
      const target = Math.min(dom.day, last)
      const twd = weekday(year, month, target)
      let d = target
      if (twd === 7) d = target === 1 ? 3 : target - 1 // Saturday: Friday, or Monday the 3rd
      if (twd === 1) d = target === last ? target - 2 : target + 1 // Sunday: Monday, or Friday
      return day === d
    }
    case "any":
      break
  }
  const dow = c.dayOfWeek
  switch (dow.kind) {
    case "values":
      return dow.values.has(wd)
    case "lastOfWeek":
      return wd === dow.weekday && day + 7 > last
    case "nth":
      return wd === dow.weekday && Math.ceil(day / 7) === dow.nth
    default:
      // "?" on both can't happen: parseCron refuses it.
      return false
  }
}

/** The next times a cron fires after an instant, in a time zone, up to a limit. */
function cronTimes(
  c: Cron,
  after: number,
  timeZone: string,
  count: number,
  until: number,
): number[] {
  const times: number[] = []
  const start = wallAt(after, timeZone)
  const minutes = [...c.minutes].sort((a, b) => a - b)
  const hours = [...c.hours].sort((a, b) => a - b)
  // Day by day, from today, for up to ten years.
  let date = new Date(Date.UTC(start.year, start.month - 1, start.day))
  for (let i = 0; i < 3660 && times.length < count; i++) {
    const year = date.getUTCFullYear()
    const month = date.getUTCMonth() + 1
    const day = date.getUTCDate()
    if (year > 2199) break
    if ((!c.years || c.years.has(year)) && c.months.has(month) && dayMatches(c, year, month, day)) {
      for (const hour of hours) {
        for (const minute of minutes) {
          const at = zonedInstant({ year, month, day, hour, minute, second: 0 }, timeZone)
          if (at === undefined || at <= after) continue
          if (at > until) return times
          times.push(at)
          if (times.length === count) return times
        }
      }
    }
    date = new Date(date.getTime() + 86_400_000)
  }
  return times
}

// --- expressions ----------------------------------------------------------

/** A schedule expression, read. */
export type Expression =
  | { kind: "rate"; value: number; unit: "minute" | "hour" | "day"; ms: number }
  | { kind: "cron"; cron: Cron; fields: string }
  | { kind: "at"; wall: Wall }

const unitMs = { minute: 60_000, hour: 3_600_000, day: 86_400_000 }

/** An expression read, or why Scheduler would refuse it. */
export function parseExpression(text: string): Expression | string {
  const trimmed = text.trim()
  const rate = /^rate\((\d+)\s+(minute|minutes|hour|hours|day|days)\)$/.exec(trimmed)
  if (rate) {
    const value = Number(rate[1])
    const unit = rate[2].replace(/s$/, "") as "minute" | "hour" | "day"
    if (value < 1) return "A rate is at least 1."
    return { kind: "rate", value, unit, ms: value * unitMs[unit] }
  }
  const cron = /^cron\((.*)\)$/.exec(trimmed)
  if (cron) {
    const parsed = parseCron(cron[1])
    return typeof parsed === "string"
      ? parsed
      : { kind: "cron", cron: parsed, fields: cron[1].trim() }
  }
  const at = /^at\((\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})\)$/.exec(trimmed)
  if (at) {
    const [year, month, day, hour, minute, second] = at.slice(1).map(Number)
    if (
      month < 1 ||
      month > 12 ||
      day < 1 ||
      day > daysIn(year, month) ||
      hour > 23 ||
      minute > 59 ||
      second > 59
    ) {
      return "That date and time doesn't exist."
    }
    return { kind: "at", wall: { year, month, day, hour, minute, second } }
  }
  return "An expression is rate(5 minutes), cron(0 12 * * ? *) or at(2026-12-24T18:00:00)."
}

/** What bounds a schedule's runs: its time zone, start and end, and when it was made. */
export type Timeframe = {
  timeZone: string
  /** Epoch milliseconds. */
  start?: number
  end?: number
  /** When a rate schedule started counting: its creation, or its start date. */
  created?: number
}

/**
 * A schedule's next run times after an instant (epoch milliseconds), at most
 * count of them. A rate runs from its start (or creation) every period; a
 * one-time schedule once, if it's still ahead.
 */
export function nextRuns(e: Expression, now: number, frame: Timeframe, count: number): number[] {
  const until = frame.end ?? Number.POSITIVE_INFINITY
  const after = Math.max(now, (frame.start ?? Number.NEGATIVE_INFINITY) - 1)
  if (e.kind === "at") {
    const at = zonedInstant(e.wall, frame.timeZone)
    return at !== undefined && at > now ? [at] : []
  }
  if (e.kind === "cron") return cronTimes(e.cron, after, frame.timeZone, count, until)
  const origin = frame.start ?? frame.created ?? now
  const steps = Math.max(0, Math.floor((after - origin) / e.ms) + 1)
  const times: number[] = []
  for (let k = steps; times.length < count; k++) {
    const t = origin + k * e.ms
    if (t > until) break
    if (t > now) times.push(t)
  }
  return times
}

/** A cron field in words: "every minute", "minute 0", "minutes 0 and 30". */
function fieldWords(field: string, one: string, many: string, every: string): string {
  if (field === "*") return every
  if (/^\*\/\d+$/.test(field)) return `every ${field.slice(2)} ${many}`
  return field.includes(",") || field.includes("-")
    ? `${many} ${field.replaceAll(",", ", ")}`
    : `${one} ${field}`
}

/** An expression in words, for its page: "every 5 minutes", "at 02:00 on MON-FRI". */
export function describe(e: Expression): string {
  if (e.kind === "rate") return `every ${e.value === 1 ? e.unit : `${e.value} ${e.unit}s`}`
  if (e.kind === "at") {
    const p = (n: number) => String(n).padStart(2, "0")
    return `once, on ${e.wall.year}-${p(e.wall.month)}-${p(e.wall.day)} at ${p(e.wall.hour)}:${p(e.wall.minute)}:${p(e.wall.second)}`
  }
  const [min, hour, dom, month, dow, year] = e.fields.split(/\s+/)
  const simpleTime = /^\d+$/.test(min) && /^\d+$/.test(hour)
  const time = simpleTime
    ? `at ${hour.padStart(2, "0")}:${min.padStart(2, "0")}`
    : `${fieldWords(min, "minute", "minutes", "every minute")}, ${fieldWords(hour, "hour", "hours", "every hour")}`
  const days =
    dom !== "?"
      ? dom === "*"
        ? "every day"
        : dom === "L"
          ? "on the last day of the month"
          : `on day ${dom} of the month`
      : dow === "*"
        ? "every day"
        : `on ${dow.includes("#") ? `weekday ${dow}` : dow.replace("L", " (last of the month)")}`
  const months = month === "*" ? "" : ` in ${month}`
  const years = year === "*" ? "" : ` in ${year}`
  return `${time}, ${days}${months}${years}`
}
