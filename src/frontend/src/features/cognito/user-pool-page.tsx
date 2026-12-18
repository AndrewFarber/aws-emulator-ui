import { useNavigate, useParams } from "@tanstack/react-router"

import type { PasswordPolicy, UserPoolDetails } from "@/api/cognito/client"
import { useUserPool } from "@/api/cognito/queries"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { errorMessage, formatDate } from "@/lib/format"
import { AppClientsTab } from "./app-clients-tab"
import { GroupsTab } from "./groups-tab"
import { SignInTab } from "./sign-in-tab"
import { UsersTab } from "./users-tab"

/** One user pool: its details, users, groups and app clients, and a sign-in to try it. */
export function UserPoolPage() {
  const instance = useHealthyInstance()
  const { pool } = useParams({ from: "/cognito/$pool" })
  const navigate = useNavigate()

  return (
    <section className="flex flex-col gap-4" aria-labelledby="user-pool-title">
      <PageBreadcrumb
        crumbs={[{ label: "Cognito", onOpen: () => navigate({ to: "/cognito" }) }, { label: pool }]}
      />
      {instance ? (
        <UserPoolView instance={instance} pool={pool} />
      ) : (
        <h1 id="user-pool-title" className="font-heading text-lg font-medium break-all">
          {pool}
        </h1>
      )}
    </section>
  )
}

function UserPoolView({ instance, pool }: { instance: string; pool: string }) {
  const details = useUserPool(instance, pool)

  if (details.isPending) {
    return <Skeleton className="h-32" />
  }
  if (details.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't open user pool {pool}</AlertTitle>
        <AlertDescription>{errorMessage(details.error)}</AlertDescription>
      </Alert>
    )
  }
  return (
    <div className="flex flex-col gap-4">
      <h1 id="user-pool-title" className="font-heading text-lg font-medium break-all">
        {details.data.name}
      </h1>
      <Details pool={details.data} />
      <Tabs defaultValue="users">
        <TabsList aria-label="User pool views">
          <TabsTrigger value="users">Users</TabsTrigger>
          <TabsTrigger value="groups">Groups</TabsTrigger>
          <TabsTrigger value="clients">App clients</TabsTrigger>
          <TabsTrigger value="sign-in">Sign in</TabsTrigger>
        </TabsList>
        <TabsContent value="users" className="pt-3">
          <UsersTab instance={instance} pool={details.data} />
        </TabsContent>
        <TabsContent value="groups" className="pt-3">
          <GroupsTab instance={instance} pool={pool} />
        </TabsContent>
        <TabsContent value="clients" className="pt-3">
          <AppClientsTab instance={instance} pool={pool} />
        </TabsContent>
        <TabsContent value="sign-in" className="pt-3">
          <SignInTab instance={instance} pool={details.data} />
        </TabsContent>
      </Tabs>
    </div>
  )
}

/** A password policy in a few words, e.g. "8+ characters; uppercase, numbers". */
function describePolicy(policy: PasswordPolicy | undefined): string {
  if (!policy) return "—"
  const required = [
    policy.requireUppercase && "uppercase",
    policy.requireLowercase && "lowercase",
    policy.requireNumbers && "numbers",
    policy.requireSymbols && "symbols",
  ].filter(Boolean)
  const length = `${policy.minimumLength}+ characters`
  return required.length > 0 ? `${length}; ${required.join(", ")}` : length
}

function Details({ pool }: { pool: UserPoolDetails }) {
  const rows = [
    { label: "ID", value: pool.id },
    { label: "ARN", value: pool.arn ?? "—" },
    { label: "Sign in with", value: pool.signInWith === "email" ? "Email address" : "Username" },
    { label: "Passwords", value: describePolicy(pool.passwordPolicy) },
    { label: "Created", value: pool.created ? formatDate(pool.created) : "—" },
  ]
  return (
    <dl className="grid grid-cols-[auto_1fr] items-center gap-x-4 gap-y-1 text-sm">
      {rows.map((row) => (
        <div key={row.label} className="contents">
          <dt className="text-muted-foreground">{row.label}</dt>
          <dd className="font-mono text-xs leading-5 break-all">{row.value}</dd>
        </div>
      ))}
    </dl>
  )
}
