import { useNavigate, useParams } from "@tanstack/react-router"
import { useState } from "react"

import type { PasswordPolicy, UserPoolDetails } from "@/api/cognito/client"
import { useUserPool } from "@/api/cognito/queries"
import { CopyButton } from "@/components/copy-button"
import { useHealthyInstance, useInstanceChoice } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Skeleton } from "@/components/ui/skeleton"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { errorMessage, formatDate } from "@/lib/format"
import { AppClientsTab } from "./app-clients-tab"
import { issuerUrls } from "./cognito-data"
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
  const [tab, setTab] = useState("users")
  const [signInAs, setSignInAs] = useState<string>()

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
      <Tabs value={tab} onValueChange={(next) => setTab(String(next))}>
        <TabsList aria-label="User pool views">
          <TabsTrigger value="users">Users</TabsTrigger>
          <TabsTrigger value="groups">Groups</TabsTrigger>
          <TabsTrigger value="clients">App clients</TabsTrigger>
          <TabsTrigger value="sign-in">Sign in</TabsTrigger>
        </TabsList>
        <TabsContent value="users" className="pt-3">
          <UsersTab
            instance={instance}
            pool={details.data}
            onSignInAs={(username) => {
              setSignInAs(username)
              setTab("sign-in")
            }}
          />
        </TabsContent>
        <TabsContent value="groups" className="pt-3">
          <GroupsTab instance={instance} pool={pool} />
        </TabsContent>
        <TabsContent value="clients" className="pt-3">
          <AppClientsTab instance={instance} pool={pool} />
        </TabsContent>
        <TabsContent value="sign-in" className="pt-3">
          {/* Keyed by the user chosen, so the form starts from them. */}
          <SignInTab
            key={signInAs ?? ""}
            instance={instance}
            pool={details.data}
            initialUsername={signInAs}
          />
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
  const { current } = useInstanceChoice()
  const urls = current?.endpoint ? issuerUrls(current.endpoint, pool.id) : undefined
  const copyable = (text: string, what: string) => (
    <span className="inline-flex items-center gap-1">
      {text}
      <CopyButton text={text} what={what} />
    </span>
  )
  const rows: { label: string; value: React.ReactNode }[] = [
    { label: "ID", value: copyable(pool.id, "pool's ID") },
    { label: "ARN", value: pool.arn ? copyable(pool.arn, "pool's ARN") : "—" },
    ...(urls
      ? [
          { label: "Issuer", value: copyable(urls.issuer, "issuer URL") },
          { label: "JWKS", value: copyable(urls.jwks, "JWKS URL") },
        ]
      : []),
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
