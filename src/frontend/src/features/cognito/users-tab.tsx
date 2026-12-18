import { ChevronDownIcon, ChevronRightIcon, UserIcon } from "lucide-react"
import { Fragment, useState } from "react"

import type { PoolUser, UserPoolDetails } from "@/api/cognito/client"
import { useDeletePoolUser, usePoolUsers, useSetUserEnabled } from "@/api/cognito/queries"
import { ConfirmDelete } from "@/components/confirm-delete"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"
import { CreateUserDialog } from "./create-user-dialog"
import { SetPasswordDialog } from "./set-password-dialog"
import { userLabel } from "./user-label"

/** The number of columns in the users table, for the row that shows a user's attributes. */
const userColumns = 6

/** A pool's users: creating them, setting passwords, enabling, disabling and deleting. */
export function UsersTab({ instance, pool }: { instance: string; pool: UserPoolDetails }) {
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-4">
        <p className="text-sm text-muted-foreground">
          Users created here get no email: Cognito's invitation is suppressed.
        </p>
        <CreateUserDialog instance={instance} pool={pool} />
      </div>
      <UserTable instance={instance} pool={pool.id} />
    </div>
  )
}

function UserTable({ instance, pool }: { instance: string; pool: string }) {
  const users = usePoolUsers(instance, pool)
  const deleteUser = useDeletePoolUser(instance, pool)
  // The user whose attributes are shown.
  const [opened, setOpened] = useState<string | undefined>(undefined)

  if (users.isPending) {
    return (
      <div className="flex flex-col gap-2">
        <Skeleton className="h-8" />
        <Skeleton className="h-8" />
      </div>
    )
  }
  if (users.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't list users</AlertTitle>
        <AlertDescription>{errorMessage(users.error)}</AlertDescription>
      </Alert>
    )
  }
  if (users.data.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <UserIcon />
          </EmptyMedia>
          <EmptyTitle>No users yet</EmptyTitle>
          <EmptyDescription>Create one, then set a password to sign in with.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead className="w-10">
            <span className="sr-only">Attributes</span>
          </TableHead>
          <TableHead>Username</TableHead>
          <TableHead>Email</TableHead>
          <TableHead>Status</TableHead>
          <TableHead>Enabled</TableHead>
          <TableHead>
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {users.data.map((user) => {
          const isOpen = opened === user.username
          const label = userLabel(user)
          return (
            <Fragment key={user.username}>
              <TableRow>
                <TableCell>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-expanded={isOpen}
                    aria-label={`${isOpen ? "Hide" : "Show"} the attributes of ${label}`}
                    onClick={() => setOpened(isOpen ? undefined : user.username)}
                  >
                    {isOpen ? <ChevronDownIcon /> : <ChevronRightIcon />}
                  </Button>
                </TableCell>
                <TableCell className="font-mono text-xs break-all">{user.username}</TableCell>
                <TableCell>{user.email ?? "—"}</TableCell>
                <TableCell>
                  <Badge variant={user.status === "CONFIRMED" ? "secondary" : "outline"}>
                    {user.status || "UNKNOWN"}
                  </Badge>
                </TableCell>
                <TableCell>
                  {user.enabled ? (
                    <Badge variant="secondary">Enabled</Badge>
                  ) : (
                    <Badge variant="outline">Disabled</Badge>
                  )}
                </TableCell>
                <TableCell>
                  <div className="flex items-center justify-end gap-1">
                    <SetPasswordDialog instance={instance} pool={pool} user={user} />
                    <EnableButton instance={instance} pool={pool} user={user} />
                    <ConfirmDelete
                      what={`user "${label}"`}
                      description="They can no longer sign in, and their tokens stop working."
                      onConfirm={() => deleteUser.mutateAsync(user.username)}
                    />
                  </div>
                </TableCell>
              </TableRow>
              {isOpen && (
                <TableRow>
                  <TableCell colSpan={userColumns} className="bg-muted/30">
                    <Attributes user={user} />
                  </TableCell>
                </TableRow>
              )}
            </Fragment>
          )
        })}
      </TableBody>
    </Table>
  )
}

/** Enables a disabled user, or disables an enabled one, so they can't sign in. */
function EnableButton({
  instance,
  pool,
  user,
}: {
  instance: string
  pool: string
  user: PoolUser
}) {
  const setEnabled = useSetUserEnabled(instance, pool)
  const action = user.enabled ? "Disable" : "Enable"
  const label = userLabel(user)

  async function toggle() {
    try {
      await setEnabled.mutateAsync({ username: user.username, enabled: !user.enabled })
    } catch (err) {
      toast.error(`Couldn't ${action.toLowerCase()} ${label}`, { description: errorMessage(err) })
    }
  }

  return (
    <Button
      variant="outline"
      size="sm"
      aria-label={`${action} ${label}`}
      disabled={setEnabled.isPending}
      onClick={toggle}
    >
      {action}
    </Button>
  )
}

/** A user's attributes, by name. */
function Attributes({ user }: { user: PoolUser }) {
  if (user.attributes.length === 0) {
    return <p className="text-sm text-muted-foreground">No attributes.</p>
  }
  const sorted = [...user.attributes].sort((a, b) => a.name.localeCompare(b.name))
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
      {sorted.map((attribute) => (
        <div key={attribute.name} className="contents">
          <dt className="text-muted-foreground">{attribute.name}</dt>
          <dd className="font-mono text-xs leading-5 break-all">{attribute.value}</dd>
        </div>
      ))}
    </dl>
  )
}
