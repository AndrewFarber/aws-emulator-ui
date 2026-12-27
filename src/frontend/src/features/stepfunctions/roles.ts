// Which IAM roles Step Functions may assume for a state machine's execution
// role, and a definition to start from. Plain functions, no React, so
// `just test-frontend` tests them under plain Node.

import { trustsService } from "../../api/iam/policies.ts"
import { statesPrincipal } from "../../api/stepfunctions/map.ts"

/**
 * Whether a trust policy (JSON) lets Step Functions assume the role: an Allow
 * statement for sts:AssumeRole naming states.amazonaws.com. This release
 * checks it on every Task, so a role without it fails them all.
 */
export function trustsStepFunctions(trustPolicy: string): boolean {
  return trustsService(trustPolicy, statesPrincipal)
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
