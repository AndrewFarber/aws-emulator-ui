// Which IAM roles Step Functions may assume, for a state machine's execution
// role, and a definition to start from. Plain functions, no React, so `just
// test-web` tests them under plain Node.

/** The service principal a state machine's role must trust. */
export const statesPrincipal = "states.amazonaws.com"

type Statement = { Effect?: string; Principal?: unknown; Action?: unknown }

/**
 * Whether a trust policy (JSON) lets Step Functions assume the role: an Allow
 * statement for sts:AssumeRole naming states.amazonaws.com. This release
 * checks it on every Task, so a role without it fails them all.
 */
export function trustsStepFunctions(trustPolicy: string): boolean {
  return trustsService(trustPolicy, statesPrincipal)
}

/** Whether a trust policy (JSON) lets an AWS service (its principal) assume the role. */
export function trustsService(trustPolicy: string, principal: string): boolean {
  let parsed: { Statement?: Statement | Statement[] }
  try {
    parsed = JSON.parse(trustPolicy)
  } catch {
    return false
  }
  const statements = Array.isArray(parsed.Statement) ? parsed.Statement : [parsed.Statement ?? {}]
  const list = (v: unknown) => (Array.isArray(v) ? v : [v])
  return statements.some((s) => {
    const service = (s.Principal as { Service?: unknown } | undefined)?.Service
    const actions = list(s.Action)
    return (
      s.Effect === "Allow" &&
      list(service).includes(principal) &&
      actions.some((a) => a === "sts:AssumeRole" || a === "sts:*" || a === "*")
    )
  })
}

/** A definition to start from: a Pass that greets, then success. */
export const starterDefinition = JSON.stringify(
  {
    Comment: "A first state machine",
    StartAt: "Greet",
    States: {
      Greet: {
        Type: "Pass",
        Parameters: { "greeting.$": "States.Format('Hello, {}!', $.name)" },
        Next: "Done",
      },
      Done: { Type: "Succeed" },
    },
  },
  null,
  2,
)
