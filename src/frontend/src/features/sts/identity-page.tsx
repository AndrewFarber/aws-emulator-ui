import { useSearch } from "@tanstack/react-router"
import { useCallerIdentity } from "@/api/sts/queries"
import type { RegionParams } from "@/api/types"
import { CallFailed } from "@/components/call-failed"
import { useWhere } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { AssumeRole } from "./assume-role"
import { AccessKeyInfo, DecodeMessage } from "./lookups"
import { SessionToken } from "./session-token"
import { StartedSessions } from "./started-sessions"

/** STS: who the instance's calls are signed as, and temporary credentials to try. */
export function IdentityPage() {
  const where = useWhere()
  // A role to start with, when IAM's role page opened this one.
  const { role } = useSearch({ from: "/sts" })

  return (
    <section className="flex flex-col gap-6" aria-labelledby="identity-title">
      <PageBreadcrumb crumbs={[{ label: "STS" }]} />
      <h1 id="identity-title" className="font-heading text-lg font-medium">
        Caller identity
      </h1>
      <CallerIdentity where={where} />
      <TryIt where={where} initialRole={role} />
      <StartedSessions where={where} />
    </section>
  )
}

function CallerIdentity({ where }: { where: RegionParams }) {
  const identity = useCallerIdentity(where)

  if (identity.isPending) {
    return <Skeleton className="h-20" />
  }
  if (identity.isError) {
    return <CallFailed error={identity.error}>Couldn't get the caller identity</CallFailed>
  }
  return (
    <div className="flex flex-col gap-2">
      <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-muted-foreground">Account</dt>
        <dd className="font-mono text-xs">{identity.data.account}</dd>
        <dt className="text-muted-foreground">ARN</dt>
        <dd className="font-mono text-xs break-all">{identity.data.arn}</dd>
        <dt className="text-muted-foreground">User ID</dt>
        <dd className="font-mono text-xs break-all">{identity.data.userId}</dd>
      </dl>
      <p className="text-xs text-muted-foreground">
        AWS Emulator UI calls this instance with the instance's own long-term key: the default
        profile in the emulator_credentials file of its run folder. Everything on this page is
        called as this identity.
      </p>
    </div>
  )
}

/** Temporary credentials, one tab each, then the rarer lookups. */
function TryIt({ where, initialRole }: { where: RegionParams; initialRole?: string }) {
  return (
    <section aria-labelledby="try-title" className="flex flex-col gap-3 rounded-lg border p-4">
      <h2 id="try-title" className="font-heading font-medium">
        Try it
      </h2>
      <Tabs defaultValue="assume-role">
        <TabsList aria-label="Operation">
          <TabsTrigger value="assume-role">Assume a role</TabsTrigger>
          <TabsTrigger value="session-token">Session token</TabsTrigger>
          <TabsTrigger value="lookups">Lookups</TabsTrigger>
        </TabsList>
        <TabsContent value="assume-role" className="pt-3">
          <AssumeRole where={where} initialRole={initialRole} />
        </TabsContent>
        <TabsContent value="session-token" className="pt-3">
          <SessionToken where={where} />
        </TabsContent>
        <TabsContent value="lookups" className="flex flex-col gap-6 pt-3">
          <AccessKeyInfo where={where} />
          <DecodeMessage where={where} />
        </TabsContent>
      </Tabs>
      <p className="text-xs text-muted-foreground">
        The instance checks a role&apos;s trust policy, and a session&apos;s policies and session
        policies, on each call it signs. Its access key IDs start with EMUL, where AWS&apos;s start
        with ASIA.
      </p>
    </section>
  )
}
