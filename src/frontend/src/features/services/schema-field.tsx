// A form built from an operation's input schema. Every value is the JSON the
// engine's call takes: an object keyed by member name. A member that isn't
// set is left out (undefined), so the instance sees only what the person
// filled in.

import { MinusIcon, PlusIcon } from "lucide-react"
import { useState } from "react"

import type { Member, Schema, SchemaID } from "@/api/types"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Textarea } from "@/components/ui/textarea"

/** The schemas a form can reach, by ID. */
export type Schemas = Map<SchemaID, Schema>

/** A JSON object: a structure's members, or a map's entries. */
type JsonObject = Record<string, unknown>

/** Nesting deeper than this shows a JSON box, so a recursive schema stays finite. */
const maxDepth = 6

type FieldProps = {
  schemas: Schemas
  schemaId: SchemaID
  /** Names the field, for labels: the member's name, or a list index. */
  label: string
  value: unknown
  onChange: (value: unknown) => void
  depth: number
}

/** One value of any schema type. */
export function SchemaField(props: FieldProps) {
  const schema = props.schemas.get(props.schemaId)
  if (!schema) {
    return <JsonField {...props} />
  }
  if (schema.streaming) {
    return (
      <p className="text-sm text-muted-foreground">
        Streamed, so it can't be sent here. Use the S3 page to upload files.
      </p>
    )
  }
  if (props.depth > maxDepth) {
    return <JsonField {...props} />
  }

  switch (schema.type) {
    case "structure":
      return <StructureField {...props} schema={schema} />
    case "union":
      return <UnionField {...props} schema={schema} />
    case "list":
      return <ListField {...props} schema={schema} />
    case "map":
      return <MapField {...props} schema={schema} />
    case "enum":
      return <ChoiceField {...props} choices={schema.enum ?? []} />
    case "boolean":
      return (
        <ChoiceField
          {...props}
          choices={["true", "false"]}
          value={props.value === undefined ? undefined : String(props.value)}
          onChange={(next) => props.onChange(next === undefined ? undefined : next === "true")}
        />
      )
    case "integer":
    case "long":
    case "double":
      return <NumberField {...props} />
    case "document":
      return <JsonField {...props} />
    case "timestamp":
      return <TextField {...props} placeholder="2026-12-31T00:00:00Z" />
    case "blob":
      return <TextField {...props} placeholder="Base64" />
    default:
      return <TextField {...props} placeholder={schema.constraints?.pattern} />
  }
}

type StructureProps = FieldProps & { schema: Schema }

/**
 * A structure's members: required ones first, the rest behind a toggle,
 * since some inputs have dozens of optional members.
 */
export function StructureField({ schemas, schema, value, onChange, depth }: StructureProps) {
  const [showOptional, setShowOptional] = useState(false)
  const object = asObject(value)
  const members = schema.members ?? []
  const required = members.filter((m) => m.required)
  const optional = members.filter((m) => !m.required)
  const setOptional = optional.filter((m) => object[m.name] !== undefined)
  const shown = showOptional ? optional : setOptional

  const setMember = (name: string, next: unknown) => {
    const updated = { ...object, [name]: next }
    if (next === undefined) {
      delete updated[name]
    }
    onChange(Object.keys(updated).length === 0 && depth > 0 ? undefined : updated)
  }

  if (members.length === 0) {
    return <p className="text-sm text-muted-foreground">No members.</p>
  }
  return (
    <div className="flex flex-col gap-3">
      {[...required, ...shown].map((member) => (
        <MemberField
          key={member.name}
          member={member}
          schemas={schemas}
          value={object[member.name]}
          onChange={(next) => setMember(member.name, next)}
          depth={depth + 1}
        />
      ))}
      {optional.length > setOptional.length && (
        <Button
          variant="ghost"
          size="sm"
          className="self-start"
          onClick={() => setShowOptional((shown) => !shown)}
        >
          {showOptional
            ? "Hide optional members"
            : `Show ${optional.length - setOptional.length} optional members`}
        </Button>
      )}
    </div>
  )
}

/** A member: its label, where it travels, its docs, and its value. */
function MemberField({
  member,
  schemas,
  value,
  onChange,
  depth,
}: {
  member: Member
  schemas: Schemas
  value: unknown
  onChange: (value: unknown) => void
  depth: number
}) {
  const schema = schemas.get(member.schema)
  const nested = schema?.type === "structure" || schema?.type === "union"
  const where =
    member.location === "body" ? undefined : `${member.location} ${member.wireName ?? ""}`.trim()

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-baseline gap-2">
        <span className="text-sm font-medium">{member.name}</span>
        {member.required && <span className="text-xs text-destructive">required</span>}
        <span className="text-xs text-muted-foreground">
          {schema?.type}
          {where && ` · ${where}`}
        </span>
      </div>
      {member.docs && (
        <p className="line-clamp-2 text-xs text-muted-foreground" title={member.docs}>
          {member.docs}
        </p>
      )}
      {nested && value === undefined && !member.required ? (
        <Button variant="outline" size="sm" className="self-start" onClick={() => onChange({})}>
          <PlusIcon data-icon="inline-start" />
          Add {member.name}
        </Button>
      ) : (
        <div className={nested ? "flex flex-col gap-2 border-l pl-3" : undefined}>
          <SchemaField
            schemas={schemas}
            schemaId={member.schema}
            label={member.name}
            value={value}
            onChange={onChange}
            depth={depth}
          />
          {nested && !member.required && (
            <Button
              variant="ghost"
              size="sm"
              className="self-start"
              onClick={() => onChange(undefined)}
            >
              <MinusIcon data-icon="inline-start" />
              Remove {member.name}
            </Button>
          )}
        </div>
      )}
    </div>
  )
}

/** A union: pick one member, then its value. JSON carries it as {"Member": value}. */
function UnionField({ schemas, schema, label, value, onChange, depth }: StructureProps) {
  const object = asObject(value)
  const chosen = Object.keys(object)[0]
  const member = schema.members?.find((m) => m.name === chosen)

  return (
    <div className="flex flex-col gap-2">
      <Select
        value={chosen ?? null}
        placeholder="Choose a member"
        onValueChange={(next) =>
          onChange(next === null ? undefined : { [String(next)]: undefined })
        }
      >
        <SelectTrigger aria-label={`${label}: which member`}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {(schema.members ?? []).map((m) => (
            <SelectItem key={m.name} value={m.name}>
              {m.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {member && (
        <MemberField
          member={{ ...member, required: true }}
          schemas={schemas}
          value={object[member.name]}
          onChange={(next) => onChange({ [member.name]: next ?? null })}
          depth={depth + 1}
        />
      )}
    </div>
  )
}

/** A list: its items, each with a remove button, and a button to add one. */
function ListField({ schemas, schema, label, value, onChange, depth }: StructureProps) {
  const items = Array.isArray(value) ? value : []
  const element = schema.element ?? ""
  const elementType = schemas.get(element)?.type
  const set = (next: unknown[]) => onChange(next.length === 0 ? undefined : next)

  return (
    <div className="flex flex-col gap-2">
      {items.map((item, index) => (
        // Items have no identity of their own; their position is it.
        // biome-ignore lint/suspicious/noArrayIndexKey: positions are the items' identity here
        <div key={index} className="flex items-start gap-2">
          <div className="flex-1">
            <SchemaField
              schemas={schemas}
              schemaId={element}
              label={`${label} ${index + 1}`}
              value={item}
              onChange={(next) => set(items.map((old, i) => (i === index ? next : old)))}
              depth={depth + 1}
            />
          </div>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Remove ${label} ${index + 1}`}
            onClick={() => set(items.filter((_, i) => i !== index))}
          >
            <MinusIcon />
          </Button>
        </div>
      ))}
      <Button
        variant="outline"
        size="sm"
        className="self-start"
        onClick={() => set([...items, elementType === "structure" ? {} : undefined])}
      >
        <PlusIcon data-icon="inline-start" />
        Add to {label}
      </Button>
    </div>
  )
}

/** A map: key and value rows. */
function MapField({ schemas, schema, label, value, onChange, depth }: StructureProps) {
  const entries = Object.entries(asObject(value))
  const set = (next: [string, unknown][]) =>
    onChange(next.length === 0 ? undefined : Object.fromEntries(next))

  return (
    <div className="flex flex-col gap-2">
      {entries.map(([key, entry], index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a key being edited can't be the React key
        <div key={index} className="flex items-start gap-2">
          <Input
            aria-label={`${label} key ${index + 1}`}
            className="w-40"
            value={key}
            onChange={(e) =>
              set(entries.map((old, i) => (i === index ? [e.target.value, old[1]] : old)))
            }
          />
          <div className="flex-1">
            <SchemaField
              schemas={schemas}
              schemaId={schema.element ?? ""}
              label={key || `${label} value ${index + 1}`}
              value={entry}
              onChange={(next) =>
                set(entries.map((old, i) => (i === index ? [old[0], next] : old)))
              }
              depth={depth + 1}
            />
          </div>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Remove ${label} entry ${index + 1}`}
            onClick={() => set(entries.filter((_, i) => i !== index))}
          >
            <MinusIcon />
          </Button>
        </div>
      ))}
      <Button
        variant="outline"
        size="sm"
        className="self-start"
        onClick={() => set([...entries, [`key${entries.length + 1}`, undefined]])}
      >
        <PlusIcon data-icon="inline-start" />
        Add to {label}
      </Button>
    </div>
  )
}

/** One of a fixed set of values, or not set. */
function ChoiceField({
  label,
  value,
  onChange,
  choices,
}: Pick<FieldProps, "label" | "value" | "onChange"> & { choices: string[] }) {
  return (
    <Select
      value={typeof value === "string" ? value : null}
      placeholder="Not set"
      onValueChange={(next) => onChange(next === null ? undefined : String(next))}
    >
      <SelectTrigger aria-label={label} className="min-w-40">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {choices.map((choice) => (
          <SelectItem key={choice} value={choice}>
            {choice}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

function TextField({
  label,
  value,
  onChange,
  placeholder,
}: Pick<FieldProps, "label" | "value" | "onChange"> & { placeholder?: string }) {
  return (
    <Input
      aria-label={label}
      placeholder={placeholder}
      value={typeof value === "string" ? value : ""}
      onChange={(e) => onChange(e.target.value === "" ? undefined : e.target.value)}
    />
  )
}

function NumberField({ label, value, onChange }: Pick<FieldProps, "label" | "value" | "onChange">) {
  return (
    <Input
      aria-label={label}
      type="number"
      className="w-40"
      value={typeof value === "number" ? String(value) : ""}
      onChange={(e) => onChange(e.target.value === "" ? undefined : Number(e.target.value))}
    />
  )
}

/** Any JSON, typed in: documents, and anything nested too deep for fields. */
export function JsonField({
  label,
  value,
  onChange,
}: Pick<FieldProps, "label" | "value" | "onChange">) {
  const [text, setText] = useState(() =>
    value === undefined ? "" : JSON.stringify(value, null, 2),
  )
  const [invalid, setInvalid] = useState(false)

  return (
    <div className="flex flex-col gap-1">
      <Textarea
        aria-label={label}
        aria-invalid={invalid}
        className="min-h-24 font-mono text-xs"
        value={text}
        onChange={(e) => {
          setText(e.target.value)
          if (e.target.value.trim() === "") {
            setInvalid(false)
            onChange(undefined)
            return
          }
          try {
            onChange(JSON.parse(e.target.value))
            setInvalid(false)
          } catch {
            setInvalid(true)
          }
        }}
      />
      {invalid && <p className="text-xs text-destructive">Not valid JSON yet.</p>}
    </div>
  )
}

function asObject(value: unknown): JsonObject {
  return value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as JsonObject)
    : {}
}
