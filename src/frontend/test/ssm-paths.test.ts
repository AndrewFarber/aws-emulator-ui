// Parameter Store's hierarchy in the console: paths, levels, search.

import assert from "node:assert/strict"
import { describe, test } from "node:test"

import {
  baseName,
  levelOf,
  namesUnder,
  nameUnder,
  normalizePath,
  pathSteps,
  searchNames,
} from "../src/features/ssm/paths.ts"

const names = [
  "/app/dev/db/host",
  "/app/dev/db/password",
  "/app/dev/config",
  "/app/prod/db/host",
  "/cdk-bootstrap/hnb659fds/version",
  "/plain",
  "plain-root",
]

describe("paths", () => {
  test("a typed path gets one / at each end; empty is the root", () => {
    assert.equal(normalizePath("app/dev"), "/app/dev/")
    assert.equal(normalizePath(" /app//dev/ "), "/app/dev/")
    assert.equal(normalizePath(""), "/")
    assert.equal(normalizePath("/"), "/")
  })

  test("the breadcrumb steps lead down to the path", () => {
    assert.deepEqual(pathSteps("/app/dev/"), [
      { label: "app", path: "/app/" },
      { label: "dev", path: "/app/dev/" },
    ])
    assert.deepEqual(pathSteps("/"), [])
  })

  test("a name shows under its path by what follows it", () => {
    assert.equal(baseName("/app/dev/db/", "/app/dev/"), "db/")
    assert.equal(baseName("/app/dev/config", "/app/dev/"), "config")
    assert.equal(baseName("/plain", "/"), "plain")
    assert.equal(baseName("plain-root", "/"), "plain-root")
  })

  test("a new name is the path and what was typed after it", () => {
    assert.equal(nameUnder("/app/dev/", "port"), "/app/dev/port")
    assert.equal(nameUnder("/", "/app/x"), "/app/x")
  })
})

describe("levels", () => {
  test("the root holds the top paths, with every name below each, and its own names", () => {
    assert.deepEqual(levelOf(names, "/"), {
      paths: [
        { path: "/app/", count: 4 },
        { path: "/cdk-bootstrap/", count: 1 },
      ],
      names: ["/plain", "plain-root"],
    })
  })

  test("a path holds the paths under it and the names directly in it", () => {
    assert.deepEqual(levelOf(names, "/app/dev/"), {
      paths: [{ path: "/app/dev/db/", count: 2 }],
      names: ["/app/dev/config"],
    })
  })

  test("a path nothing is under holds nothing", () => {
    assert.deepEqual(levelOf(names, "/nope/"), { paths: [], names: [] })
  })

  test("everything under a path, at every level, is what deleting it deletes", () => {
    assert.deepEqual(namesUnder(names, "/app/dev/"), [
      "/app/dev/db/host",
      "/app/dev/db/password",
      "/app/dev/config",
    ])
    assert.equal(namesUnder(names, "/").length, names.length)
  })

  test("a path is a whole segment: /app/ doesn't hold /application", () => {
    assert.deepEqual(namesUnder(["/application/x", "/app/x"], "/app/"), ["/app/x"])
  })
})

describe("search", () => {
  test("matches anywhere in a name, ignoring case", () => {
    assert.deepEqual(searchNames(names, "DB/"), [
      "/app/dev/db/host",
      "/app/dev/db/password",
      "/app/prod/db/host",
    ])
  })

  test("an empty search matches nothing", () => {
    assert.deepEqual(searchNames(names, "  "), [])
  })
})
