import type { ParameterSummary } from "@/api/ssm/client"
import { CopyButton } from "@/components/copy-button"
import { useInstanceChoice, useWhere } from "@/components/instance-provider"
import { cliCommand, resolveReference } from "./values"

/**
 * What hands a parameter on to other code, each with a copy button: its name,
 * ARN, value (once shown), a CloudFormation dynamic reference pinned to this
 * version, and the AWS CLI command that reads it from the instance.
 */
export function ParameterReferences({
  parameter,
  value,
}: {
  parameter: ParameterSummary
  /** The value as shown, or undefined while a SecureString's is hidden. */
  value: string | undefined
}) {
  const { current: instance } = useInstanceChoice()
  const { region } = useWhere()
  const rows: Array<{ label: string; what: string; text: string }> = [
    { label: "Name", what: "name", text: parameter.name },
    { label: "ARN", what: "ARN", text: parameter.arn },
    ...(value === undefined ? [] : [{ label: "Value", what: "value", text: value }]),
    {
      label: "Reference",
      what: "dynamic reference",
      text: resolveReference(parameter.name, parameter.type, parameter.version),
    },
    ...(instance?.endpoint
      ? [
          {
            label: "CLI",
            what: "CLI command",
            text: cliCommand(parameter.name, parameter.type, {
              endpoint: instance.endpoint,
              region,
              runDir: instance.runDir,
            }),
          },
        ]
      : []),
  ]

  return (
    <section aria-label="Copy" className="flex flex-col gap-1">
      <h3 className="text-sm font-medium">Copy</h3>
      {rows
        .filter((row) => row.text !== "")
        .map((row) => (
          <div key={row.label} className="flex items-center gap-2 text-sm">
            <span className="w-20 shrink-0 text-muted-foreground">{row.label}</span>
            <code className="min-w-0 flex-1 truncate text-xs" title={row.text}>
              {row.text}
            </code>
            <CopyButton text={row.text} what={row.what} />
          </div>
        ))}
      <p className="text-xs text-muted-foreground">
        The CLI must trust the instance's certificate, as the app does.
      </p>
    </section>
  )
}
