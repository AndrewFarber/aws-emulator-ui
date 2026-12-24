import { PencilIcon } from "lucide-react"
import { useState } from "react"
import { outline } from "@/api/stepfunctions/definition"
import { prettyJson } from "@/api/stepfunctions/history"
import type { StateMachine } from "@/api/stepfunctions/map"
import { useUpdateDefinition } from "@/api/stepfunctions/queries"
import type { RegionParams } from "@/api/types"
import { CopyButton } from "@/components/copy-button"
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
import { FieldError } from "@/components/ui/field"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"
import { DefinitionEditor } from "./definition-editor"

/** A state machine's states as an outline (where each goes next), and its JSON. */
export function DefinitionTab({ where, machine }: { where: RegionParams; machine: StateMachine }) {
  const states = outline(machine.definition)
  const json = prettyJson(machine.definition)
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap gap-2">
        <EditDefinitionDialog where={where} machine={machine} />
        <CopyButton text={json} what="the definition" />
      </div>
      {states && (
        <ol aria-label="States" className="flex flex-col gap-1 text-sm">
          {states.map((s) => (
            <li
              key={`${s.depth}-${s.name}`}
              className="flex flex-wrap items-center gap-2"
              style={{ paddingLeft: `${s.depth * 1.5}rem` }}
            >
              {s.start && <Badge variant="outline">Start</Badge>}
              <span className="font-medium">{s.name}</span>
              <span className="text-xs text-muted-foreground">{s.type}</span>
              {s.resource && (
                <span className="font-mono text-xs text-muted-foreground">{s.resource}</span>
              )}
              {s.next.length > 0 && (
                <span className="text-xs text-muted-foreground">→ {s.next.join(", ")}</span>
              )}
              {s.end && <span className="text-xs text-muted-foreground">(end)</span>}
            </li>
          ))}
        </ol>
      )}
      <pre className="max-h-[32rem] overflow-auto rounded-lg border p-3 font-mono text-xs">
        {json}
      </pre>
    </div>
  )
}

function EditDefinitionDialog({ where, machine }: { where: RegionParams; machine: StateMachine }) {
  const [open, setOpen] = useState(false)
  const [definition, setDefinition] = useState(() => prettyJson(machine.definition))
  const update = useUpdateDefinition(where, machine.arn)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (next) setDefinition(prettyJson(machine.definition))
    else update.reset()
  }

  async function save(e: React.FormEvent) {
    e.preventDefault()
    try {
      await update.mutateAsync(definition)
    } catch {
      return // shown under the form
    }
    toast.success(`Saved the definition of ${machine.name}`)
    setOpen(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button variant="outline" />}>
        <PencilIcon data-icon="inline-start" />
        Edit definition
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
        <form onSubmit={save} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Edit definition</DialogTitle>
            <DialogDescription>
              New executions of {machine.name} use it; running ones keep the definition they started
              with.
            </DialogDescription>
          </DialogHeader>
          <DefinitionEditor
            where={where}
            type={machine.type}
            value={definition}
            onChange={setDefinition}
          />
          {update.isError && <FieldError>{errorMessage(update.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={update.isPending}>
              {update.isPending ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
