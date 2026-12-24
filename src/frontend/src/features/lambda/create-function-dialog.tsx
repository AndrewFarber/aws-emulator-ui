import { PlusIcon } from "lucide-react"
import { useState } from "react"
import type { LambdaCode } from "@/api/lambda/client"
import { useCreateFunction } from "@/api/lambda/queries"
import type { RegionParams } from "@/api/types"
import { FormDialog, useFormDialog } from "@/components/form-dialog"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { toast } from "@/components/ui/toast"
import { whereText } from "@/lib/region-choice"
import { type EnvironmentRow, EnvironmentRows, environmentVariables } from "./environment-rows"
import { ImageField } from "./image-field"
import {
  type InlineCode,
  InlineCodeFields,
  initialInlineCode,
  isInlineCodeReady,
  zipPackage,
} from "./inline-code"
import { RoleField } from "./role-field"
import { isWithin, MemoryTimeoutFields, memoryLimits, timeoutLimits } from "./settings-fields"

/** How the function's code is packaged. */
type PackageKind = "zip" | "image"

/** Lambda's defaults for a new function. */
const defaultMemory = "128"
const defaultTimeout = "3"

/** Creates a function from inline code or a container image, waits until it's ready, opens it. */
export function CreateFunctionDialog({
  where,
  onCreated,
}: {
  where: RegionParams
  onCreated: (name: string) => void
}) {
  const [name, setName] = useState("")
  const [kind, setKind] = useState<PackageKind>("zip")
  const [code, setCode] = useState<InlineCode>(initialInlineCode())
  const [imageUri, setImageUri] = useState("")
  const [role, setRole] = useState("")
  const [memory, setMemory] = useState(defaultMemory)
  const [timeoutSeconds, setTimeoutSeconds] = useState(defaultTimeout)
  const [environment, setEnvironment] = useState<EnvironmentRow[]>([])
  const create = useCreateFunction(where)

  // Creating waits for the function to become active; keep the dialog until then.
  const dialog = useFormDialog({
    mutation: create,
    onClose: () => {
      setName("")
      setKind("zip")
      setCode(initialInlineCode())
      setImageUri("")
      setRole("")
      setMemory(defaultMemory)
      setTimeoutSeconds(defaultTimeout)
      setEnvironment([])
    },
    holdWhilePending: true,
  })

  const codeReady = kind === "zip" ? isInlineCodeReady(code) : imageUri.trim() !== ""
  const ready =
    name.trim() !== "" &&
    role !== "" &&
    codeReady &&
    isWithin(memory, memoryLimits) &&
    isWithin(timeoutSeconds, timeoutLimits)

  async function save() {
    const fnName = name.trim()
    const packaged: LambdaCode =
      kind === "zip" ? zipPackage(code) : { packageType: "Image", imageUri: imageUri.trim() }
    await create.mutateAsync({
      name: fnName,
      role,
      memory: Number(memory),
      timeout: Number(timeoutSeconds),
      environment: environmentVariables(environment),
      code: packaged,
    })
    toast.success(`Created function "${fnName}"`)
    onCreated(fnName)
  }

  return (
    <FormDialog
      dialog={dialog}
      trigger={
        <>
          <PlusIcon data-icon="inline-start" />
          Create function
        </>
      }
      title="Create function"
      description={<>In {whereText(where)} only; nothing reaches real AWS.</>}
      mutation={create}
      onSubmit={save}
      submitLabel="Create"
      pendingLabel="Creating…"
      disabled={!ready}
      contentClassName="max-h-[90vh] overflow-y-auto sm:max-w-2xl"
    >
      <Field>
        <FieldLabel htmlFor="function-name">Function name</FieldLabel>
        <Input
          id="function-name"
          autoFocus
          autoComplete="off"
          spellCheck={false}
          required
          value={name}
          onValueChange={(value) => setName(value)}
        />
        <FieldDescription>
          Up to 64 characters: letters, numbers, hyphens and underscores.
        </FieldDescription>
      </Field>
      <Tabs value={kind} onValueChange={(next) => setKind(next as PackageKind)}>
        <TabsList aria-label="Package type">
          <TabsTrigger value="zip">Inline code (.zip)</TabsTrigger>
          <TabsTrigger value="image">Container image</TabsTrigger>
        </TabsList>
        <TabsContent value="zip" className="pt-3">
          <InlineCodeFields code={code} onChange={setCode} />
        </TabsContent>
        <TabsContent value="image" className="pt-3">
          <ImageField where={where} value={imageUri} onChange={setImageUri} />
        </TabsContent>
      </Tabs>
      <RoleField where={where} value={role} onChange={setRole} />
      <MemoryTimeoutFields
        memory={memory}
        timeout={timeoutSeconds}
        onMemoryChange={setMemory}
        onTimeoutChange={setTimeoutSeconds}
      />
      <EnvironmentRows rows={environment} onChange={setEnvironment} />
    </FormDialog>
  )
}
