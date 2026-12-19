import { FileTextIcon, PencilIcon, PlusIcon } from "lucide-react"
import { useState } from "react"

import type { SesTemplate } from "@/api/ses/client"
import {
  useDeleteSesTemplate,
  useRenderSesTemplate,
  useSaveSesTemplate,
  useSesTemplate,
  useSesTemplates,
} from "@/api/ses/queries"
import { ConfirmDelete } from "@/components/confirm-delete"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"
import {
  renderedParts,
  sampleTemplateData,
  templateDataProblem,
  templateVariables,
} from "./ses-data"

/** A template name SES accepts: letters, digits, _ and -, up to 64. */
const templateNamePattern = /^[\w-]{1,64}$/

/** SES's email templates: list, create, edit, render with data, delete. */
export function TemplatesPage() {
  const instance = useHealthyInstance()
  return (
    <section className="flex flex-col gap-4" aria-labelledby="ses-templates-title">
      <PageBreadcrumb crumbs={[{ label: "SES" }, { label: "Templates" }]} />
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 id="ses-templates-title" className="font-heading text-lg font-medium">
          Email templates
        </h1>
        {instance && <TemplateDialog instance={instance} />}
      </div>
      <p className="text-sm text-muted-foreground">
        Subject, text and HTML with {"{{variables}}"}, which SendEmail and SendBulkEmail fill from
        template data.
      </p>
      {instance && <TemplateList instance={instance} />}
    </section>
  )
}

function TemplateList({ instance }: { instance: string }) {
  const templates = useSesTemplates(instance)
  const remove = useDeleteSesTemplate(instance)
  const [opened, setOpened] = useState<string>()

  if (templates.isPending) return <Skeleton className="h-16" />
  if (templates.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn&apos;t list templates</AlertTitle>
        <AlertDescription>{errorMessage(templates.error)}</AlertDescription>
      </Alert>
    )
  }
  if (templates.data.length === 0) {
    return (
      <Empty className="border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <FileTextIcon />
          </EmptyMedia>
          <EmptyTitle>No templates yet</EmptyTitle>
          <EmptyDescription>
            Create one, then render it with sample data or send with it.
          </EmptyDescription>
        </EmptyHeader>
      </Empty>
    )
  }
  return (
    <div className="grid gap-4 md:grid-cols-[minmax(12rem,1fr)_3fr]">
      <ul aria-label="Templates" className="flex flex-col gap-1">
        {templates.data.map((name) => (
          <li key={name} className="flex items-center justify-between gap-2">
            <Button
              variant={opened === name ? "secondary" : "ghost"}
              className="justify-start"
              onClick={() => setOpened(name)}
            >
              {name}
            </Button>
            <ConfirmDelete what={`template ${name}`} onConfirm={() => remove.mutateAsync(name)} />
          </li>
        ))}
      </ul>
      {opened ? (
        <TemplateView key={opened} instance={instance} name={opened} />
      ) : (
        <p className="text-sm text-muted-foreground">Pick a template to see and render it.</p>
      )}
    </div>
  )
}

/** One template's parts, and a render with sample data (TestRenderEmailTemplate). */
function TemplateView({ instance, name }: { instance: string; name: string }) {
  const template = useSesTemplate(instance, name)
  const render = useRenderSesTemplate(instance)
  const [data, setData] = useState<string>()

  if (template.isPending) return <Skeleton className="h-32" />
  if (template.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn&apos;t read template {name}</AlertTitle>
        <AlertDescription>{errorMessage(template.error)}</AlertDescription>
      </Alert>
    )
  }
  const t = template.data
  const variables = templateVariables(t.subject, t.text, t.html)
  const shownData = data ?? sampleTemplateData(variables)
  const problem = templateDataProblem(shownData)
  const rendered = render.data ? renderedParts(render.data) : undefined

  return (
    <section aria-label={`Template ${name}`} className="flex flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-heading font-medium">{name}</h2>
        <TemplateDialog instance={instance} existing={t} />
      </div>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-muted-foreground">Subject</dt>
        <dd>{t.subject}</dd>
        <dt className="text-muted-foreground">Variables</dt>
        <dd className="font-mono text-xs">{variables.join(", ") || "none"}</dd>
      </dl>
      <Field data-invalid={problem ? true : undefined}>
        <FieldLabel htmlFor="ses-template-data">Template data</FieldLabel>
        <Textarea
          id="ses-template-data"
          spellCheck={false}
          className="min-h-20 font-mono text-xs"
          value={shownData}
          onChange={(e) => {
            setData(e.target.value)
            render.reset()
          }}
          aria-invalid={problem ? true : undefined}
        />
        {problem && <FieldError>{problem}</FieldError>}
      </Field>
      <div>
        <Button
          variant="outline"
          disabled={problem !== undefined || render.isPending}
          onClick={() => render.mutate({ name, data: shownData })}
        >
          Render
        </Button>
      </div>
      {render.isError && (
        <Alert variant="destructive">
          <AlertTitle>Couldn&apos;t render</AlertTitle>
          <AlertDescription>{errorMessage(render.error)}</AlertDescription>
        </Alert>
      )}
      {rendered && (
        <section aria-label="Rendered message" className="flex flex-col gap-2">
          <h3 className="text-sm font-medium">Rendered message</h3>
          <pre className="max-h-32 overflow-auto rounded-md bg-muted/40 p-2 font-mono text-xs">
            {rendered.headers}
          </pre>
          <pre className="max-h-64 overflow-auto rounded-md bg-muted/40 p-2 font-mono text-xs whitespace-pre-wrap">
            {rendered.body}
          </pre>
          <p className="text-xs text-muted-foreground">
            Shown as source: the app doesn&apos;t run a template&apos;s HTML.
          </p>
        </section>
      )}
    </section>
  )
}

/** Creates a template, or (given one) edits its parts. */
function TemplateDialog({ instance, existing }: { instance: string; existing?: SesTemplate }) {
  const [open, setOpen] = useState(false)
  const [name, setName] = useState("")
  const [subject, setSubject] = useState("")
  const [text, setText] = useState("")
  const [html, setHtml] = useState("")
  const save = useSaveSesTemplate(instance)
  const nameValid = templateNamePattern.test(name)

  function onOpenChange(next: boolean) {
    if (!next && save.isPending) return
    setOpen(next)
    if (next) {
      setName(existing?.name ?? "")
      setSubject(existing?.subject ?? "")
      setText(existing?.text ?? "")
      setHtml(existing?.html ?? "")
    } else {
      save.reset()
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    try {
      await save.mutateAsync({
        template: { name, subject, text, html },
        exists: existing !== undefined,
      })
    } catch {
      return // shown under the form
    }
    toast.success(existing ? `Saved template ${name}` : `Created template ${name}`)
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button variant={existing ? "outline" : "default"} />}>
        {existing ? <PencilIcon data-icon="inline-start" /> : <PlusIcon data-icon="inline-start" />}
        {existing ? "Edit" : "Create template"}
      </DialogTrigger>
      <DialogContent className="sm:max-w-2xl">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>
              {existing ? `Edit template ${existing.name}` : "Create template"}
            </DialogTitle>
            <DialogDescription>
              Parts may use {"{{variables}}"}, filled from template data.
            </DialogDescription>
          </DialogHeader>
          <Field data-invalid={name !== "" && !nameValid ? true : undefined}>
            <FieldLabel htmlFor="ses-template-name">Name</FieldLabel>
            <Input
              id="ses-template-name"
              autoFocus={!existing}
              autoComplete="off"
              spellCheck={false}
              readOnly={existing !== undefined}
              value={name}
              onValueChange={(next) => setName(next)}
            />
            <FieldDescription>Up to 64 letters, digits, _ and -.</FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor="ses-template-subject">Subject</FieldLabel>
            <Input
              id="ses-template-subject"
              autoComplete="off"
              value={subject}
              onValueChange={(next) => setSubject(next)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="ses-template-text">Text</FieldLabel>
            <Textarea
              id="ses-template-text"
              className="min-h-20"
              value={text}
              onChange={(e) => setText(e.target.value)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor="ses-template-html">HTML (optional)</FieldLabel>
            <Textarea
              id="ses-template-html"
              spellCheck={false}
              className="min-h-20 font-mono text-xs"
              value={html}
              onChange={(e) => setHtml(e.target.value)}
            />
          </Field>
          {save.isError && <FieldError>{errorMessage(save.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={!nameValid || subject === "" || save.isPending}>
              {save.isPending ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
