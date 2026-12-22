// X-Ray's sampling rule form, groups' names and tag edits.

import assert from "node:assert/strict"
import { test } from "node:test"

import type { XRaySamplingRule } from "../src/api/xray/client.ts"
import {
  cloneName,
  groupNameProblem,
  isDefaultGroup,
  tagChanges,
  tagsProblem,
} from "../src/features/xray/groups.ts"
import {
  isDefaultRule,
  newRule,
  newRuleForm,
  ratePercent,
  ruleForm,
  ruleMatches,
  ruleProblems,
  ruleUpdate,
} from "../src/features/xray/sampling.ts"

const rule: XRaySamplingRule = {
  name: "checkout",
  arn: "arn:aws:xray:us-east-1:000000000000:sampling-rule/checkout",
  priority: 100,
  reservoir: 2,
  rate: 0.07,
  serviceName: "checkout",
  serviceType: "*",
  host: "*",
  method: "POST",
  urlPath: "/cart",
  resourceArn: "*",
  attributes: [{ key: "tier", value: "gold" }],
}

test("a rate shows as a percentage without floating-point noise", () => {
  assert.equal(ratePercent(0.07), "7")
  assert.equal(ratePercent(0.05), "5")
  assert.equal(ratePercent(1), "100")
  assert.equal(ratePercent(0.0001), "0.01")
})

test("a new rule's form matches everything, and needs only a name", () => {
  const form = newRuleForm()
  assert.deepEqual(ruleProblems(form, false), ["A name is 1 to 32 characters."])
  assert.deepEqual(ruleProblems({ ...form, name: "all" }, false), [])
})

test("a new rule is what CreateSamplingRule takes, its rate a fraction", () => {
  const form = { ...ruleForm(rule), name: " checkout ", ratePercent: "25" }
  assert.deepEqual(newRule(form), {
    RuleName: "checkout",
    Priority: 100,
    ReservoirSize: 2,
    FixedRate: 0.25,
    ServiceName: "checkout",
    ServiceType: "*",
    Host: "*",
    HTTPMethod: "POST",
    URLPath: "/cart",
    ResourceARN: "*",
    Version: 1,
    Attributes: { tier: "gold" },
  })
  assert.equal("Attributes" in newRule({ ...form, attributes: [] }), false)
})

test("a rule's problems: name, priority, reservoir, rate and matchers", () => {
  const form = {
    ...newRuleForm(),
    name: "x".repeat(33),
    priority: "10000",
    reservoir: "1.5",
    ratePercent: "101",
    method: "",
  }
  assert.deepEqual(ruleProblems(form, false), [
    "A name is 1 to 32 characters.",
    "Priority is a whole number, 1 to 9999.",
    "Reservoir is a whole number, 0 or more.",
    "Rate is a percentage, 0 to 100.",
    "HTTP method is 1 to 10 characters; * matches anything.",
  ])
})

test("a rule's attributes: at most 5, keys and values 1 to 32 characters, keys differ", () => {
  const form = newRuleForm()
  const six = Array.from({ length: 6 }, (_, i) => ({ key: `k${i}`, value: "v" }))
  assert.deepEqual(ruleProblems({ ...form, name: "a", attributes: six }, false), [
    "A rule has at most 5 attributes.",
  ])
  assert.deepEqual(
    ruleProblems({ ...form, name: "a", attributes: [{ key: "k", value: "" }] }, false),
    ["An attribute's key and value are each 1 to 32 characters."],
  )
  assert.deepEqual(
    ruleProblems(
      {
        ...form,
        name: "a",
        attributes: [
          { key: "k", value: "1" },
          { key: "k ", value: "2" },
        ],
      },
      false,
    ),
    ["Attribute keys must differ."],
  )
})

test("the Default rule is checked and saved for its reservoir and rate alone", () => {
  const defaultRule = { ...rule, name: "Default", priority: 10000 }
  const form = { ...ruleForm(defaultRule), reservoir: "0", ratePercent: "10" }
  assert.equal(isDefaultRule(defaultRule), true)
  assert.deepEqual(ruleProblems(form, true), [])
  assert.deepEqual(ruleUpdate(form, true), {
    RuleName: "Default",
    ReservoirSize: 0,
    FixedRate: 0.1,
  })
})

test("another rule's edit sends every field, attributes even when empty", () => {
  const update = ruleUpdate({ ...ruleForm(rule), attributes: [] }, false)
  assert.equal(update.RuleName, "checkout")
  assert.equal(update.Priority, 100)
  assert.equal(update.FixedRate, 0.07)
  assert.deepEqual(update.Attributes, {})
})

test("a group's name: letters, digits and dashes, up to 32, and not Default", () => {
  assert.equal(groupNameProblem("probe-faults"), undefined)
  assert.equal(groupNameProblem(" "), "A group needs a name.")
  assert.equal(groupNameProblem("has space"), "Up to 32 letters, digits and dashes.")
  assert.equal(groupNameProblem("x".repeat(33)), "Up to 32 letters, digits and dashes.")
  assert.equal(groupNameProblem("Default"), "Default is X-Ray's own group.")
  assert.equal(isDefaultGroup({ name: "Default" }), true)
})

test("a clone is named <name>-clone, cut to fit 32 characters", () => {
  assert.equal(cloneName("faults"), "faults-clone")
  const clone = cloneName("x".repeat(32))
  assert.equal(clone.length, 32)
  assert.ok(clone.endsWith("-clone"))
})

test("tags need keys that differ, within X-Ray's lengths", () => {
  assert.equal(tagsProblem([{ key: "team", value: "" }]), undefined)
  assert.equal(tagsProblem([{ key: " ", value: "a" }]), "Every tag needs a key.")
  assert.equal(
    tagsProblem([
      { key: "a", value: "1" },
      { key: "a ", value: "2" },
    ]),
    "Tag keys must differ.",
  )
  assert.equal(
    tagsProblem([{ key: "a", value: "v".repeat(257) }]),
    "A tag's value is at most 256 characters.",
  )
})

test("an edit of tags sets new and changed ones and removes the rest", () => {
  const saved = [
    { key: "team", value: "a" },
    { key: "env", value: "dev" },
    { key: "old", value: "x" },
  ]
  const next = [
    { key: "team", value: "a" },
    { key: "env", value: "prod" },
    { key: " owner ", value: "me" },
  ]
  assert.deepEqual(tagChanges(saved, next), {
    set: [
      { key: "env", value: "prod" },
      { key: "owner", value: "me" },
    ],
    remove: ["old"],
  })
  assert.deepEqual(tagChanges(saved, saved), { set: [], remove: [] })
})

test("a rule's matches name its matchers that aren't *", () => {
  assert.equal(ruleMatches(rule), "service checkout · POST /cart · tier=gold")
  const everything = {
    ...rule,
    serviceName: "*",
    method: "*",
    urlPath: "*",
    attributes: [],
  }
  assert.equal(ruleMatches(everything), "everything")
  assert.equal(ruleMatches({ ...everything, urlPath: "/health" }), "/health")
})
