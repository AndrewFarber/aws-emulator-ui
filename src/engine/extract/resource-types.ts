// Which resource types a release's CloudFormation creates, from its source.
// It recognises the types in resource_types.rs (AWS_RESOURCE_TYPES), serves a
// few itself (BUILT_IN_RESOURCE_TYPES), and creates the ones its provisioner
// and provisioning modules name: provisioner_for dispatches by constant, and
// the modules name types as strings or constants. A recognised type those
// don't name is accepted, but nothing is created. (A heuristic: a type merely
// mentioned in those modules counts as created.)

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
import { extname, join } from "node:path"

import type { ResourceTypeCoverage } from "../src/protocol.ts"

export const cloudFormationState =
  "services/service-com-amazonaws-cloudformation-cloudformation/src/state"

const recognisedFile = join(cloudFormationState, "resource_types.rs")

/**
 * Where a release may keep provisioner_for: releases up to 1.0.1046 in
 * provisioner.rs, later ones in a file of its own.
 */
export const dispatchFiles = [
  join(cloudFormationState, "provisioner.rs"),
  join(cloudFormationState, "provisioner", "provisioner_for.rs"),
]

/** Files and folders that name the types the release creates. */
const provisioningPaths = [
  join(cloudFormationState, "provisioner.rs"),
  join(cloudFormationState, "provisioner"),
  join(cloudFormationState, "provisioning.rs"),
  join(cloudFormationState, "provisioning"),
]

/** The one resource type every custom resource is. */
const customResource = "AWS::CloudFormation::CustomResource"

/** A resource type written as a Rust string: "AWS::S3::Bucket". */
const typeLiteral = /"(AWS::[A-Za-z0-9]+::[A-Za-z0-9]+)"/g
/** The list of AWS types the release recognises. */
const awsResourceTypes = /AWS_RESOURCE_TYPES: &\[&str\] = &\[([\s\S]*?)\];/
/** The list of types CloudFormation serves itself. */
const builtInList = /BUILT_IN_RESOURCE_TYPES: &\[&str\] = &\[([^\]]*)\]/
/** A string constant, its value maybe on the next line: const KMS_KEY: &str = "AWS::KMS::Key"; */
const stringConst = /const ([A-Z0-9_]+): &str =\s*"([^"]*)"/g
/** provisioner_for, up to its closing brace at the start of a line. */
const provisionerFor = /fn provisioner_for\([\s\S]*?\n\}/
/** A Rust constant's name, after any module path (event_bridge::EVENTS_EVENT_BUS). */
const constantName = /\b[A-Z][A-Z0-9_]*\b/g
/** A Rust line comment. */
const lineComment = /\/\/[^\n]*/g

/** Resource type constants by name; a name defined twice keeps both values. */
type Constants = Map<string, string[]>

/**
 * The release's resource types: every type a template may declare, and
 * whether CloudFormation creates it. Empty when the source has no CloudFormation.
 */
export function readResourceTypes(source: string): ResourceTypeCoverage[] {
  const recognisedPath = join(source, recognisedFile)
  if (!existsSync(recognisedPath)) {
    return []
  }
  const recognisedSource = readFileSync(recognisedPath, "utf8")
  const constants = typeConstantsUnder(join(source, cloudFormationState))

  const list = awsResourceTypes.exec(recognisedSource)
  const recognised = list ? namedTypes(list[1], constants) : new Set<string>()
  const builtIn = builtInTypes(recognisedSource)
  const created = new Set<string>(builtIn)
  for (const path of provisioningPaths) {
    for (const type of namedTypesUnder(join(source, path), constants)) {
      created.add(type)
    }
  }
  for (const type of dispatchedTypes(source, constants)) {
    created.add(type)
  }
  // CloudFormation sends a custom resource to its provider; whether that
  // completes depends on the provider, so deployments list them anyway.
  created.add(customResource)

  // Only types a template may declare: one the provisioning code names but the
  // release doesn't recognise is refused before it is reached.
  const all = new Set([...recognised, ...builtIn, customResource])
  return [...all]
    .sort()
    .map((resourceType) => ({ resourceType, created: created.has(resourceType) }))
}

/** The resource types Rust code names, as strings or as the constants given; not in comments. */
function namedTypes(code: string, constants: Constants): Set<string> {
  const withoutComments = code.replace(lineComment, "")
  const found = new Set<string>()
  for (const match of withoutComments.matchAll(typeLiteral)) {
    found.add(match[1])
  }
  for (const [name] of withoutComments.matchAll(constantName)) {
    for (const type of constants.get(name) ?? []) {
      found.add(type)
    }
  }
  return found
}

/** The Rust files at a path: the file itself, or every one under a folder. None if it isn't there. */
function rustFiles(path: string): string[] {
  if (!existsSync(path)) {
    return []
  }
  if (!statSync(path).isDirectory()) {
    return extname(path) === ".rs" ? [path] : []
  }
  return readdirSync(path, { recursive: true, encoding: "utf8" })
    .filter((name) => extname(name) === ".rs")
    .map((name) => join(path, name))
}

function namedTypesUnder(path: string, constants: Constants): Set<string> {
  const found = new Set<string>()
  for (const file of rustFiles(path)) {
    for (const type of namedTypes(readFileSync(file, "utf8"), constants)) {
      found.add(type)
    }
  }
  return found
}

/** BUILT_IN_RESOURCE_TYPES, whose entries are constants or strings. */
function builtInTypes(source: string): Set<string> {
  const constants = new Map<string, string>()
  for (const match of source.matchAll(stringConst)) {
    constants.set(match[1], match[2])
  }
  const found = new Set<string>()
  const list = builtInList.exec(source)
  for (const raw of list ? list[1].split(",") : []) {
    const entry = raw.trim()
    const value = constants.get(entry)
    if (value !== undefined) {
      found.add(value)
    } else if (entry.startsWith('"')) {
      found.add(entry.replaceAll('"', ""))
    }
  }
  return found
}

/**
 * The types provisioner_for matches. Throws when no dispatch file holds it:
 * every type the release creates would otherwise read as not created.
 */
export function dispatchedTypes(source: string, constants: Constants): Set<string> {
  for (const path of dispatchFiles) {
    const file = join(source, path)
    if (!existsSync(file)) {
      continue
    }
    const body = provisionerFor.exec(readFileSync(file, "utf8"))
    if (body) {
      return namedTypes(body[0], constants)
    }
  }
  throw new Error(`provisioner_for not found in any of ${dispatchFiles.join(", ")}`)
}

/** The resource types each string constant names, in every Rust file under a folder. */
export function typeConstantsUnder(path: string): Constants {
  const constants: Constants = new Map()
  for (const file of rustFiles(path)) {
    for (const match of readFileSync(file, "utf8").matchAll(stringConst)) {
      if (match[2].startsWith("AWS::")) {
        constants.set(match[1], [...(constants.get(match[1]) ?? []), match[2]])
      }
    }
  }
  return constants
}
