import { PlusIcon } from "lucide-react"
import { useState } from "react"

import { useCreateGroup, useDeleteGroup, useGroups, useSchedules } from "@/api/scheduler/queries"
import { ConfirmDelete } from "@/components/confirm-delete"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { FieldError } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { errorMessage } from "@/lib/format"

/** Schedule groups with how many schedules each holds; deleting one deletes its schedules. */
export function GroupsPage() {
  const instance = useHealthyInstance()
  return (
    <section className="flex flex-col gap-4" aria-labelledby="groups-title">
      <PageBreadcrumb crumbs={[{ label: "Scheduler" }, { label: "Schedule groups" }]} />
      <h1 id="groups-title" className="font-heading text-lg font-medium">
        Schedule groups
      </h1>
      {instance && <GroupList instance={instance} />}
    </section>
  )
}

function GroupList({ instance }: { instance: string }) {
  const groups = useGroups(instance)
  const schedules = useSchedules(instance)
  const create = useCreateGroup(instance)
  const remove = useDeleteGroup(instance)
  const [name, setName] = useState("")
  if (groups.isPending) return <Skeleton className="h-16" />
  if (groups.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn&apos;t list groups</AlertTitle>
        <AlertDescription>{errorMessage(groups.error)}</AlertDescription>
      </Alert>
    )
  }
  const count = (group: string) => schedules.data?.filter((s) => s.group === group).length
  return (
    <div className="flex flex-col gap-3">
      <form
        className="flex flex-wrap items-center gap-2"
        onSubmit={(e) => {
          e.preventDefault()
          create.mutate(name.trim(), { onSuccess: () => setName("") })
        }}
      >
        <Input
          aria-label="New group's name"
          className="w-64"
          autoComplete="off"
          spellCheck={false}
          placeholder="A new group's name"
          value={name}
          onValueChange={(v) => setName(v)}
        />
        <Button type="submit" variant="outline" disabled={name.trim() === "" || create.isPending}>
          <PlusIcon data-icon="inline-start" />
          Create group
        </Button>
        {create.isError && <FieldError>{errorMessage(create.error)}</FieldError>}
      </form>
      <Table aria-label="Schedule groups">
        <TableHeader>
          <TableRow>
            <TableHead>Name</TableHead>
            <TableHead>State</TableHead>
            <TableHead className="text-right">Schedules</TableHead>
            <TableHead className="w-12">
              <span className="sr-only">Actions</span>
            </TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {groups.data.map((g) => (
            <TableRow key={g.arn || g.name}>
              <TableCell className="font-medium">{g.name}</TableCell>
              <TableCell className="text-sm">{g.state}</TableCell>
              <TableCell className="text-right tabular-nums">{count(g.name) ?? "…"}</TableCell>
              <TableCell>
                {g.name !== "default" && (
                  <ConfirmDelete
                    what={`group "${g.name}"`}
                    description={`Its ${count(g.name) ?? ""} schedules are deleted with it.`}
                    onConfirm={() => remove.mutateAsync(g.name)}
                  />
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}
