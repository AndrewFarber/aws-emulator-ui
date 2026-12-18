import { BookOpenIcon } from "lucide-react"
import { useState } from "react"

import { useReadPath } from "@/api/ssm/queries"
import { CopyButton } from "@/components/copy-button"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Field, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { Switch } from "@/components/ui/switch"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { errorMessage } from "@/lib/format"
import { baseName, normalizePath } from "./paths"
import { parameterCount, toEnvLines, toJsonObject } from "./values"

/**
 * What code reading a path gets (GetParametersByPath, every page), with
 * Recursive and Decrypt as code sets them; Decrypt starts off. The result can
 * be copied as a JSON object or .env lines. Decrypted values live only in
 * this dialog while it is open.
 */
export function ReadPathDialog({ instance, path }: { instance: string; path: string }) {
  const [open, setOpen] = useState(false)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger render={<Button variant="outline" />}>
        <BookOpenIcon data-icon="inline-start" />
        Read path
      </DialogTrigger>
      <DialogContent className="sm:max-w-2xl">
        {/* Mounted only while open, so a read never outlives the dialog. */}
        {open && <ReadPath instance={instance} start={path} />}
      </DialogContent>
    </Dialog>
  )
}

function ReadPath({ instance, start }: { instance: string; start: string }) {
  const [typed, setTyped] = useState(start)
  const [recursive, setRecursive] = useState(true)
  const [decrypt, setDecrypt] = useState(false)
  const read = useReadPath(instance)
  const path = normalizePath(typed)
  // What the result shows was read with these, which may differ from the switches now.
  const asRead = read.variables
  const parameters = read.data ?? []
  const hiddenCount = parameters.filter((p) => p.hidden).length

  return (
    <div className="grid min-w-0 gap-4">
      <DialogHeader>
        <DialogTitle>Read path</DialogTitle>
        <DialogDescription>
          The parameters under a path as GetParametersByPath returns them to code.
        </DialogDescription>
      </DialogHeader>
      <form
        className="flex flex-wrap items-end gap-4"
        onSubmit={(e) => {
          e.preventDefault()
          read.mutate({ path, recursive, decrypt })
        }}
      >
        <Field className="min-w-48 flex-1">
          <FieldLabel htmlFor="read-path">Path</FieldLabel>
          <Input
            id="read-path"
            autoComplete="off"
            spellCheck={false}
            className="font-mono text-xs"
            value={typed}
            onValueChange={(next) => setTyped(next)}
          />
        </Field>
        <div className="flex h-8 items-center gap-2">
          <Switch id="read-recursive" checked={recursive} onCheckedChange={setRecursive} />
          <Label htmlFor="read-recursive">Recursive</Label>
        </div>
        <div className="flex h-8 items-center gap-2">
          <Switch id="read-decrypt" checked={decrypt} onCheckedChange={setDecrypt} />
          <Label htmlFor="read-decrypt">Decrypt</Label>
        </div>
        <Button type="submit" disabled={read.isPending}>
          {read.isPending ? "Reading…" : "Read"}
        </Button>
      </form>

      {read.isError && (
        <Alert variant="destructive">
          <AlertTitle>Couldn't read {asRead?.path}</AlertTitle>
          <AlertDescription>{errorMessage(read.error)}</AlertDescription>
        </Alert>
      )}
      {read.isSuccess && asRead && (
        <section aria-label="What code gets" className="flex min-w-0 flex-col gap-2">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-medium">
              {parameterCount(parameters.length)} under {asRead.path}
              {asRead.recursive ? ", at every level" : ", at this level"}
            </h3>
            <div className="flex items-center gap-1 text-xs text-muted-foreground">
              JSON
              <CopyButton text={toJsonObject(parameters, asRead.path)} what="path as JSON" />
              .env
              <CopyButton text={toEnvLines(parameters, asRead.path)} what="path as .env lines" />
            </div>
          </div>
          {hiddenCount > 0 && (
            <p className="text-xs text-muted-foreground">
              {parameterCount(hiddenCount)} read without Decrypt: code gets ciphertext. They are
              hidden here and left out of what you copy.
            </p>
          )}
          {parameters.length > 0 && (
            <div className="max-h-80 overflow-auto">
              <Table aria-label="Parameters read">
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Type</TableHead>
                    <TableHead>Value</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {parameters.map((p) => (
                    <TableRow key={p.name}>
                      <TableCell className="max-w-56 truncate font-mono text-xs" title={p.name}>
                        {baseName(p.name, asRead.path)}
                      </TableCell>
                      <TableCell>{p.type}</TableCell>
                      <TableCell className="max-w-64 truncate font-mono text-xs" title={p.value}>
                        {p.hidden ? (
                          <span className="font-sans text-muted-foreground">Hidden</span>
                        ) : (
                          p.value
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </section>
      )}
    </div>
  )
}
