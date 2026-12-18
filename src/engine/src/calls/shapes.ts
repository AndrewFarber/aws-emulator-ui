// Converts between a call's JSON and the SDK's values, guided by the
// operation's Smithy shapes: a timestamp travels as an ISO 8601 string and the
// SDK wants a Date; a blob travels as base64 and the SDK wants bytes. Members
// the shape doesn't have are refused, so a typo doesn't pass silently.

import { EngineError } from "../errors.ts"
import type { Shape, ShapeID } from "../protocol.ts"

/** Turns a call's JSON input into the SDK's input for the shape. */
export function toSdkInput(
  value: unknown,
  shapeId: ShapeID | undefined,
  shapes: Map<ShapeID, Shape>,
): unknown {
  if (value === undefined || value === null) {
    return {}
  }
  if (shapeId === undefined) {
    if (typeof value === "object" && Object.keys(value).length > 0) {
      throw new EngineError("invalid", "the operation takes no input")
    }
    return {}
  }
  return convert(value, shapeId, shapes, "input")
}

function convert(
  value: unknown,
  shapeId: ShapeID,
  shapes: Map<ShapeID, Shape>,
  path: string,
): unknown {
  const shape = shapes.get(shapeId)
  if (!shape || value === null) {
    return value
  }
  switch (shape.type) {
    case "structure":
    case "union":
      return convertMembers(value, shape, shapes, path)
    case "list":
      if (!Array.isArray(value)) {
        throw new EngineError("invalid", `${path}: want a list`)
      }
      return value.map((item, i) => convert(item, shape.element ?? "", shapes, `${path}[${i}]`))
    case "map":
      return Object.fromEntries(
        Object.entries(asObject(value, path)).map(([key, item]) => [
          key,
          convert(item, shape.element ?? "", shapes, `${path}.${key}`),
        ]),
      )
    case "timestamp":
      return toDate(value, path)
    case "blob":
      return typeof value === "string" ? Buffer.from(value, "base64") : value
    default:
      return value
  }
}

function convertMembers(
  value: unknown,
  shape: Shape,
  shapes: Map<ShapeID, Shape>,
  path: string,
): object {
  const object = asObject(value, path)
  const members = new Map((shape.members ?? []).map((member) => [member.name, member]))
  const converted: Record<string, unknown> = {}
  for (const [name, member] of Object.entries(object)) {
    const found = members.get(name)
    if (!found) {
      throw new EngineError("invalid", `${path}: ${shape.id} has no member ${name}`)
    }
    converted[name] = convert(member, found.shape, shapes, `${path}.${name}`)
  }
  if (shape.type === "union" && Object.keys(converted).length > 1) {
    throw new EngineError(
      "invalid",
      `${path}: a union holds one member, not ${Object.keys(converted).join(", ")}`,
    )
  }
  return converted
}

function asObject(value: unknown, path: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new EngineError("invalid", `${path}: want an object`)
  }
  return value as Record<string, unknown>
}

function toDate(value: unknown, path: string): Date {
  const date = typeof value === "number" ? new Date(value * 1000) : new Date(String(value))
  if (Number.isNaN(date.getTime())) {
    throw new EngineError("invalid", `${path}: ${JSON.stringify(value)} isn't a time`)
  }
  return date
}

/**
 * Turns the SDK's output into plain JSON: without the SDK's $metadata, with
 * Dates as ISO 8601 strings and bytes as base64.
 */
export function fromSdkOutput(output: Record<string, unknown>): unknown {
  const { $metadata: _metadata, ...members } = output
  return JSON.parse(
    JSON.stringify(members, (_key, value: unknown) =>
      value instanceof Uint8Array ? Buffer.from(value).toString("base64") : value,
    ),
  )
}

/**
 * Whether the operation streams: a streaming blob or an event stream in its
 * input or output. A JSON call can't carry one.
 */
export function streams(shapeIds: (ShapeID | undefined)[], shapes: Map<ShapeID, Shape>): boolean {
  for (const id of shapeIds) {
    const shape = id === undefined ? undefined : shapes.get(id)
    for (const member of shape?.members ?? []) {
      if (shapes.get(member.shape)?.streaming) {
        return true
      }
    }
  }
  return false
}
