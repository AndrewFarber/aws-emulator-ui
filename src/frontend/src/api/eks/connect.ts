// What a person pastes to reach a cluster from a shell: the AWS CLI pointed at
// this instance, a kubeconfig of its own for the cluster, then kubectl. Plain
// functions, no React, so `just test-frontend` tests them under plain Node.

import { exportLine, runFolderEnv, shellQuote } from "../../lib/shell.ts"

/** Where the cluster is and how to reach its instance. */
export type ConnectTarget = {
  cluster: string
  region: string
  /** The instance's HTTPS endpoint. */
  endpoint: string
  /** The instance's port: names the kubeconfig, so instances don't share one. */
  port: string
  /** The instance's run folder, holding its AWS CLI profile; unknown for an external one. */
  runDir?: string
}

/**
 * Shell lines that connect kubectl to the cluster. With the run folder, the
 * AWS CLI uses the instance's own profile (endpoint, region, CA, keys); the
 * kubeconfig goes to a file of its own, so ~/.kube/config stays as it is.
 */
export function connectLines(t: ConnectTarget): string {
  // Left unquoted on purpose, so the shell expands ~; the port is digits only.
  const kubeconfig = `~/.kube/emulator-ui-${t.port}`
  const cli = t.runDir
    ? runFolderEnv(t.runDir, t.region).map((assignment) => `export ${assignment}`)
    : [exportLine("AWS_ENDPOINT_URL", t.endpoint), exportLine("AWS_REGION", t.region)]
  return [
    ...cli,
    `aws eks update-kubeconfig --name ${shellQuote(t.cluster)} --kubeconfig ${kubeconfig}`,
    `export KUBECONFIG=${kubeconfig}`,
    "kubectl get namespaces",
  ].join("\n")
}

/** A Kubernetes version's next minor, the only one an upgrade may go to: 1.36 to 1.37. */
export function nextMinor(version: string): string | undefined {
  const match = /^(\d+)\.(\d+)$/.exec(version)
  return match ? `${match[1]}.${Number(match[2]) + 1}` : undefined
}

/** Whether a version is behind another: a node group's against its cluster's. */
export function behind(version: string | undefined, of: string): boolean {
  if (!version) return false
  const [a, b] = [version, of].map((v) => v.split(".").map(Number))
  return a[0] < b[0] || (a[0] === b[0] && a[1] < b[1])
}

/** Why a scaling can't be saved: min ≤ desired ≤ max, max at least 1. */
export function scalingProblem(min: number, desired: number, max: number): string | undefined {
  if (![min, desired, max].every((n) => Number.isInteger(n) && n >= 0))
    return "Sizes are whole numbers, 0 or more."
  if (max < 1) return "The maximum is at least 1."
  if (min > desired) return "The minimum can't be above the desired size."
  if (desired > max) return "The desired size can't be above the maximum."
  return undefined
}
