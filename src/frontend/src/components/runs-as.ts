// How the Start dialog runs a managed instance: the person's choice while this
// machine still offers it, else the first way it offers (it may have changed
// since the dialog opened: Docker started or stopped, aws-emulator left PATH).

import type { RunsAs } from "@/api/types"

/** The way to run: chosen, if offered names it; else offered's first; process when it offers none. */
export function runsAsChoice(chosen: RunsAs, offered: RunsAs[]): RunsAs {
  if (offered.includes(chosen)) {
    return chosen
  }
  return offered[0] ?? "process"
}
