import { connectLines } from "@/api/eks/connect"
import type { Cluster } from "@/api/eks/map"
import type { RegionParams } from "@/api/types"
import { CopyButton } from "@/components/copy-button"
import { useInstanceChoice } from "@/components/instance-provider"

/** How to reach the cluster with kubectl, then its settings, each with a copy button. */
export function OverviewTab({ where, cluster }: { where: RegionParams; cluster: Cluster }) {
  const current = useInstanceChoice().current
  const lines = connectLines({
    cluster: cluster.name,
    region: cluster.region,
    endpoint: current?.endpoint ?? "",
    port: where.instance,
    ...(current?.runDir && { runDir: current.runDir }),
  })
  const settings: { label: string; value?: string }[] = [
    { label: "API server endpoint", value: cluster.endpoint },
    { label: "OIDC issuer", value: cluster.oidcIssuer },
    { label: "Authentication mode", value: cluster.authenticationMode },
    { label: "Cluster role", value: cluster.roleArn },
    { label: "Subnets", value: cluster.subnets.join(", ") },
    { label: "Cluster security group", value: cluster.securityGroup },
    { label: "Service CIDR", value: cluster.serviceCidr },
    { label: "Public endpoint", value: cluster.publicAccess ? "yes" : "no" },
    { label: "ARN", value: cluster.arn },
  ]
  return (
    <div className="flex flex-col gap-6">
      <section aria-labelledby="connect-title" className="flex flex-col gap-2">
        <div className="flex items-center gap-1">
          <h2 id="connect-title" className="font-medium">
            Connect with kubectl
          </h2>
          <CopyButton text={lines} what="the lines that connect kubectl" />
        </div>
        <pre className="overflow-auto rounded-lg border bg-muted p-3 font-mono text-xs">
          {lines}
        </pre>
        <p className="text-sm text-muted-foreground">
          The cluster&apos;s endpoint is a small Kubernetes API on this machine: it lists namespaces
          and takes Deployments, whose pods stay Pending. The kubeconfig goes to a file of its own,
          so ~/.kube/config stays as it is.
          {!current?.runDir &&
            " This instance wasn't started here, so the CLI needs its keys and CA too."}
        </p>
      </section>
      <dl
        aria-label="Settings"
        className="grid grid-cols-[minmax(0,14rem)_1fr] gap-x-4 gap-y-2 text-sm"
      >
        {settings
          .filter((s) => s.value)
          .map((s) => (
            <div key={s.label} className="contents">
              <dt className="text-muted-foreground">{s.label}</dt>
              <dd className="flex min-w-0 items-center gap-1 font-mono text-xs">
                <span className="truncate">{s.value}</span>
                <CopyButton text={s.value ?? ""} what={s.label.toLowerCase()} />
              </dd>
            </div>
          ))}
        {Object.keys(cluster.tags).length > 0 && (
          <div className="contents">
            <dt className="text-muted-foreground">Tags</dt>
            <dd className="font-mono text-xs">
              {Object.entries(cluster.tags)
                .map(([k, v]) => `${k}=${v}`)
                .join(" ")}
            </dd>
          </div>
        )}
      </dl>
    </div>
  )
}
