import { ChevronDownIcon, ChevronRightIcon, UsersIcon } from "lucide-react"
import { Fragment, useState } from "react"

import type { PoolGroup } from "@/api/cognito/client"
import {
  useAddUserToGroup,
  useDeletePoolGroup,
  useGroupMembers,
  usePoolGroups,
  usePoolUsers,
  useRemoveUserFromGroup,
} from "@/api/cognito/queries"
import { ConfirmButton } from "@/components/confirm-button"
import { ConfirmDelete } from "@/components/confirm-delete"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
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
import { errorMessage, formatDate } from "@/lib/format"
import { CreateGroupDialog } from "./create-group-dialog"
import { userLabel } from "./user-label"

/** The number of columns in the groups table, for the row that shows a group's members. */
const groupColumns = 5

/** A pool's groups: creating and deleting them, and adding and removing their members. */
export function GroupsTab({ instance, pool }: { instance: string; pool: string }) {
  const groups = usePoolGroups(instance, pool)
  const deleteGroup = useDeletePoolGroup(instance, pool)
  // The group whose members are shown.
  const [opened, setOpened] = useState<string | undefined>(undefined)

  let body: React.ReactNode
  if (groups.isPending) {
    body = (
      <div className="flex flex-col gap-2">
        <Skeleton className="h-8" />
        <Skeleton className="h-8" />
      </div>
    )
  } else if (groups.isError) {
    body = (
      <Alert variant="destructive">
        <AlertTitle>Couldn't list groups</AlertTitle>
        <AlertDescription>{errorMessage(groups.error)}</AlertDescription>
      </Alert>
    )
  } else if (groups.data.length === 0) {
    body = (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <UsersIcon />
          </EmptyMedia>
          <EmptyTitle>No groups yet</EmptyTitle>
          <EmptyDescription>
            A group's name appears in its members' tokens, as cognito:groups.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  } else {
    body = (
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="w-10">
              <span className="sr-only">Members</span>
            </TableHead>
            <TableHead>Name</TableHead>
            <TableHead>Description</TableHead>
            <TableHead>Created</TableHead>
            <TableHead className="w-12">
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {groups.data.map((group) => {
            const isOpen = opened === group.name
            return (
              <Fragment key={group.name}>
                <TableRow>
                  <TableCell>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-expanded={isOpen}
                      aria-label={`${isOpen ? "Hide" : "Show"} the members of group ${group.name}`}
                      onClick={() => setOpened(isOpen ? undefined : group.name)}
                    >
                      {isOpen ? <ChevronDownIcon /> : <ChevronRightIcon />}
                    </Button>
                  </TableCell>
                  <TableCell className="font-medium">{group.name}</TableCell>
                  <TableCell className="text-muted-foreground">
                    {group.description ?? "—"}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {group.created ? formatDate(group.created) : "—"}
                  </TableCell>
                  <TableCell>
                    <ConfirmDelete
                      what={`group "${group.name}"`}
                      description="Its members stay in the pool; only the group goes."
                      onConfirm={() => deleteGroup.mutateAsync(group.name)}
                    />
                  </TableCell>
                </TableRow>
                {isOpen && (
                  <TableRow>
                    <TableCell colSpan={groupColumns} className="bg-muted/30">
                      <Members instance={instance} pool={pool} group={group} />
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

  return (
    <div className="flex flex-col gap-3">
      <div className="flex justify-end">
        <CreateGroupDialog instance={instance} pool={pool} />
      </div>
      {body}
    </div>
  )
}

/** A group's members, with removing them and adding a user who isn't one yet. */
function Members({ instance, pool, group }: { instance: string; pool: string; group: PoolGroup }) {
  const members = useGroupMembers(instance, pool, group.name)
  const remove = useRemoveUserFromGroup(instance, pool, group.name)

  if (members.isPending) {
    return <Skeleton className="h-8" />
  }
  if (members.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't list the members of {group.name}</AlertTitle>
        <AlertDescription>{errorMessage(members.error)}</AlertDescription>
      </Alert>
    )
  }
  const memberNames = new Set(members.data.map((member) => member.username))
  return (
    <div className="flex flex-col gap-3">
      {members.data.length === 0 ? (
        <p className="text-sm text-muted-foreground">No members yet.</p>
      ) : (
        <ul className="flex flex-col gap-1">
          {members.data.map((member) => {
            const label = userLabel(member)
            return (
              <li key={member.username} className="flex items-center gap-2 text-sm">
                <span className="break-all">{label}</span>
                <ConfirmButton
                  trigger={
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Remove ${label} from group ${group.name}`}
                    />
                  }
                  title={`Remove ${label} from ${group.name}?`}
                  description="The user stays in the pool. Tokens issued before still list the group."
                  confirmLabel="Remove"
                  agentConfirm={`Removes ${label} from group ${group.name}`}
                  done={`Removed ${label} from ${group.name}`}
                  failed={`Couldn't remove ${label} from ${group.name}`}
                  onConfirm={() => remove.mutateAsync(member.username)}
                >
                  Remove
                </ConfirmButton>
              </li>
            )
          })}
        </ul>
      )}
      <AddMember instance={instance} pool={pool} group={group.name} members={memberNames} />
    </div>
  )
}

/** Picks a user of the pool who isn't in the group yet, and adds them. */
function AddMember({
  instance,
  pool,
  group,
  members,
}: {
  instance: string
  pool: string
  group: string
  /** The usernames already in the group. */
  members: Set<string>
}) {
  const users = usePoolUsers(instance, pool)
  const add = useAddUserToGroup(instance, pool, group)
  const [username, setUsername] = useState("")

  const candidates = (users.data ?? []).filter((user) => !members.has(user.username))
  if (users.isPending) return null
  if (candidates.length === 0) {
    return <p className="text-xs text-muted-foreground">Every user of the pool is a member.</p>
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    try {
      await add.mutateAsync(username)
    } catch (err) {
      toast.error(`Couldn't add the user to ${group}`, { description: errorMessage(err) })
      return
    }
    setUsername("")
  }

  return (
    <form onSubmit={submit} className="flex items-center gap-2">
      <Select value={username} onValueChange={(next) => setUsername((next as string | null) ?? "")}>
        <SelectTrigger aria-label={`User to add to ${group}`} className="w-72">
          <SelectValue placeholder="Choose a user" />
        </SelectTrigger>
        <SelectContent>
          {candidates.map((user) => (
            <SelectItem key={user.username} value={user.username} label={userLabel(user)}>
              {userLabel(user)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      <Button type="submit" variant="outline" size="sm" disabled={!username || add.isPending}>
        {add.isPending ? "Adding…" : "Add to group"}
      </Button>
    </form>
  )
}
