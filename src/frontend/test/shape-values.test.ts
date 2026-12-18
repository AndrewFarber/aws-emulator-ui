// The values a form built from a shape edits.

import assert from "node:assert/strict"
import { describe, test } from "node:test"

import type { Member, Shape } from "../src/api/types.ts"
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
  maxDepth,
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
} from "../src/components/shape-values.ts"

/** A shape of this type, with nothing else. */
function shape(type: Shape["type"], extra: Partial<Shape> = {}): Shape {
  return { id: `com.example#${type}`, type, ...extra }
}

/** A body member of a string shape. */
function member(name: string, required = false): Member {
  return { name, shape: "smithy.api#String", required, location: "body" }
}

describe("fieldKind", () => {
  test("each shape type gets its field", () => {
    assert.equal(fieldKind(shape("structure"), 0), "structure")
    assert.equal(fieldKind(shape("union"), 0), "union")
    assert.equal(fieldKind(shape("list"), 0), "list")
    assert.equal(fieldKind(shape("map"), 0), "map")
    assert.equal(fieldKind(shape("enum"), 0), "choice")
    assert.equal(fieldKind(shape("boolean"), 0), "boolean")
    assert.equal(fieldKind(shape("integer"), 0), "number")
    assert.equal(fieldKind(shape("long"), 0), "number")
    assert.equal(fieldKind(shape("double"), 0), "number")
    assert.equal(fieldKind(shape("document"), 0), "json")
    assert.equal(fieldKind(shape("string"), 0), "text")
    assert.equal(fieldKind(shape("timestamp"), 0), "text")
    assert.equal(fieldKind(shape("blob"), 0), "text")
  })

  test("a shape the form can't reach gets a JSON box", () => {
    assert.equal(fieldKind(undefined, 0), "json")
  })

  test("a streamed shape can't be sent, at any depth", () => {
    assert.equal(fieldKind(shape("blob", { streaming: true }), 0), "streaming")
    assert.equal(fieldKind(shape("blob", { streaming: true }), maxDepth + 1), "streaming")
  })

  test("nesting past the limit gets a JSON box, so a recursive shape stays finite", () => {
    assert.equal(fieldKind(shape("structure"), maxDepth), "structure")
    assert.equal(fieldKind(shape("structure"), maxDepth + 1), "json")
  })
})

test("a text field's hint: a timestamp's format, a blob's encoding, else the pattern", () => {
  assert.equal(textPlaceholder(shape("timestamp")), "2026-12-31T00:00:00Z")
  assert.equal(textPlaceholder(shape("blob")), "Base64")
  const named = shape("string", { constraints: { pattern: "^[a-z]+$" } })
  assert.equal(textPlaceholder(named), "^[a-z]+$")
  assert.equal(textPlaceholder(shape("string")), undefined)
})

test("only an object counts as one", () => {
  assert.deepEqual(asObject({ Bucket: "photos" }), { Bucket: "photos" })
  assert.deepEqual(asObject(undefined), {})
  assert.deepEqual(asObject(null), {})
  assert.deepEqual(asObject(["a"]), {})
  assert.deepEqual(asObject("text"), {})
})

test("a structure's members: required, optional, and the optional ones set", () => {
  const members = [member("Bucket", true), member("Prefix"), member("Delimiter")]
  const groups = memberGroups(members, { Bucket: "photos", Prefix: "2026/" })
  assert.deepEqual(
    groups.required.map((m) => m.name),
    ["Bucket"],
  )
  assert.deepEqual(
    groups.optional.map((m) => m.name),
    ["Prefix", "Delimiter"],
  )
  assert.deepEqual(
    groups.setOptional.map((m) => m.name),
    ["Prefix"],
  )
})

describe("withMember", () => {
  test("sets a member, keeping the others", () => {
    const next = withMember({ Bucket: "photos" }, "Prefix", "2026/", 0)
    assert.deepEqual(next, { Bucket: "photos", Prefix: "2026/" })
  })

  test("leaves out a member set to undefined", () => {
    const next = withMember({ Bucket: "photos", Prefix: "2026/" }, "Prefix", undefined, 0)
    assert.deepEqual(next, { Bucket: "photos" })
    assert.equal(next !== undefined && "Prefix" in next, false)
  })

  test("doesn't change the structure it was given", () => {
    const before = { Bucket: "photos" }
    withMember(before, "Prefix", "2026/", 0)
    assert.deepEqual(before, { Bucket: "photos" })
  })

  test("a nested structure with no members left is not set; the input stays an object", () => {
    assert.equal(withMember({ Days: 30 }, "Days", undefined, 1), undefined)
    assert.deepEqual(withMember({ Days: 30 }, "Days", undefined, 0), {})
  })
})

test("a member's location, unless it travels in the body", () => {
  assert.equal(memberLocation(member("Bucket")), undefined)
  const header: Member = { ...member("ACL"), location: "header", wireName: "x-amz-acl" }
  assert.equal(memberLocation(header), "header x-amz-acl")
  const uri: Member = { ...member("Bucket"), location: "uri" }
  assert.equal(memberLocation(uri), "uri")
})

test("structures and unions nest; everything else doesn't", () => {
  assert.equal(isNested(shape("structure")), true)
  assert.equal(isNested(shape("union")), true)
  assert.equal(isNested(shape("list")), false)
  assert.equal(isNested(undefined), false)
})

describe("unions", () => {
  test("the chosen member is the value's only key", () => {
    assert.equal(chosenMember({ S3Bucket: { Name: "logs" } }), "S3Bucket")
    assert.equal(chosenMember(undefined), undefined)
  })

  test("choosing a member starts it unset; choosing none clears the union", () => {
    assert.deepEqual(chooseMember("S3Bucket"), { S3Bucket: undefined })
    assert.equal(chooseMember(null), undefined)
  })

  test("a chosen member's value travels as null while unset", () => {
    assert.deepEqual(unionValue("S3Bucket", { Name: "logs" }), { S3Bucket: { Name: "logs" } })
    assert.deepEqual(unionValue("S3Bucket", undefined), { S3Bucket: null })
  })
})

describe("lists and maps", () => {
  test("an empty list or map is not set", () => {
    assert.equal(listValue([]), undefined)
    assert.deepEqual(listValue(["a"]), ["a"])
    assert.equal(mapValue([]), undefined)
    assert.deepEqual(mapValue([["team", "web"]]), { team: "web" })
  })

  test("a new list item is an empty structure, or not set", () => {
    assert.deepEqual(newListItem("structure"), {})
    assert.equal(newListItem("string"), undefined)
    assert.equal(newListItem(undefined), undefined)
  })

  test("a new map entry gets the next numbered key", () => {
    assert.deepEqual(newMapEntry([]), ["key1", undefined])
    assert.deepEqual(newMapEntry([["team", "web"]]), ["key2", undefined])
  })
})

describe("scalars", () => {
  test("a boolean crosses its choice as text", () => {
    assert.equal(booleanText(true), "true")
    assert.equal(booleanText(false), "false")
    assert.equal(booleanText(undefined), undefined)
    assert.equal(booleanValue("true"), true)
    assert.equal(booleanValue("false"), false)
    assert.equal(booleanValue(undefined), undefined)
  })

  test("an empty text or number field is not set", () => {
    assert.equal(textValue(""), undefined)
    assert.equal(textValue("photos"), "photos")
    assert.equal(numberValue(""), undefined)
    assert.equal(numberValue("42"), 42)
    assert.equal(numberValue("-1.5"), -1.5)
  })
})

describe("parseJson", () => {
  test("parses JSON", () => {
    assert.deepEqual(parseJson('{"Version": "2012-10-17"}'), { value: { Version: "2012-10-17" } })
    assert.deepEqual(parseJson("null"), { value: null })
  })

  test("blank text is not set", () => {
    assert.deepEqual(parseJson("  \n"), { value: undefined })
  })

  test("text that isn't JSON yet is invalid", () => {
    assert.deepEqual(parseJson('{"Version": '), { invalid: true })
  })
})
