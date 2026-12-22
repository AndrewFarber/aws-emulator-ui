// What the smoke test records so a failure on CI says where the app was stuck,
// not only which step timed out: the app's log while it runs, and a report
// when a step fails. CI uploads both with the screenshots.
//
// electron.log    Electron's own output with Chromium logging on, the window's
//                 console and page errors, and a timestamped line whenever the
//                 window stops or starts answering or a process goes
// diagnostics.txt written when a step fails, and printed: each Electron
//                 process's CPU, whether the main process and the page answer,
//                 and where the page's JavaScript is, if it is running

import { execFileSync } from "node:child_process"
import { createWriteStream, readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import type { CDPSession, ElectronApplication, Page } from "playwright-core"

/** One line of `ps`: a process, its parent, and how busy it is. */
export type ProcessLine = { pid: number; ppid: number; line: string }

/** The `ps` columns the report shows, in order. */
const psColumns = "pid,ppid,pcpu,rss,stat,etime,args"

/** Reads `ps -o pid,ppid,…` output (header first) into its lines. */
export function parsePs(output: string): ProcessLine[] {
  const lines = output.split("\n").slice(1)
  const processes: ProcessLine[] = []
  for (const line of lines) {
    const [pid, ppid] = line.trim().split(/\s+/)
    if (pid === undefined || ppid === undefined || pid === "") continue
    processes.push({ pid: Number(pid), ppid: Number(ppid), line })
  }
  return processes
}

/** The process and every process under it, in `ps`'s order. */
export function processTree(processes: ProcessLine[], root: number): ProcessLine[] {
  const inTree = new Set([root])
  // Parents come and go in any order, so repeat until nothing is added.
  let added = true
  while (added) {
    added = false
    for (const process of processes) {
      if (!inTree.has(process.pid) && inTree.has(process.ppid)) {
        inTree.add(process.pid)
        added = true
      }
    }
  }
  return processes.filter((process) => inTree.has(process.pid))
}

/** Rejects when the promise hasn't settled in time: a stuck process can't hold up the report. */
async function within<T>(ms: number, promise: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`no answer in ${ms / 1000} s`)), ms)
  })
  try {
    return await Promise.race([promise, deadline])
  } finally {
    clearTimeout(timer)
  }
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Writes the app's output, its window's console and its window's state changes
 * to electron.log in the folder, until the app ends. Returns a DevTools
 * session on the window for the report, opened now: opening one once the page
 * is stuck may never finish.
 */
export async function recordApp(
  app: ElectronApplication,
  window: Page,
  folder: string,
  label: string,
): Promise<CDPSession> {
  const log = createWriteStream(join(folder, "electron.log"), { flags: "a" })
  const stamp = () => new Date().toISOString()
  log.write(`\n== ${stamp()} ${label}\n`)
  app.process().stdout?.on("data", (data) => log.write(data))
  app.process().stderr?.on("data", (data) => log.write(data))
  window.on("console", (entry) =>
    log.write(`${stamp()} [console.${entry.type()}] ${entry.text()}\n`),
  )
  window.on("pageerror", (error) => log.write(`${stamp()} [page error] ${error.stack ?? error}\n`))
  // In the main process: its console.log reaches the log through stdout.
  await app.evaluate(({ app: electronApp, BrowserWindow }) => {
    const note = (what: string) => console.log(`${new Date().toISOString()} [smoke] ${what}`)
    for (const win of BrowserWindow.getAllWindows()) {
      win.on("unresponsive", () => note("the window stopped answering"))
      win.on("responsive", () => note("the window answers again"))
      win.webContents.on("render-process-gone", (_event, details) =>
        note(`the window's renderer went: ${details.reason} (${details.exitCode})`),
      )
    }
    electronApp.on("child-process-gone", (_event, details) =>
      note(`the ${details.type} process went: ${details.reason} (${details.exitCode})`),
    )
    note("recording the window")
  })
  // The debugger is on from the start: a page whose script never yields can
  // still be paused then, but can't turn the debugger on.
  const cdp = await window.context().newCDPSession(window)
  await cdp.send("Debugger.enable")
  return cdp
}

/** A process's CPU time so far, in clock ticks, from /proc (Linux); undefined once it's gone. */
function cpuTicks(pid: number): number | undefined {
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, "utf8")
    // The fields after the command's closing parenthesis; utime and stime are the 12th and 13th.
    const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ")
    return Number(fields[11]) + Number(fields[12])
  } catch {
    return undefined
  }
}

/** Clock ticks per second on Linux (getconf CLK_TCK). */
const ticksPerSecond = 100

/**
 * Each Electron process's CPU over the last second, then its `ps` line (state,
 * memory, command). ps's own %CPU is an average over the process's whole life.
 */
async function processReport(app: ElectronApplication): Promise<string> {
  const root = app.process().pid
  if (root === undefined) return "Electron has no process"
  const output = execFileSync("ps", ["-eo", psColumns], { encoding: "utf8" })
  const tree = processTree(parsePs(output), root)
  const before = tree.map((process) => cpuTicks(process.pid))
  await new Promise((resolve) => setTimeout(resolve, 1_000))
  const header = `CPU 1 s ${output.split("\n")[0] ?? ""}`
  const lines = tree.map((process, index) => {
    const start = before[index]
    const end = cpuTicks(process.pid)
    const busy =
      start === undefined || end === undefined
        ? "gone"
        : `${Math.round(((end - start) / ticksPerSecond) * 100)}%`
    return `${busy.padStart(7)} ${process.line}`.slice(0, 220)
  })
  return [header, ...lines].join("\n")
}

/** Asks the main process for its view of the processes and the window. */
async function mainReport(app: ElectronApplication): Promise<string> {
  const state = await within(
    5_000,
    app.evaluate(({ app: electronApp, BrowserWindow }) => ({
      // Which kind each process is; their CPU is in the ps part above.
      processes: electronApp
        .getAppMetrics()
        .map((metric) => ({ type: metric.type, pid: metric.pid })),
      windows: BrowserWindow.getAllWindows().map((win) => ({
        url: win.webContents.getURL(),
        crashed: win.webContents.isCrashed(),
      })),
    })),
  )
  return JSON.stringify(state, null, 2)
}

/** Where the page's JavaScript is now, with the code around each place: it is minified. */
async function scriptReport(cdp: CDPSession): Promise<string> {
  const paused = new Promise<{
    callFrames: {
      functionName: string
      url: string
      location: { scriptId: string; lineNumber: number; columnNumber?: number }
    }[]
  }>((resolve) => cdp.once("Debugger.paused", resolve))
  await within(10_000, cdp.send("Debugger.pause"))
  // An idle page pauses only when it next runs JavaScript.
  const event = await within(10_000, paused).catch(() => undefined)
  if (event === undefined) return "no JavaScript ran in 10 s: the page's script is idle"
  const frames: string[] = []
  for (const frame of event.callFrames.slice(0, 15)) {
    const { scriptId, lineNumber, columnNumber = 0 } = frame.location
    const name = frame.functionName || "(anonymous)"
    frames.push(`${name} ${frame.url}:${lineNumber + 1}:${columnNumber + 1}`)
    const source = await within(5_000, cdp.send("Debugger.getScriptSource", { scriptId }))
      .then((result) => result.scriptSource.split("\n")[lineNumber] ?? "")
      .catch(() => "")
    const start = Math.max(0, columnNumber - 120)
    frames.push(
      `    ${source.slice(start, columnNumber)} ‸ ${source.slice(columnNumber, columnNumber + 120)}`,
    )
  }
  await cdp.send("Debugger.resume").catch(() => undefined)
  return frames.join("\n")
}

/**
 * Reports on the app after a failed step, to stderr and to diagnostics.txt in
 * the folder, if one is given. Each part has a deadline and says why it failed,
 * so a stuck process shows as such instead of stopping the report.
 */
export async function reportApp(
  app: ElectronApplication,
  window: Page,
  cdp: CDPSession | undefined,
  folder: string | undefined,
): Promise<void> {
  const parts: [string, () => Promise<string> | string][] = [
    ["Electron's processes (ps)", () => processReport(app)],
    ["the main process's view", () => mainReport(app)],
    [
      "the page answers",
      async () =>
        `yes: ${await within(
          5_000,
          window.evaluate(() => document.readyState),
        )}`,
    ],
    [
      "the page's JavaScript",
      () => (cdp ? scriptReport(cdp) : "no DevTools session (no SMOKE_SCREENSHOTS)"),
    ],
  ]
  const sections: string[] = []
  for (const [title, part] of parts) {
    let body: string
    try {
      body = await part()
    } catch (error) {
      body = `failed: ${message(error)}`
    }
    sections.push(`== ${title}\n${body}`)
  }
  const report = `${sections.join("\n\n")}\n`
  console.error(report)
  if (folder) writeFileSync(join(folder, "diagnostics.txt"), report)
}
