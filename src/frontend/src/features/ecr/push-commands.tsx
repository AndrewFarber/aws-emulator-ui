import { useInstanceChoice } from "@/components/instance-provider"

/** The region the commands use when the instance doesn't report one. */
const defaultRegion = "us-east-1"

/**
 * The commands that push an image with Docker: log in with the instance's own
 * keys and endpoint, tag, push. They use the instance's endpoint as the
 * registry, since that is where it serves Docker's registry API.
 */
export function PushCommands({ repository }: { repository: string }) {
  const { current } = useInstanceChoice()
  if (!current?.endpoint) return null

  const registry = new URL(current.endpoint).host
  const runDir = current.runDir ?? "<run folder>"
  const region = current.details?.region ?? defaultRegion
  const image = `${registry}/${repository}:latest`
  const commands = [
    "# Once: let Docker trust the instance's certificate",
    `sudo mkdir -p /etc/docker/certs.d/${registry}`,
    `sudo cp ${runDir}/ca.pem /etc/docker/certs.d/${registry}/ca.crt`,
    "",
    "# Log in, with the instance's own keys and endpoint",
    `AWS_CONFIG_FILE=${runDir}/config AWS_SHARED_CREDENTIALS_FILE=${runDir}/emulator_credentials \\`,
    `  aws ecr get-login-password --region ${region} \\`,
    `  | docker login --username AWS --password-stdin ${registry}`,
    "",
    "# Tag a local image and push it",
    `docker tag my-image:latest ${image}`,
    `docker push ${image}`,
  ].join("\n")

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
