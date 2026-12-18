import { stackCapabilities } from "@/api/cloudformation/client"
import { Switch } from "@/components/ui/switch"

/** Whether the chosen capabilities cover every one a template needs. */
export function coversCapabilities(required: string[], chosen: string[]): boolean {
  // Named IAM resources need CAPABILITY_NAMED_IAM, which also covers unnamed ones.
  const namedIam = chosen.includes("CAPABILITY_NAMED_IAM")
  return required.every(
    (capability) => chosen.includes(capability) || (capability === "CAPABILITY_IAM" && namedIam),
  )
}

/** Switches for the capabilities a template needs, saying why it needs them. */
export function CapabilityFields({
  required,
  reason,
  chosen,
  onChange,
}: {
  required: string[]
  reason?: string
  chosen: string[]
  onChange: (chosen: string[]) => void
}) {
  if (required.length === 0) {
    return null
  }

  function toggle(capability: string, on: boolean) {
    const others = chosen.filter((c) => c !== capability)
    onChange(on ? [...others, capability] : others)
  }

  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="text-sm font-medium">Capabilities</legend>
      <p className="text-sm text-muted-foreground">
        {reason ?? "The template needs capabilities."} Needs: {required.join(", ")}.
      </p>
      {stackCapabilities.map((capability) => (
        <div key={capability} className="flex items-center gap-3 text-sm">
          <Switch
            aria-label={capability}
            checked={chosen.includes(capability)}
            onCheckedChange={(on) => toggle(capability, on)}
          />
          <span className="font-mono text-xs">{capability}</span>
        </div>
      ))}
    </fieldset>
  )
}
