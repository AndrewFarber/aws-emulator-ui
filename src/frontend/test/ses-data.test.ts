// SES's test sends and templates as the console handles them (features/ses/ses-data.ts).

import assert from "node:assert/strict"
import { test } from "node:test"

import {
  renderedParts,
  sampleTemplateData,
  simulatorScenarios,
  splitAddresses,
  templateDataProblem,
  templateVariables,
} from "../src/features/ses/ses-data.ts"

test("addresses split on commas and spaces", () => {
  assert.deepEqual(splitAddresses(" a@x.com, b@y.com  c@z.com,"), ["a@x.com", "b@y.com", "c@z.com"])
  assert.deepEqual(splitAddresses(""), [])
})

test("every simulator address is SES's", () => {
  for (const s of simulatorScenarios) assert.match(s.address, /@simulator\.amazonses\.com$/)
})

test("template data is a JSON object", () => {
  assert.equal(templateDataProblem('{"name": "Ana"}'), undefined)
  assert.equal(templateDataProblem("not json"), "Not valid JSON.")
  assert.match(templateDataProblem("[1]") ?? "", /JSON object/)
})

test("a template's variables, each once, and sample data for them", () => {
  const names = templateVariables(
    "Hi {{name}}",
    "Your code is {{ code }}, {{name}}",
    "<b>{{user.id}}</b>",
  )
  assert.deepEqual(names, ["name", "code", "user.id"])
  assert.deepEqual(JSON.parse(sampleTemplateData(["name"])), { name: "sample name" })
})

test("a rendered message splits into headers and body", () => {
  assert.deepEqual(renderedParts("Subject: Hi\r\nFrom: a@x.com\r\n\r\nHello\r\n"), {
    headers: "Subject: Hi\nFrom: a@x.com",
    body: "Hello\n",
  })
  assert.deepEqual(renderedParts("no body"), { headers: "no body", body: "" })
})
