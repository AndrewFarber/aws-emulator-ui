// A form built from an operation's input shape. Every value is the JSON the
// engine's call takes: an object keyed by member name. A member that isn't
// set is left out (undefined), so the instance sees only what the person
// filled in. How each edit changes that JSON is in shape-values.ts.

import { MinusIcon, PlusIcon } from "lucide-react"
import { useState } from "react"

import type { Member, Shape, ShapeID } from "@/api/types"
import {
  asObject,
  booleanText,
  booleanValue,
  chooseMember,
  chosenMember,
  fieldKind,
  isNested,
  listValue,
  mapValue,
  memberGroups,
  memberLocation,
  newListItem,
  newMapEntry,
  numberValue,
  parseJson,
  textPlaceholder,
  textValue,
  unionValue,
  withMember,
} from "@/components/shape-values"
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

/** The shapes a form can reach, by ID. */
export type Shapes = Map<ShapeID, Shape>

type FieldProps = {
  shapes: Shapes
  shapeId: ShapeID
  /** Names the field, for labels: the member's name, or a list index. */
  label: string
  value: unknown
  onChange: (value: unknown) => void
  depth: number
}

/** One value of any shape type. */
export function ShapeField(props: FieldProps) {
  const shape = props.shapes.get(props.shapeId)
  const kind = fieldKind(shape, props.depth)
  if (!shape || kind === "json") {
    return <JsonField {...props} />
  }

  switch (kind) {
    case "streaming":
      return (
        <p className="text-sm text-muted-foreground">
          Streamed, so it can't be sent here. Use the S3 page to upload files.
        </p>
      )
    case "structure":
      return <StructureField {...props} shape={shape} />
    case "union":
      return <UnionField {...props} shape={shape} />
    case "list":
      return <ListField {...props} shape={shape} />
    case "map":
      return <MapField {...props} shape={shape} />
    case "choice":
      return <ChoiceField {...props} choices={shape.enum ?? []} />
    case "boolean":
      return (
        <ChoiceField
          {...props}
          choices={["true", "false"]}
          value={booleanText(props.value)}
          onChange={(next) => props.onChange(booleanValue(next))}
        />
      )
    case "number":
      return <NumberField {...props} />
    case "text":
      return <TextField {...props} placeholder={textPlaceholder(shape)} />
  }
}

type StructureProps = FieldProps & { shape: Shape }

/**
 * A structure's members: required ones first, the rest behind a toggle,
 * since some inputs have dozens of optional members.
 */
export function StructureField({ shapes, shape, value, onChange, depth }: StructureProps) {
  const [showOptional, setShowOptional] = useState(false)
  const object = asObject(value)
  const members = shape.members ?? []
  const { required, optional, setOptional } = memberGroups(members, object)
  const shown = showOptional ? optional : setOptional

  const setMember = (name: string, next: unknown) => {
    onChange(withMember(object, name, next, depth))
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
          shapes={shapes}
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
  shapes,
  value,
  onChange,
  depth,
}: {
  member: Member
  shapes: Shapes
  value: unknown
  onChange: (value: unknown) => void
  depth: number
}) {
  const shape = shapes.get(member.shape)
  const nested = isNested(shape)
  const where = memberLocation(member)

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-baseline gap-2">
        <span className="text-sm font-medium">{member.name}</span>
        {member.required && <span className="text-xs text-destructive">required</span>}
        <span className="text-xs text-muted-foreground">
          {shape?.type}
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
          <ShapeField
            shapes={shapes}
            shapeId={member.shape}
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
function UnionField({ shapes, shape, label, value, onChange, depth }: StructureProps) {
  const object = asObject(value)
  const chosen = chosenMember(value)
  const member = shape.members?.find((m) => m.name === chosen)

  return (
    <div className="flex flex-col gap-2">
      <Select
        value={chosen ?? null}
        placeholder="Choose a member"
        onValueChange={(next) => onChange(chooseMember(next))}
      >
        <SelectTrigger aria-label={`${label}: which member`}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {(shape.members ?? []).map((m) => (
            <SelectItem key={m.name} value={m.name}>
              {m.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {member && (
        <MemberField
          member={{ ...member, required: true }}
          shapes={shapes}
          value={object[member.name]}
          onChange={(next) => onChange(unionValue(member.name, next))}
          depth={depth + 1}
        />
      )}
    </div>
  )
}

/** A list: its items, each with a remove button, and a button to add one. */
function ListField({ shapes, shape, label, value, onChange, depth }: StructureProps) {
  const items = Array.isArray(value) ? value : []
  const element = shape.element ?? ""
  const elementType = shapes.get(element)?.type
  const set = (next: unknown[]) => onChange(listValue(next))

  return (
    <div className="flex flex-col gap-2">
      {items.map((item, index) => (
        // Items have no identity of their own; their position is it.
        // biome-ignore lint/suspicious/noArrayIndexKey: positions are the items' identity here
        <div key={index} className="flex items-start gap-2">
          <div className="flex-1">
            <ShapeField
              shapes={shapes}
              shapeId={element}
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
        onClick={() => set([...items, newListItem(elementType)])}
      >
        <PlusIcon data-icon="inline-start" />
        Add to {label}
      </Button>
    </div>
  )
}

/** A map: key and value rows. */
function MapField({ shapes, shape, label, value, onChange, depth }: StructureProps) {
  const entries = Object.entries(asObject(value))
  const set = (next: [string, unknown][]) => onChange(mapValue(next))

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
            <ShapeField
              shapes={shapes}
              shapeId={shape.element ?? ""}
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
        onClick={() => set([...entries, newMapEntry(entries)])}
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
      onChange={(e) => onChange(textValue(e.target.value))}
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
      onChange={(e) => onChange(numberValue(e.target.value))}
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
          const parsed = parseJson(e.target.value)
          if ("invalid" in parsed) {
            setInvalid(true)
            return
          }
          setInvalid(false)
          onChange(parsed.value)
        }}
      />
      {invalid && <p className="text-xs text-destructive">Not valid JSON yet.</p>}
    </div>
  )
}
