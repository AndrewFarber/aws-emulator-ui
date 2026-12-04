// The six kinds of setting view. Each takes a spec (./specs.ts) and the
// setting as read, and saves through the spec's operations; none knows any
// particular setting.

import { MinusIcon, PlusIcon, TrashIcon } from "lucide-react"
import { type ReactNode, useState } from "react"

import { EngineError } from "@/api/client"
import { useSchemas, useServiceDescription } from "@/api/queries"
import { ConfirmButton } from "@/components/confirm-button"
import { type Schemas, StructureField } from "@/components/schema-field"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Skeleton } from "@/components/ui/skeleton"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@/components/ui/textarea"
import { toast } from "@/components/ui/toast"
import { LevelBadge } from "@/features/services/level-badge"
import { errorMessage } from "@/lib/format"
import {
  type CollectionSpec,
  type DocumentSpec,
  type FormSpec,
  type KeyValueSpec,
  operationsOf,
  type Pair,
  type RuleListSpec,
  type SettingSpec,
  type ToggleSpec,
} from "./specs"
import { type SettingState, useSetting, useSettingChanges } from "./use-setting"

type Where = { instance: string; bucket: string }

/** One setting: its title, coverage and current value, in the view its kind names. */
export function SettingView({ instance, bucket, spec }: Where & { spec: SettingSpec }) {
  const setting = useSetting(instance, bucket, spec)
  return (
    <article className="flex min-w-0 flex-col gap-4" aria-labelledby="setting-title">
      <header className="flex flex-col gap-1">
        <h2 id="setting-title" className="font-heading text-base font-medium">
          {spec.title}
        </h2>
        <p className="text-sm text-muted-foreground">{spec.description}</p>
        <Coverage instance={instance} spec={spec} />
      </header>
      {setting.isPending ? (
        <Skeleton className="h-24" />
      ) : setting.isError ? (
        <Alert variant="destructive">
          <AlertTitle>Couldn't read {spec.title.toLowerCase()}</AlertTitle>
          <AlertDescription>{errorMessage(setting.error)}</AlertDescription>
        </Alert>
      ) : (
        // A new reading starts the editor afresh.
        <KindView
          key={JSON.stringify(setting.data)}
          instance={instance}
          bucket={bucket}
          spec={spec}
          state={setting.data}
        />
      )}
    </article>
  )
}

/** The levels of the setting's operations, as the engine reports them. */
function Coverage({ instance, spec }: { instance: string; spec: SettingSpec }) {
  const description = useServiceDescription(instance, "s3")
  const operations = description.data?.operations ?? []
  return (
    <ul
      aria-label="Coverage"
      className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground"
    >
      {operationsOf(spec).map((name) => {
        const level = operations.find((o) => o.name === name)?.coverage.level ?? "unknown"
        return (
          <li key={name} className="flex items-center gap-1">
            {name} <LevelBadge level={level} />
          </li>
        )
      })}
    </ul>
  )
}

type KindProps<S extends SettingSpec> = Where & { spec: S; state: SettingState }

function KindView(props: KindProps<SettingSpec>) {
  const { spec } = props
  switch (spec.kind) {
    case "toggle":
      return <ToggleView {...props} spec={spec} />
    case "document":
      return <DocumentView {...props} spec={spec} />
    case "keyValue":
      return <KeyValueView {...props} spec={spec} />
    case "ruleList":
      return <RuleListView {...props} spec={spec} />
    case "collection":
      return <CollectionView {...props} spec={spec} />
    case "form":
      return <FormView {...props} spec={spec} />
  }
}

/** Save and, when S3 can, Remove, with the outcome of the last attempt. */
function Actions({
  instance,
  bucket,
  spec,
  input,
  invalid,
  canRemove,
  removeInput,
  removeLabel,
  children,
}: Where & {
  spec: SettingSpec
  /** The Put's input to send, or undefined when there is nothing to save. */
  input: object | undefined
  invalid?: string
  canRemove: boolean
  removeInput?: object
  removeLabel?: string
  children?: ReactNode
}) {
  const { save, remove } = useSettingChanges(instance, bucket, spec)
  const what = removeLabel ?? spec.title.toLowerCase()

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Button
          disabled={input === undefined || invalid !== undefined || save.isPending}
          onClick={() =>
            input &&
            save.mutate(input, {
              onSuccess: () => toast.success(`Saved ${spec.title}`),
            })
          }
        >
          Save
        </Button>
        {spec.remove && canRemove && (
          <ConfirmButton
            trigger={<Button variant="outline" />}
            title={`Remove ${what}?`}
            description={`This calls ${spec.remove} on s3://${bucket}.`}
            confirmLabel="Remove"
            agentConfirm={`Removes ${what} from bucket ${bucket}`}
            done={`Removed ${what}`}
            failed={`Couldn't remove ${what}`}
            onConfirm={() => remove.mutateAsync(removeInput)}
          >
            <TrashIcon data-icon="inline-start" />
            Remove
          </ConfirmButton>
        )}
        {children}
        {invalid && <span className="text-sm text-destructive">{invalid}</span>}
      </div>
      {/* A failed remove reports itself in a toast, from ConfirmButton. */}
      {save.isError && <Failure error={save.error} />}
    </div>
  )
}

function Failure({ error }: { error: unknown }) {
  const unsupported = error instanceof EngineError && error.kind === "unsupported"
  return (
    <Alert variant="destructive">
      <AlertTitle>
        {unsupported ? "The instance doesn't implement this (501)" : "S3 refused it"}
      </AlertTitle>
      <AlertDescription>{errorMessage(error)}</AlertDescription>
    </Alert>
  )
}

/** Tells a person a setting has never been set on this bucket. */
function NotSet() {
  return <p className="text-sm text-muted-foreground">Not set on this bucket.</p>
}

// --- toggle ---------------------------------------------------------------

function ToggleView({ instance, bucket, spec, state }: KindProps<ToggleSpec>) {
  const { save } = useSettingChanges(instance, bucket, spec)
  const value = state.set ? spec.read(state.output) : undefined
  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-3 text-sm">
        <Switch
          aria-label={spec.title}
          checked={value === spec.on}
          disabled={save.isPending}
          onCheckedChange={(checked) =>
            save.mutate(spec.write(checked ? spec.on : spec.off), {
              onSuccess: () => toast.success(`${spec.title}: ${checked ? spec.on : spec.off}`),
            })
          }
        />
        <span>
          {spec.title}: {value ?? "never set"}
        </span>
      </div>
      {save.isError && <Failure error={save.error} />}
    </div>
  )
}

// --- document -------------------------------------------------------------

function DocumentView(props: KindProps<DocumentSpec>) {
  const { spec, state } = props
  const current = state.set ? spec.read(state.output) : undefined
  const [text, setText] = useState(() => pretty(current))
  const invalid = text.trim() !== "" && !parses(text) ? "Not valid JSON" : undefined

  return (
    <div className="flex flex-col gap-3">
      {current === undefined && <NotSet />}
      <Textarea
        aria-label={spec.title}
        className="min-h-64 font-mono text-xs"
        value={text}
        onChange={(e) => setText(e.target.value)}
      />
      <Actions
        {...props}
        input={text.trim() === "" ? undefined : spec.write(text)}
        invalid={invalid}
        canRemove={current !== undefined}
      />
    </div>
  )
}

function pretty(text: string | undefined): string {
  if (text === undefined) return ""
  try {
    return JSON.stringify(JSON.parse(text), null, 2)
  } catch {
    return text
  }
}

function parses(text: string): boolean {
  try {
    JSON.parse(text)
    return true
  } catch {
    return false
  }
}

// --- key and value pairs --------------------------------------------------

function KeyValueView(props: KindProps<KeyValueSpec>) {
  const { spec, state } = props
  const current = state.set ? spec.read(state.output) : []
  const [pairs, setPairs] = useState<Pair[]>(current)
  const update = (index: number, change: Partial<Pair>) =>
    setPairs(pairs.map((pair, i) => (i === index ? { ...pair, ...change } : pair)))
  const keys = pairs.map((p) => p.Key)
  const invalid = keys.some((k) => k === "")
    ? "Every key needs a name"
    : new Set(keys).size !== keys.length
      ? "Keys must differ"
      : undefined

  return (
    <div className="flex flex-col gap-3">
      {!state.set && <NotSet />}
      {pairs.map((pair, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a key being edited can't be the React key
        <div key={index} className="flex items-center gap-2">
          <Input
            aria-label={`Key ${index + 1}`}
            className="w-48"
            value={pair.Key}
            onChange={(e) => update(index, { Key: e.target.value })}
          />
          <Input
            aria-label={`Value ${index + 1}`}
            value={pair.Value}
            onChange={(e) => update(index, { Value: e.target.value })}
          />
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Remove ${pair.Key || `pair ${index + 1}`}`}
            onClick={() => setPairs(pairs.filter((_, i) => i !== index))}
          >
            <MinusIcon />
          </Button>
        </div>
      ))}
      <Button
        variant="outline"
        size="sm"
        className="self-start"
        onClick={() => setPairs([...pairs, { Key: "", Value: "" }])}
      >
        <PlusIcon data-icon="inline-start" />
        Add
      </Button>
      <Actions
        {...props}
        input={pairs.length === 0 ? undefined : spec.write(pairs)}
        invalid={invalid}
        canRemove={state.set}
      />
    </div>
  )
}

// --- rule lists -----------------------------------------------------------

function RuleListView(props: KindProps<RuleListSpec>) {
  const { instance, spec, state } = props
  const schemas = useSchemaMap(instance, spec.rule)
  const [rules, setRules] = useState<unknown[]>(() => (state.set ? spec.read(state.output) : []))

  if (!schemas.ready) return schemas.placeholder
  const rule = schemas.map.get(spec.rule)
  if (!rule) return <Failure error={new Error(`${spec.rule} isn't in the release's model`)} />

  return (
    <div className="flex flex-col gap-3">
      {!state.set && <NotSet />}
      <ol className="flex flex-col gap-3">
        {rules.map((value, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: rules are ordered; their position is their identity
          <li key={index} className="flex flex-col gap-2 rounded-lg border p-3">
            <div className="flex items-center justify-between">
              <span className="text-sm font-medium">Rule {index + 1}</span>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setRules(rules.filter((_, i) => i !== index))}
              >
                <MinusIcon data-icon="inline-start" />
                Remove rule {index + 1}
              </Button>
            </div>
            <StructureField
              schemas={schemas.map}
              schema={rule}
              schemaId={spec.rule}
              label={`Rule ${index + 1}`}
              value={value}
              onChange={(next) =>
                setRules(rules.map((old, i) => (i === index ? (next ?? {}) : old)))
              }
              depth={1}
            />
          </li>
        ))}
      </ol>
      <Button
        variant="outline"
        size="sm"
        className="self-start"
        onClick={() => setRules([...rules, {}])}
      >
        <PlusIcon data-icon="inline-start" />
        Add rule
      </Button>
      <Actions
        {...props}
        input={rules.length === 0 ? undefined : spec.write(rules)}
        canRemove={state.set}
        removeLabel={`every ${spec.title.toLowerCase().replace(/ rules$/, " rule")}`}
      />
    </div>
  )
}

// --- one structure ----------------------------------------------------------

function FormView(props: KindProps<FormSpec>) {
  const { instance, spec, state } = props
  const schemas = useSchemaMap(instance, spec.schema)
  const current = state.set ? spec.read(state.output) : undefined
  const [value, setValue] = useState<unknown>(() => current ?? {})

  if (!schemas.ready) return schemas.placeholder
  const schema = schemas.map.get(spec.schema)
  if (!schema) return <Failure error={new Error(`${spec.schema} isn't in the release's model`)} />

  return (
    <div className="flex flex-col gap-3">
      {current === undefined && <NotSet />}
      <StructureField
        schemas={schemas.map}
        schema={schema}
        schemaId={spec.schema}
        label={spec.title}
        value={value}
        onChange={(next) => setValue(next ?? {})}
        depth={0}
      />
      <Actions {...props} input={spec.write(value)} canRemove={current !== undefined} />
    </div>
  )
}

// --- configurations by ID -------------------------------------------------

function CollectionView(props: KindProps<CollectionSpec>) {
  const { instance, spec, state } = props
  const schemas = useSchemaMap(instance, spec.schema)
  const items = (state.set ? spec.read(state.output) : []) as { Id?: string }[]
  const [chosen, setChosen] = useState<string | undefined>(items[0]?.Id)
  const [draft, setDraft] = useState<unknown>(() => items[0] ?? { Id: "" })

  if (!schemas.ready) return schemas.placeholder
  const schema = schemas.map.get(spec.schema)
  if (!schema) return <Failure error={new Error(`${spec.schema} isn't in the release's model`)} />

  const choose = (item: { Id?: string } | undefined) => {
    setChosen(item?.Id)
    setDraft(item ?? { Id: "" })
  }
  const id = (draft as { Id?: string }).Id ?? ""

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2" role="toolbar" aria-label="Configurations">
        {items.length === 0 && <span className="text-sm text-muted-foreground">None yet.</span>}
        {items.map((item) => (
          <Button
            key={item.Id}
            variant={item.Id === chosen ? "secondary" : "ghost"}
            size="sm"
            aria-current={item.Id === chosen ? "true" : undefined}
            onClick={() => choose(item)}
          >
            {item.Id}
          </Button>
        ))}
        <Button variant="outline" size="sm" onClick={() => choose(undefined)}>
          <PlusIcon data-icon="inline-start" />
          New configuration
        </Button>
      </div>
      <StructureField
        key={chosen ?? "new"}
        schemas={schemas.map}
        schema={schema}
        schemaId={spec.schema}
        label={spec.title}
        value={draft}
        onChange={(next) => setDraft(next ?? {})}
        depth={0}
      />
      <Actions
        {...props}
        input={spec.write({ ...(draft as object), Id: id })}
        invalid={id === "" ? "The configuration needs an Id" : undefined}
        canRemove={chosen !== undefined}
        removeInput={{ Id: chosen }}
        removeLabel={`configuration ${chosen}`}
      />
    </div>
  )
}

/** A schema with every schema it reaches, from the instance's release. */
function useSchemaMap(instance: string, id: string) {
  const schemas = useSchemas(instance, "s3", [id])
  if (schemas.isPending) {
    return { ready: false as const, placeholder: <Skeleton className="h-32" /> }
  }
  if (schemas.isError) {
    return { ready: false as const, placeholder: <Failure error={schemas.error} /> }
  }
  return { ready: true as const, map: new Map(schemas.data.map((s) => [s.id, s])) as Schemas }
}
