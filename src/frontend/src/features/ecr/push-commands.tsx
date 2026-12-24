import { useInstanceChoice } from "@/components/instance-provider"
import { pushCommands } from "./image-refs"

/** The region the commands use when the instance doesn't report one. */
const defaultRegion = "us-east-1"

/** The commands that push an image with Docker, to copy. */
export function PushCommands({ repository }: { repository: string }) {
  const { current, region } = useInstanceChoice()
  if (!current?.endpoint) return null

  const registry = new URL(current.endpoint).host
  const commands = pushCommands({
    registry,
    repository,
    region: region ?? defaultRegion,
    runDir: current.runDir ?? "<run folder>",
  })

  return (
    <section aria-labelledby="push-commands-title" className="flex flex-col gap-3">
      <h2 id="push-commands-title" className="font-heading font-medium">
        Push commands
      </h2>
      <div className="flex flex-col gap-2 rounded-lg border p-3">
        <pre className="overflow-auto rounded-md bg-muted/40 p-2 font-mono text-xs">{commands}</pre>
        <p className="text-xs text-muted-foreground">
          To push a real image with Docker. Nothing else in the app needs Docker: Push test image
          above goes through ECR&apos;s API. The repository URI ECR reports names a host that
          doesn&apos;t resolve, so these use the instance&apos;s endpoint, {registry}, instead.
        </p>
      </div>
    </section>
  )
}
