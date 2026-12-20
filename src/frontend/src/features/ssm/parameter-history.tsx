import { EyeIcon, EyeOffIcon, HistoryIcon, TagIcon, XIcon } from "lucide-react"
import { useState } from "react"

import type { ParameterVersion } from "@/api/ssm/client"
import {
  useDecryptedValue,
  useLabelVersion,
  useParameterHistory,
  useRestoreVersion,
  useUnlabelVersion,
} from "@/api/ssm/queries"
import { ConfirmButton } from "@/components/confirm-button"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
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
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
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
import { toast } from "@/components/ui/toast"
import { errorMessage, formatDate } from "@/lib/format"

/**
 * Every version, newest first: its value (a SecureString's hidden until
 * Reveal), labels, description and who wrote it. Restore writes an older
 * version's value as a new version; labels are added and removed here.
 */
export function ParameterHistory({ instance, name }: { instance: string; name: string }) {
  const history = useParameterHistory(instance, name)

  if (history.isPending) return <Skeleton className="h-24" />
  if (history.isError) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Couldn't read the history</AlertTitle>
        <AlertDescription>{errorMessage(history.error)}</AlertDescription>
      </Alert>
    )
  }
  const latest = history.data[0]?.version
  return (
    <Table aria-label="History">
      <TableHeader>
        <TableRow>
          <TableHead className="text-right">Version</TableHead>
          <TableHead>Value</TableHead>
          <TableHead>Labels</TableHead>
          <TableHead>Modified</TableHead>
          <TableHead>
            <span className="sr-only">Actions</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {history.data.map((v) => (
          <TableRow key={v.version}>
            <TableCell className="text-right align-top tabular-nums">{v.version}</TableCell>
            <TableCell className="max-w-48 align-top">
              <VersionValue instance={instance} name={name} version={v} />
              {v.description && (
                <p className="truncate text-xs text-muted-foreground" title={v.description}>
                  {v.description}
                </p>
              )}
            </TableCell>
            <TableCell className="align-top">
              <div className="flex flex-wrap items-center gap-1">
                {v.labels.map((label) => (
                  <LabelBadge
                    key={label}
                    instance={instance}
                    name={name}
                    version={v.version}
                    label={label}
                  />
                ))}
                <AddLabelDialog instance={instance} name={name} version={v.version} />
              </div>
            </TableCell>
            <TableCell className="align-top text-muted-foreground">
              <div>{formatDate(v.modified)}</div>
              {v.modifiedBy && (
                <div className="max-w-40 truncate text-xs" title={v.modifiedBy}>
                  {v.modifiedBy}
                </div>
              )}
            </TableCell>
            <TableCell className="align-top">
              {v.version !== latest && (
                <RestoreButton instance={instance} name={name} version={v} />
              )}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

/** A version's value; a SecureString's decrypts only on Reveal (GetParameter with name:version). */
function VersionValue({
  instance,
  name,
  version,
}: {
  instance: string
  name: string
  version: ParameterVersion
}) {
  const secure = version.type === "SecureString"
  const [revealed, setRevealed] = useState(false)
  const decrypted = useDecryptedValue(instance, `${name}:${version.version}`, secure && revealed)

  if (!secure) {
    return (
      <div className="truncate font-mono text-xs" title={version.value}>
        {version.value}
      </div>
    )
  }
  let shown: React.ReactNode = <span className="text-muted-foreground">Hidden</span>
  if (revealed && decrypted.isPending) shown = <Skeleton className="h-4 w-20" />
  if (revealed && decrypted.isError) {
    shown = <span className="text-destructive">{errorMessage(decrypted.error)}</span>
  }
  if (revealed && decrypted.data !== undefined) {
    shown = <span className="font-mono">{decrypted.data}</span>
  }
  return (
    <div className="flex items-center gap-1 text-xs">
      <span className="min-w-0 truncate">{shown}</span>
      <Button
        variant="ghost"
        size="icon-xs"
        aria-label={`${revealed ? "Hide" : "Reveal"} version ${version.version}`}
        onClick={() => setRevealed(!revealed)}
      >
        {revealed ? <EyeOffIcon /> : <EyeIcon />}
      </Button>
    </div>
  )
}

/**
 * Writes an older version's value, type, description and key as a new version. A
 * SecureString's is decrypted for the write and kept nowhere.
 */
function RestoreButton({
  instance,
  name,
  version,
}: {
  instance: string
  name: string
  version: ParameterVersion
}) {
  const restore = useRestoreVersion(instance, name)
  return (
    <Button
      variant="ghost"
      size="xs"
      disabled={restore.isPending}
      aria-label={`Restore version ${version.version}`}
      onClick={() =>
        restore.mutate(version, {
          onSuccess: (written) =>
            toast.success(`Restored version ${version.version} of ${name} as version ${written}`),
          onError: (err) =>
            toast.error(`Couldn't restore version ${version.version}`, {
              description: errorMessage(err),
            }),
        })
      }
    >
      <HistoryIcon data-icon="inline-start" />
      {restore.isPending ? "Restoring…" : "Restore"}
    </Button>
  )
}

/** A label on a version; removing it confirms first, since code reading by it then fails. */
function LabelBadge(props: { instance: string; name: string; version: number; label: string }) {
  const unlabel = useUnlabelVersion(props.instance, props.name)
  return (
    <Badge variant="secondary" className="gap-0.5 pr-0.5">
      {props.label}
      <ConfirmButton
        trigger={
          <Button
            variant="ghost"
            size="icon-xs"
            className="size-4"
            aria-label={`Remove label ${props.label}`}
          />
        }
        title={`Remove label ${props.label}?`}
        description={`Code reading ${props.name}:${props.label} fails until a version has it.`}
        confirmLabel="Remove"
        agentConfirm={`Removes label ${props.label} from version ${props.version} of ${props.name}`}
        done={`Removed label ${props.label}`}
        failed={`Couldn't remove label ${props.label}`}
        onConfirm={() => unlabel.mutateAsync({ version: props.version, label: props.label })}
      >
        <XIcon />
      </ConfirmButton>
    </Badge>
  )
}

/** Puts a label on a version, moving it from any other version that had it. */
function AddLabelDialog(props: { instance: string; name: string; version: number }) {
  const [open, setOpen] = useState(false)
  const [label, setLabel] = useState("")
  const [refused, setRefused] = useState<string[]>([])
  const add = useLabelVersion(props.instance, props.name)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (!next) {
      setLabel("")
      setRefused([])
      add.reset()
    }
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const trimmed = label.trim()
    let invalid: string[]
    try {
      invalid = await add.mutateAsync({ version: props.version, labels: [trimmed] })
    } catch {
      return // shown under the field
    }
    if (invalid.length > 0) {
      setRefused(invalid)
      return
    }
    toast.success(`Labelled version ${props.version} ${trimmed}`)
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger
        render={
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={`Add a label to version ${props.version}`}
          />
        }
      >
        <TagIcon />
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Label version {props.version}</DialogTitle>
            <DialogDescription>
              Code can then read {props.name}:label. A label is on one version at a time: one
              another version has moves here.
            </DialogDescription>
          </DialogHeader>
          <Field data-invalid={add.isError || refused.length > 0 || undefined}>
            <FieldLabel htmlFor="parameter-label">Label</FieldLabel>
            <Input
              id="parameter-label"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              placeholder="stable"
              value={label}
              onValueChange={(next) => setLabel(next)}
            />
            <FieldDescription>
              Letters, digits, ., - and _; not starting with a digit, aws or ssm.
            </FieldDescription>
            {refused.length > 0 && (
              <FieldError>SSM refused the label {refused.join(", ")}.</FieldError>
            )}
            {add.isError && <FieldError>{errorMessage(add.error)}</FieldError>}
          </Field>
          <DialogFooter>
            <Button type="submit" disabled={!label.trim() || add.isPending}>
              {add.isPending ? "Labelling…" : "Label"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
