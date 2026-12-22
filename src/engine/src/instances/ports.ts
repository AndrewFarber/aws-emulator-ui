// Who holds a TCP port on this machine.

import { readdir, readFile, readlink } from "node:fs/promises"
import { connect } from "node:net"

/** Whether something accepts connections on 127.0.0.1:port. */
export function portInUse(port: number): Promise<boolean> {
  return new Promise((resolve) => {
    const socket = connect({ host: "127.0.0.1", port, timeout: 500 })
    socket.once("connect", () => {
      socket.destroy()
      resolve(true)
    })
    socket.once("timeout", () => {
      socket.destroy()
      resolve(false)
    })
    socket.once("error", () => resolve(false))
  })
}

/** Whether a process listens on the port, as far as the system can tell. */
export type Listening = "yes" | "no" | "unknown"

/**
 * Whether a process in the process group pgid holds a TCP socket listening on
 * port, read from /proc. "unknown" where /proc can't tell (not Linux).
 */
export async function groupListensOn(pgid: number, port: number): Promise<Listening> {
  const sockets = await listeningSockets(port)
  if (sockets === undefined) {
    return "unknown"
  }
  if (sockets.size === 0) {
    return "no"
  }
  for (const pid of await groupMembers(pgid)) {
    if (await holdsSocket(pid, sockets)) {
      return "yes"
    }
  }
  return "no"
}

/** The "socket:[inode]" links of the sockets listening on port; undefined without /proc. */
async function listeningSockets(port: number): Promise<Set<string> | undefined> {
  const sockets = new Set<string>()
  let read = false
  for (const table of ["/proc/net/tcp", "/proc/net/tcp6"]) {
    let text: string
    try {
      text = await readFile(table, "utf8")
    } catch {
      continue
    }
    read = true
    // sl local_address rem_address st tx:rx tr:when retrnsmt uid timeout inode
    for (const line of text.split("\n").slice(1)) {
      const fields = line.trim().split(/\s+/)
      const listening = fields[3] === "0A"
      const localPort = Number.parseInt(fields[1]?.split(":").at(-1) ?? "", 16)
      if (fields.length >= 10 && listening && localPort === port) {
        sockets.add(`socket:[${fields[9]}]`)
      }
    }
  }
  return read ? sockets : undefined
}

/** The pids whose process group is pgid, from /proc/<pid>/stat. */
async function groupMembers(pgid: number): Promise<number[]> {
  const members: number[] = []
  for (const name of await readdir("/proc").catch(() => [] as string[])) {
    if (!/^\d+$/.test(name)) {
      continue
    }
    const stat = await readFile(`/proc/${name}/stat`, "utf8").catch(() => "")
    // The command name is in parentheses and may hold spaces; fields follow its ")".
    const after = stat.slice(stat.lastIndexOf(")") + 2).split(" ")
    // After ")": state, ppid, pgrp.
    if (Number(after[2]) === pgid) {
      members.push(Number(name))
    }
  }
  return members
}

/** Whether the process pid has one of the sockets open. */
async function holdsSocket(pid: number, sockets: Set<string>): Promise<boolean> {
  const dir = `/proc/${pid}/fd`
  for (const fd of await readdir(dir).catch(() => [] as string[])) {
    const link = await readlink(`${dir}/${fd}`).catch(() => "")
    if (sockets.has(link)) {
      return true
    }
  }
  return false
}
