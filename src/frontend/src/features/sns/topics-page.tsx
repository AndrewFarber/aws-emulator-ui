import { useNavigate } from "@tanstack/react-router"
import { MegaphoneIcon } from "lucide-react"

import { useDeleteTopic, useTopics, useTopicsDetails } from "@/api/sns/queries"
import { ConfirmDelete } from "@/components/confirm-delete"
import { CopyButton } from "@/components/copy-button"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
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
import { errorMessage } from "@/lib/format"
import { CreateTopicDialog } from "./create-topic-dialog"

/** Every topic of the instance: open one, create one, delete one. */
export function TopicsPage() {
  const instance = useHealthyInstance()
  const navigate = useNavigate()
  const openTopic = (topic: string) => navigate({ to: "/sns/topics/$topic", params: { topic } })

  return (
    <section className="flex flex-col gap-4" aria-labelledby="topics-title">
      <PageBreadcrumb crumbs={[{ label: "SNS" }]} />
      <div className="flex items-center justify-between gap-4">
        <h1 id="topics-title" className="font-heading text-lg font-medium">
          SNS topics
        </h1>
        {instance && <CreateTopicDialog instance={instance} onCreated={openTopic} />}
      </div>
      {/* With no healthy instance, the alert above the page says why. */}
      {instance && <TopicTable instance={instance} onOpen={openTopic} />}
    </section>
  )
}

function TopicTable({ instance, onOpen }: { instance: string; onOpen: (topic: string) => void }) {
  const topics = useTopics(instance)
  const deleteTopic = useDeleteTopic(instance)
  const details = useTopicsDetails(instance, topics.data ?? [])

  if (topics.isPending) {
    return (
      <div className="flex flex-col gap-2">
        <Skeleton className="h-8" />
        <Skeleton className="h-8" />
      </div>
    )
  }
  if (topics.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't list topics</AlertTitle>
        <AlertDescription>{errorMessage(topics.error)}</AlertDescription>
      </Alert>
    )
  }
  if (topics.data.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <MegaphoneIcon />
          </EmptyMedia>
          <EmptyTitle>No topics yet</EmptyTitle>
          <EmptyDescription>Create one here, or deploy a stack that has one.</EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Name</TableHead>
          <TableHead>Type</TableHead>
          <TableHead>Display name</TableHead>
          <TableHead>Subscriptions</TableHead>
          <TableHead>ARN</TableHead>
          <TableHead className="w-12">
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {topics.data.map((t, index) => {
          const d = details[index]?.data
          return (
            <TableRow key={t.arn}>
              <TableCell>
                <Button variant="link" className="h-auto px-0" onClick={() => onOpen(t.name)}>
                  {t.name}
                </Button>
              </TableCell>
              <TableCell>{d ? (d.fifo ? "FIFO" : "Standard") : "—"}</TableCell>
              <TableCell>{d?.displayName || "—"}</TableCell>
              <TableCell className="tabular-nums">
                {d
                  ? `${d.confirmed} confirmed${d.pending > 0 ? `, ${d.pending} pending` : ""}`
                  : "—"}
              </TableCell>
              <TableCell className="max-w-64 font-mono text-xs text-muted-foreground">
                <span className="inline-flex max-w-full items-center gap-1">
                  <span className="truncate">{t.arn}</span>
                  <CopyButton text={t.arn} what={`ARN of ${t.name}`} />
                </span>
              </TableCell>
              <TableCell>
                <ConfirmDelete
                  what={`topic "${t.name}"`}
                  description="Its subscriptions are deleted with it."
                  onConfirm={() => deleteTopic.mutateAsync(t.arn)}
                />
              </TableCell>
            </TableRow>
          )
        })}
      </TableBody>
    </Table>
  )
}
