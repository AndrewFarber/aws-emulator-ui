import { ChevronDownIcon, ChevronRightIcon, LogOutIcon, UserIcon } from "lucide-react"
import { Fragment, useState } from "react"

import type { PoolUser, UserPoolDetails } from "@/api/cognito/client"
import {
  useConfirmPoolUser,
  useDeletePoolUser,
  usePoolUsers,
  useSetUserEnabled,
  useSignOutPoolUser,
} from "@/api/cognito/queries"
import { ConfirmDelete } from "@/components/confirm-delete"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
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
import { type UserSearchAttribute, userFilter, userSearchAttributes } from "./cognito-data"
import { CreateUserDialog } from "./create-user-dialog"
import { SetPasswordDialog } from "./set-password-dialog"
import { userLabel } from "./user-label"

/** The number of columns in the users table, for the row that shows a user's attributes. */
const userColumns = 6

/** A pool's users: creating them, setting passwords, enabling, disabling and deleting. */
export function UsersTab({
  instance,
  pool,
  onSignInAs,
}: {
  instance: string
  pool: UserPoolDetails
  /** Opens Sign in with this username filled in. */
  onSignInAs: (username: string) => void
}) {
  const [attribute, setAttribute] = useState<UserSearchAttribute>("email")
  const [text, setText] = useState("")
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <p className="text-sm text-muted-foreground">
          Users created here get no email: Cognito&apos;s invitation is suppressed.
        </p>
        <CreateUserDialog instance={instance} pool={pool} />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Select
          value={attribute}
          onValueChange={(next) => setAttribute((next as UserSearchAttribute | null) ?? "email")}
        >
          <SelectTrigger aria-label="Search by" className="w-32">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {userSearchAttributes.map((a) => (
              <SelectItem key={a.value} value={a.value} label={a.label}>
                {a.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Input
          aria-label="Search users"
          type="search"
          className="max-w-xs"
          placeholder={attribute === "cognito:user_status" ? "UNCONFIRMED" : "Starts with…"}
          value={text}
          onValueChange={(next) => setText(next)}
        />
      </div>
      <UserTable
        instance={instance}
        pool={pool.id}
        filter={userFilter(attribute, text)}
        onSignInAs={onSignInAs}
      />
    </div>
  )
}

function UserTable({
  instance,
  pool,
  filter,
  onSignInAs,
}: {
  instance: string
  pool: string
  filter: string | undefined
  onSignInAs: (username: string) => void
}) {
  const users = usePoolUsers(instance, pool, filter)
  const confirm = useConfirmPoolUser(instance, pool)
  const signOut = useSignOutPoolUser(instance, pool)

  async function run(action: () => Promise<unknown>, done: string, failed: string) {
    try {
      await action()
    } catch (err) {
      toast.error(failed, { description: errorMessage(err) })
      return
    }
    toast.success(done)
  }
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
  if (users.data.length === 0 && filter) {
    return <p className="text-sm text-muted-foreground">No user matches {filter}.</p>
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
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Sign in as ${label}`}
                      disabled={!user.enabled}
                      onClick={() => onSignInAs(user.email ?? user.username)}
                    >
                      Sign in as
                    </Button>
                    {user.status === "UNCONFIRMED" && (
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Confirm ${label}`}
                        onClick={() =>
                          void run(
                            () => confirm.mutateAsync(user.username),
                            `Confirmed ${label}`,
                            `Couldn't confirm ${label}`,
                          )
                        }
                      >
                        Confirm
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Sign ${label} out everywhere`}
                      title="Sign out everywhere: their refresh tokens stop working"
                      onClick={() =>
                        void run(
                          () => signOut.mutateAsync(user.username),
                          `Signed ${label} out everywhere`,
                          `Couldn't sign ${label} out`,
                        )
                      }
                    >
                      <LogOutIcon />
                    </Button>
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
