// The smoke test's failure report lists only Electron's processes, out of
// everything `ps` shows: these check it picks them out.

import assert from "node:assert/strict"
import { test } from "node:test"
import { parsePs, processTree } from "./smoke-diagnostics.ts"

const ps = `  PID  PPID %CPU   RSS STAT     ELAPSED COMMAND
    1     0  0.0  1000 Ss    01:00:00 init
  200     1  1.0  2000 Sl       05:00 node smoke.mjs
  300   200 12.0  9000 Sl       04:59 electron --ozone-platform=x11 app
  320   310 99.9  8000 Rl       04:58 electron --type=renderer
  310   300  0.5  4000 S        04:58 electron --type=zygote
  330   300  3.0  5000 Sl       04:58 electron --type=gpu-process
  400     1  0.0  1000 S        04:00 aws-emulator --port 9481
`

test("parsePs reads each process and its parent, skipping the header", () => {
  const processes = parsePs(ps)
  assert.deepEqual(
    processes.map((process) => [process.pid, process.ppid]),
    [
      [1, 0],
      [200, 1],
      [300, 200],
      [320, 310],
      [310, 300],
      [330, 300],
      [400, 1],
    ],
  )
})

test("processTree keeps the process and everything under it, even listed before its parent", () => {
  const tree = processTree(parsePs(ps), 300)
  assert.deepEqual(
    tree.map((process) => process.pid),
    [300, 320, 310, 330],
  )
  assert.match(tree[1]?.line ?? "", /--type=renderer/)
})

test("processTree of a process that has gone is empty", () => {
  assert.deepEqual(processTree(parsePs(ps), 999), [])
})
