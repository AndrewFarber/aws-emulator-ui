import { Link, useNavigate, useParams } from "@tanstack/react-router"
import type { RegionParams } from "@/api/types"

import type { Vpc } from "@/api/vpc/client"
import { useSetVpcDnsHostnames, useVpc } from "@/api/vpc/queries"
import { CallFailed } from "@/components/call-failed"
import { CopyButton } from "@/components/copy-button"
import { useWhere } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Badge } from "@/components/ui/badge"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"
import { DeleteVpcButton } from "./delete-vpc-button"
import { InternetGatewaysSection } from "./internet-gateways-section"
import { onOff } from "./labels"
import { MapSection } from "./map-section"
import { NameDialog } from "./name-dialog"
import { RouteTablesSection } from "./route-tables-section"
import { SecurityGroupTable } from "./security-group-table"
import { SubnetsSection } from "./subnets-section"

/** One VPC: its details, subnets, route tables, internet gateways and security groups. */
export function VpcPage() {
  const where = useWhere()
  const { vpc } = useParams({ from: "/vpc/vpcs/$vpc" })
  const navigate = useNavigate()

  return (
    <section className="flex flex-col gap-4" aria-labelledby="vpc-title">
      <PageBreadcrumb
        crumbs={[{ label: "VPCs", onOpen: () => navigate({ to: "/vpc/vpcs" }) }, { label: vpc }]}
      />
      <VpcView where={where} vpcId={vpc} />
    </section>
  )
}

function VpcView({ where, vpcId }: { where: RegionParams; vpcId: string }) {
  const details = useVpc(where, vpcId)
  const navigate = useNavigate()

  if (details.isPending) {
    return <Skeleton className="h-32" />
  }
  if (details.isError) {
    return <CallFailed error={details.error}>Couldn't open VPC {vpcId}</CallFailed>
  }
  const v = details.data
  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-4">
        <h1 id="vpc-title" className="font-heading text-lg font-medium break-all">
          {v.name || v.id}
        </h1>
        <DeleteVpcButton
          where={where}
          vpcId={v.id}
          size="default"
          onDeleted={() => navigate({ to: "/vpc/vpcs" })}
        />
      </div>
      <Details where={where} vpc={v} />
      <Tabs defaultValue="map">
        <TabsList aria-label="VPC views">
          <TabsTrigger value="map">Map</TabsTrigger>
          <TabsTrigger value="subnets">Subnets</TabsTrigger>
          <TabsTrigger value="route-tables">Route tables</TabsTrigger>
          <TabsTrigger value="internet-gateways">Internet gateways</TabsTrigger>
          <TabsTrigger value="security-groups">Security groups</TabsTrigger>
        </TabsList>
        <TabsContent value="map" className="pt-3">
          <MapSection where={where} vpc={v} />
        </TabsContent>
        <TabsContent value="subnets" className="pt-3">
          <SubnetsSection where={where} vpc={v} />
        </TabsContent>
        <TabsContent value="route-tables" className="pt-3">
          <RouteTablesSection where={where} vpc={v} />
        </TabsContent>
        <TabsContent value="internet-gateways" className="pt-3">
          <InternetGatewaysSection where={where} vpcId={v.id} />
        </TabsContent>
        <TabsContent value="security-groups" className="pt-3">
          <SecurityGroupTable where={where} vpcId={v.id} />
        </TabsContent>
      </Tabs>
    </div>
  )
}

function Details({ where, vpc }: { where: RegionParams; vpc: Vpc }) {
  const setDnsHostnames = useSetVpcDnsHostnames(where, vpc.id)

  async function toggleDnsHostnames(enabled: boolean) {
    try {
      await setDnsHostnames.mutateAsync(enabled)
    } catch (err) {
      toast.error("Couldn't change DNS hostnames", { description: errorMessage(err) })
    }
  }

  return (
    <section aria-labelledby="vpc-details-title" className="flex flex-col gap-3">
      <h2 id="vpc-details-title" className="font-heading font-medium">
        Details
      </h2>
      <dl className="grid grid-cols-[auto_1fr] items-center gap-x-6 gap-y-1 text-sm">
        <dt className="text-muted-foreground">VPC ID</dt>
        <dd className="flex items-center gap-2 font-mono text-xs">
          {vpc.id}
          <CopyButton text={vpc.id} what="VPC ID" />
          {vpc.isDefault && <Badge variant="secondary">Default</Badge>}
        </dd>
        {vpc.stack && (
          <>
            <dt className="text-muted-foreground">Stack</dt>
            <dd>
              <Link
                to="/cloudformation/stacks/$stack"
                params={{ stack: vpc.stack }}
                className="underline-offset-4 hover:underline"
              >
                {vpc.stack}
              </Link>
            </dd>
          </>
        )}
        <dt className="text-muted-foreground">Name</dt>
        <dd className="flex items-center gap-1">
          <span>{vpc.name || "—"}</span>
          <NameDialog where={where} resourceId={vpc.id} name={vpc.name} />
        </dd>
        <dt className="text-muted-foreground">IPv4 CIDR</dt>
        <dd className="font-mono text-xs">{vpc.cidrs.join(", ")}</dd>
        <dt className="text-muted-foreground">State</dt>
        <dd>{vpc.state}</dd>
        <dt className="text-muted-foreground">DNS hostnames</dt>
        <dd className="flex items-center gap-2">
          <Switch
            aria-label="DNS hostnames"
            checked={vpc.dnsHostnames}
            disabled={setDnsHostnames.isPending}
            onCheckedChange={toggleDnsHostnames}
          />
          <span>{onOff(vpc.dnsHostnames)}</span>
        </dd>
        <dt className="text-muted-foreground">DNS resolution</dt>
        <dd>{onOff(vpc.dnsSupport)}</dd>
      </dl>
    </section>
  )
}
