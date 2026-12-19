// A web ACL's rules as the rules table switches and orders them (features/waf/rule-order.ts).

import assert from "node:assert/strict"
import { test } from "node:test"

import {
  isGroupRule,
  moved,
  switchActions,
  switchValue,
  withAction,
} from "../src/features/waf/rule-order.ts"

const ipRule = { Name: "block-ips", Priority: 0, Action: { Block: {} }, Statement: {} }
const groupRule = {
  Name: "common",
  Priority: 1,
  OverrideAction: { None: {} },
  Statement: {
    ManagedRuleGroupStatement: { VendorName: "AWS", Name: "AWSManagedRulesCommonRuleSet" },
  },
}

test("a plain rule switches between Allow, Block and Count", () => {
  assert.equal(isGroupRule(ipRule), false)
  assert.deepEqual(switchActions(ipRule), ["Allow", "Block", "Count"])
  assert.equal(switchValue(ipRule), "Block")
  const counted = withAction(ipRule, "Count")
  assert.deepEqual(counted.Action, { Count: {} })
  assert.equal(counted.Statement, ipRule.Statement)
})

test("a group rule switches its override between Count and the group's own", () => {
  assert.equal(isGroupRule(groupRule), true)
  assert.equal(switchValue(groupRule), "Rule group's own")
  const counted = withAction(groupRule, "Count")
  assert.deepEqual(counted.OverrideAction, { Count: {} })
  assert.equal(switchValue(counted), "Count")
  assert.deepEqual(withAction(counted, "Rule group's own").OverrideAction, { None: {} })
})

test("moving a rule renumbers every priority from 0 in the new order", () => {
  const rules = [
    { Name: "c", Priority: 30 },
    { Name: "a", Priority: 10 },
    { Name: "b", Priority: 20 },
  ]
  assert.deepEqual(moved(rules, "c", -1), [
    { Name: "a", Priority: 0 },
    { Name: "c", Priority: 1 },
    { Name: "b", Priority: 2 },
  ])
  assert.deepEqual(
    moved(rules, "a", -1).map((r) => r.Name),
    ["a", "b", "c"],
  )
  assert.deepEqual(
    moved(rules, "c", 1).map((r) => r.Priority),
    [10, 20, 30],
  )
})
