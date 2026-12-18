import { PlusIcon } from "lucide-react"
import { useState } from "react"

import {
  type DbMasterPassword,
  dbInstanceClasses,
  type RdsEngine,
  rdsEngines,
} from "@/api/rds/client"
import { useCreateDbInstance, useDbEngineVersions } from "@/api/rds/queries"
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"
import { defaultMasterUsernames, engineNames } from "./labels"

/** RDS's defaults for a new DB instance, as the form starts. */
const defaultEngine: RdsEngine = "postgres"
const defaultClass = "db.t3.micro"
const defaultStorage = "20"

/** The shortest master password RDS accepts. */
const shortestPassword = 8

/** A DB instance identifier: a letter, then letters, digits or single hyphens, up to 63. */
const identifierPattern = /^[A-Za-z](?!.*--)[A-Za-z0-9-]{0,62}$/

/** Whether text is a whole number of gibibytes RDS can allocate. */
function isStorage(text: string): boolean {
  const gb = Number(text)
  return Number.isInteger(gb) && gb >= 20 && gb <= 65536
}

/** Creates a DB instance; the list then shows it "creating" until it's "available". */
export function CreateDatabaseDialog({ instance }: { instance: string }) {
  const [open, setOpen] = useState(false)
  const [identifier, setIdentifier] = useState("")
  const [engine, setEngine] = useState<RdsEngine>(defaultEngine)
  const [chosenVersion, setChosenVersion] = useState("")
  const [instanceClass, setInstanceClass] = useState(defaultClass)
  const [storage, setStorage] = useState(defaultStorage)
  const [masterUsername, setMasterUsername] = useState(defaultMasterUsernames[defaultEngine])
  const [managePassword, setManagePassword] = useState(true)
  const [password, setPassword] = useState("")
  const [databaseName, setDatabaseName] = useState("")
  const [publiclyAccessible, setPubliclyAccessible] = useState(false)
  const versions = useDbEngineVersions(instance, engine)
  const create = useCreateDbInstance(instance)

  // Until one is chosen, the newest version, which is the engine's default.
  const version = chosenVersion || versions.data?.[0] || ""

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (!next) {
      setIdentifier("")
      setEngine(defaultEngine)
      setChosenVersion("")
      setInstanceClass(defaultClass)
      setStorage(defaultStorage)
      setMasterUsername(defaultMasterUsernames[defaultEngine])
      setManagePassword(true)
      setPassword("")
      setDatabaseName("")
      setPubliclyAccessible(false)
      // Drops the request, and with it any typed password, from the mutation cache.
      create.reset()
    }
  }

  function onEngineChange(next: RdsEngine) {
    setEngine(next)
    setChosenVersion("")
    setMasterUsername(defaultMasterUsernames[next])
  }

  const passwordReady = managePassword || password.length >= shortestPassword
  const ready =
    identifierPattern.test(identifier.trim()) &&
    masterUsername.trim() !== "" &&
    isStorage(storage) &&
    passwordReady

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const id = identifier.trim()
    const masterPassword: DbMasterPassword = managePassword
      ? { managed: true }
      : { managed: false, password }
    try {
      await create.mutateAsync({
        identifier: id,
        engine,
        engineVersion: version,
        instanceClass,
        storageGb: Number(storage),
        masterUsername: masterUsername.trim(),
        password: masterPassword,
        databaseName: databaseName.trim(),
        publiclyAccessible,
      })
    } catch {
      return // shown under the form
    }
    toast.success(`Creating database "${id}"`)
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger render={<Button />}>
        <PlusIcon data-icon="inline-start" />
        Create database
      </DialogTrigger>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Create database</DialogTitle>
            <DialogDescription>In {instance} only; nothing reaches real AWS.</DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor="rds-identifier">DB instance identifier</FieldLabel>
            <Input
              id="rds-identifier"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              required
              value={identifier}
              onValueChange={(value) => setIdentifier(value)}
            />
            <FieldDescription>
              Up to 63 letters, digits and hyphens, starting with a letter, such as app-db.
            </FieldDescription>
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field>
              <FieldLabel>Engine</FieldLabel>
              <Select
                value={engine}
                onValueChange={(next) => onEngineChange((next as RdsEngine | null) ?? engine)}
              >
                <SelectTrigger aria-label="Engine" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {rdsEngines.map((option) => (
                    <SelectItem key={option} value={option} label={engineNames[option]}>
                      {engineNames[option]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field>
              <FieldLabel>Engine version</FieldLabel>
              <Select
                value={version}
                disabled={!versions.data}
                onValueChange={(next) => setChosenVersion(next ?? "")}
              >
                <SelectTrigger aria-label="Engine version" className="w-full">
                  <SelectValue placeholder={versions.isPending ? "Loading…" : "Default"} />
                </SelectTrigger>
                <SelectContent>
                  {(versions.data ?? []).map((option) => (
                    <SelectItem key={option} value={option} label={option}>
                      {option}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {versions.isError && <FieldError>{errorMessage(versions.error)}</FieldError>}
            </Field>
            <Field>
              <FieldLabel>DB instance class</FieldLabel>
              <Select
                value={instanceClass}
                onValueChange={(next) => setInstanceClass(next ?? instanceClass)}
              >
                <SelectTrigger aria-label="DB instance class" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {dbInstanceClasses.map((option) => (
                    <SelectItem key={option} value={option} label={option}>
                      {option}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            <Field>
              <FieldLabel htmlFor="rds-storage">Allocated storage (GiB)</FieldLabel>
              <Input
                id="rds-storage"
                type="number"
                min={20}
                value={storage}
                onValueChange={(value) => setStorage(value)}
              />
            </Field>
          </div>
          <Field>
            <FieldLabel htmlFor="rds-master-username">Master username</FieldLabel>
            <Input
              id="rds-master-username"
              autoComplete="off"
              spellCheck={false}
              required
              value={masterUsername}
              onValueChange={(value) => setMasterUsername(value)}
            />
          </Field>
          <div className="flex items-center gap-3 text-sm">
            <Switch
              aria-label="Manage the password in Secrets Manager"
              checked={managePassword}
              onCheckedChange={setManagePassword}
            />
            <span>Manage the password in Secrets Manager: RDS generates it and keeps it there</span>
          </div>
          {!managePassword && (
            <Field>
              <FieldLabel htmlFor="rds-master-password">Master password</FieldLabel>
              <Input
                id="rds-master-password"
                type="password"
                autoComplete="new-password"
                required
                value={password}
                onValueChange={(value) => setPassword(value)}
              />
              <FieldDescription>
                At least {shortestPassword} characters, without / &quot; @ or spaces. RDS never
                shows it again, and neither does this app.
              </FieldDescription>
            </Field>
          )}
          <Field>
            <FieldLabel htmlFor="rds-database-name">Initial database name</FieldLabel>
            <Input
              id="rds-database-name"
              autoComplete="off"
              spellCheck={false}
              placeholder="Optional"
              value={databaseName}
              onValueChange={(value) => setDatabaseName(value)}
            />
            <FieldDescription>
              Leave it empty to create none; PostgreSQL always has the database "postgres".
            </FieldDescription>
          </Field>
          <div className="flex items-center gap-3 text-sm">
            <Switch
              aria-label="Publicly accessible"
              checked={publiclyAccessible}
              onCheckedChange={setPubliclyAccessible}
            />
            <span>Publicly accessible</span>
          </div>
          {create.isError && <FieldError>{errorMessage(create.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={!ready || create.isPending}>
              {create.isPending ? "Creating…" : "Create"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
