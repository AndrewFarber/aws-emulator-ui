import { useCallerIdentity } from "@/api/sts/queries"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { errorMessage } from "@/lib/format"
import { AssumeRole } from "./assume-role"
import { AccessKeyInfo, DecodeMessage } from "./lookups"
import { SessionToken } from "./session-token"

/** STS: who the instance's calls are signed as, and temporary credentials to try. */
export function IdentityPage() {
  const instance = useHealthyInstance()

  return (
    <section className="flex flex-col gap-6" aria-labelledby="identity-title">
      <PageBreadcrumb crumbs={[{ label: "STS" }]} />
      <h1 id="identity-title" className="font-heading text-lg font-medium">
        Caller identity
      </h1>
      {/* With no healthy instance, the alert above the page says why. */}
      {instance && <CallerIdentity instance={instance} />}
      {instance && <TryIt instance={instance} />}
    </section>
  )
}

function CallerIdentity({ instance }: { instance: string }) {
  const identity = useCallerIdentity(instance)

  if (identity.isPending) {
    return <Skeleton className="h-20" />
  }
  if (identity.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't get the caller identity</AlertTitle>
        <AlertDescription>{errorMessage(identity.error)}</AlertDescription>
      </Alert>
    )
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
        Slipwork calls this instance with the instance's own long-term key: the default profile in
        the emulator_credentials file of its run folder. Everything on this page is called as this
        identity.
      </p>
    </div>
  )
}

/** Temporary credentials and lookups, one tab each. */
function TryIt({ instance }: { instance: string }) {
  return (
    <section aria-labelledby="try-title" className="flex flex-col gap-3 rounded-lg border p-4">
      <h2 id="try-title" className="font-heading font-medium">
        Try it
      </h2>
      <Tabs defaultValue="assume-role">
        <TabsList aria-label="Operation">
          <TabsTrigger value="assume-role">Assume a role</TabsTrigger>
          <TabsTrigger value="session-token">Session token</TabsTrigger>
          <TabsTrigger value="access-key">Access key info</TabsTrigger>
          <TabsTrigger value="decode">Decode a message</TabsTrigger>
        </TabsList>
        <TabsContent value="assume-role" className="pt-3">
          <AssumeRole instance={instance} />
        </TabsContent>
        <TabsContent value="session-token" className="pt-3">
          <SessionToken instance={instance} />
        </TabsContent>
        <TabsContent value="access-key" className="pt-3">
          <AccessKeyInfo instance={instance} />
        </TabsContent>
        <TabsContent value="decode" className="pt-3">
          <DecodeMessage instance={instance} />
        </TabsContent>
      </Tabs>
      <p className="text-xs text-muted-foreground">
        AssumeRole and GetSessionToken are partial in this release: their access key IDs start with
        EMULATOR rather than AWS's ASIA, and session tags and revocation don't take effect.
      </p>
    </section>
  )
}
