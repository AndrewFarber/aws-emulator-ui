// Strips custom resources from a synthesized CDK assembly (cdk.out): the
// emulator's CloudFormation can't run them yet. It writes a new assembly and
// never the one it reads (ontology rule 7).
//
// It is conservative. A stack Output that reads a stripped resource is dropped
// (a warning); but a stack resource that still reads one (Ref, Fn::GetAtt,
// Fn::Sub), directly or through a dropped nested-stack Output, blocks the
// strip, and so does a dropped Output that is exported. Any error removes the
// destination.

import {
  chmodSync,
  closeSync,
  constants,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs"
import { dirname, isAbsolute, join, normalize, relative, resolve, sep } from "node:path"

import { EngineError } from "../errors.ts"
import type { StripReport } from "../protocol.ts"

/** Every custom resource: the CDK writes Custom::<Name>, or the generic type. */
const customType = /^(Custom::.+|AWS::CloudFormation::CustomResource)$/
/** ${LogicalId} and ${LogicalId.Attr} inside an Fn::Sub string. */
const subRef = /\$\{([A-Za-z0-9]+)(?:\.([^}]*))?\}/g
/** A nested stack resource. */
const nestedStackType = "AWS::CloudFormation::Stack"
const exportedReason = "exported: another stack may import it"

/**
 * Written into every assembly a strip produces. An existing destination is
 * only replaced if it is empty or holds this file, so a mistyped destination
 * never deletes unrelated data.
 */
export const markerFile = ".aws-emulator-ui-stripped"

/** A strip that can't go ahead; its message names what blocks it. */
export class StripError extends EngineError {
  constructor(message: string) {
    super("conflict", message)
  }
}

/** A stack resource or Output that still needs a stripped custom resource's value. */
export interface Blocker {
  template: string
  /** A stack resource's logical ID, or "Outputs.<id>" for an Output. */
  logicalId: string
  /** The stripped resources it reads, or "<NestedStack>.Outputs.<id>" for a dropped nested Output. */
  uses: string[]
  /** Why an Output blocks instead of being dropped; absent for stack resources. */
  reason?: string
}

type Json = unknown
type JsonObject = Record<string, Json>

/** Whether a type is a custom resource's. */
export function isCustomType(type: string): boolean {
  return customType.test(type)
}

function emptyReport(): StripReport {
  return { stripped: [], dropped: [] }
}

/**
 * Copies the assembly at src to dst, then removes every custom resource from
 * every template in dst, nested stacks included.
 *
 * dst must not be src, inside src or around it. If dst exists it must be an
 * empty folder, or one an earlier strip wrote (it holds markerFile); it is
 * then replaced. On any error, dst is removed: a half-stripped assembly is
 * never left behind to be deployed by mistake.
 *
 * The functions, roles and layers behind the custom resources stay: they
 * deploy fine, and nothing invokes them.
 */
export function stripAssembly(src: string, dst: string): StripReport {
  if (!isFile(join(src, "manifest.json"))) {
    throw new EngineError("invalid", `${src} is not a cloud assembly (no manifest.json)`)
  }
  checkDestination(src, dst)
  rmSync(dst, { recursive: true, force: true })
  // dst is ours from here on.
  try {
    return stripInto(src, dst)
  } catch (error) {
    rmSync(dst, { recursive: true, force: true })
    throw error
  }
}

function stripInto(src: string, dst: string): StripReport {
  copyTree(src, dst)
  writeFileSync(join(dst, markerFile), "")

  const report = emptyReport()
  const blockers: Blocker[] = []
  const docs: TemplateDoc[] = []
  for (const path of findTemplates(dst)) {
    const rel = relative(dst, path)
    let tpl: JsonObject
    try {
      tpl = parseJson(readFileSync(path, "utf8")) as JsonObject
    } catch (error) {
      throw new EngineError("invalid", `${rel}: parse template: ${(error as Error).message}`)
    }
    const mode = statSync(path).mode & 0o777
    const changed = stripTemplate(tpl, rel, report, blockers)
    docs.push({ path, rel, tpl, mode, changed })
  }
  checkNestedOutputs(docs, report, blockers)
  if (blockers.length > 0) {
    const named = blockers.map(describeBlocker).join("; ")
    throw new StripError(`stack resources depend on stripped custom resources: ${named}`)
  }
  for (const doc of docs.filter((d) => d.changed)) {
    writeTemplate(doc.path, doc.tpl, doc.mode)
  }
  return report
}

interface TemplateDoc {
  path: string
  rel: string
  tpl: JsonObject
  mode: number
  changed: boolean
}

/**
 * The stack templates under root, sorted. Asset folders (asset.*) hold code
 * and files to upload, never templates, even a file named *.template.json.
 * Symlinked templates count; writing one replaces the link, not its target.
 */
export function findTemplates(root: string): string[] {
  const found: string[] = []
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name)
      if (entry.isDirectory()) {
        if (!entry.name.startsWith("asset.")) {
          walk(path)
        }
      } else if (entry.name.endsWith(".template.json")) {
        found.push(path)
      }
    }
  }
  walk(root)
  return found.sort()
}

/** JSON.rawJSON (Node 22 and later), which TypeScript's ES2023 library doesn't declare yet. */
const rawJson = (JSON as unknown as { rawJSON(text: string): unknown }).rawJSON

/** Parses JSON, keeping numbers exactly as written (12345678901234567890 too). */
export function parseJson(text: string): Json {
  return JSON.parse(text, (_key, value: unknown, context?: { source?: string }) =>
    typeof value === "number" && context?.source !== undefined && context.source !== String(value)
      ? rawJson(context.source)
      : value,
  )
}

/**
 * Replaces the file at path with tpl, atomically, indented by one space, with
 * <, > and & as written. A symlink is replaced by a file; its target (maybe in
 * the source assembly) is never written.
 */
function writeTemplate(path: string, tpl: JsonObject, mode: number): void {
  const temporary = join(dirname(path), `.aws-emulator-ui-${process.pid}-${Date.now()}.tmp`)
  writeFileSync(temporary, `${JSON.stringify(tpl, null, 1)}\n`, { mode })
  chmodSync(temporary, mode)
  renameSync(temporary, path)
}

/**
 * Removes custom resources from one parsed template in place, recording what
 * it did in report and what blocks it in blockers. Returns whether the
 * template changed. It sees this template only; stripAssembly also follows
 * dropped Outputs of nested stacks into parents.
 */
export function stripTemplate(
  tpl: JsonObject,
  rel: string,
  report: StripReport,
  blockers: Blocker[],
): boolean {
  const resources = asObject(tpl.Resources)
  const stripped = new Set<string>()
  for (const id of Object.keys(resources).sort()) {
    const type = asObject(resources[id]).Type
    if (typeof type !== "string" || !isCustomType(type)) {
      continue
    }
    stripped.add(id)
    report.stripped.push({ template: rel, logicalId: id, type })
  }
  if (stripped.size === 0) {
    return false
  }
  for (const id of stripped) {
    delete resources[id]
  }
  for (const id of Object.keys(resources).sort()) {
    const resource = asObject(resources[id])
    removeDependsOn(resource, stripped)
    const { DependsOn: _dependsOn, ...body } = resource
    const uses = references(body, stripped)
    if (uses.length > 0) {
      blockers.push({ template: rel, logicalId: id, uses })
    }
  }
  const outputs = asObject(tpl.Outputs)
  for (const id of Object.keys(outputs).sort()) {
    const uses = references(outputs[id], stripped)
    if (uses.length === 0) {
      continue
    }
    if (exported(outputs[id])) {
      blockers.push({
        template: rel,
        logicalId: `Outputs.${id}`,
        uses,
        reason: exportedReason,
      })
      continue
    }
    delete outputs[id]
    report.dropped.push({ template: rel, outputId: id })
  }
  return true
}

/** Drops stripped resources from a stack resource's DependsOn, and DependsOn itself when it empties. */
function removeDependsOn(resource: JsonObject, stripped: Set<string>): void {
  const dependsOn = resource.DependsOn
  if (typeof dependsOn === "string" && stripped.has(dependsOn)) {
    delete resource.DependsOn
  } else if (Array.isArray(dependsOn)) {
    const remaining = dependsOn.filter((d) => typeof d !== "string" || !stripped.has(d))
    if (remaining.length === 0) {
      delete resource.DependsOn
    } else {
      resource.DependsOn = remaining
    }
  }
}

function exported(output: Json): boolean {
  return "Export" in asObject(output)
}

/**
 * Follows dropped Outputs of nested stacks into the templates that deploy
 * them. A stack resource reading one (Fn::GetAtt [Stack, Outputs.X]) blocks;
 * an Output reading one is dropped too, which may affect its own parent, so
 * this repeats until nothing changes.
 */
function checkNestedOutputs(docs: TemplateDoc[], report: StripReport, blockers: Blocker[]): void {
  const dropped = new Map<string, Set<string>>()
  const addDropped = (rel: string, id: string) => {
    dropped.set(rel, new Set([...(dropped.get(rel) ?? []), id]))
  }
  for (const d of report.dropped) {
    addDropped(d.template, d.outputId)
  }
  const blocked = new Set<string>()
  let changed = true
  while (changed) {
    changed = false
    for (const doc of docs) {
      const resources = asObject(doc.tpl.Resources)
      const nested = nestedDropped(doc.rel, resources, dropped)
      if (nested.size === 0) {
        continue
      }
      const block = (blocker: Blocker) => {
        const key = `${doc.rel}\u0000${blocker.logicalId}`
        if (!blocked.has(key)) {
          blocked.add(key)
          blockers.push(blocker)
        }
      }
      for (const id of Object.keys(resources).sort()) {
        const uses = nestedOutputRefs(resources[id], nested)
        if (uses.length > 0) {
          block({ template: doc.rel, logicalId: id, uses })
        }
      }
      const outputs = asObject(doc.tpl.Outputs)
      for (const id of Object.keys(outputs).sort()) {
        const uses = nestedOutputRefs(outputs[id], nested)
        if (uses.length === 0) {
          continue
        }
        if (exported(outputs[id])) {
          block({ template: doc.rel, logicalId: `Outputs.${id}`, uses, reason: exportedReason })
          continue
        }
        delete outputs[id]
        report.dropped.push({ template: doc.rel, outputId: id })
        addDropped(doc.rel, id)
        doc.changed = true
        changed = true
      }
    }
  }
}

/**
 * Each nested stack resource in a template, with the Outputs dropped from the
 * template it deploys. The CDK names that template in aws:asset:path; without
 * it, every dropped Output in the assembly counts.
 */
function nestedDropped(
  rel: string,
  resources: JsonObject,
  dropped: Map<string, Set<string>>,
): Map<string, Set<string>> {
  const nested = new Map<string, Set<string>>()
  if (dropped.size === 0) {
    return nested
  }
  for (const [id, raw] of Object.entries(resources)) {
    const resource = asObject(raw)
    if (resource.Type !== nestedStackType) {
      continue
    }
    const path = asObject(resource.Metadata)["aws:asset:path"]
    if (typeof path === "string" && path !== "") {
      const outputs = dropped.get(join(dirname(rel), path))
      if (outputs && outputs.size > 0) {
        nested.set(id, outputs)
      }
      continue
    }
    nested.set(id, new Set([...dropped.values()].flatMap((outputs) => [...outputs])))
  }
  return nested
}

/** The "Stack.Outputs.X" references in node to Outputs listed in nested, sorted. */
function nestedOutputRefs(node: Json, nested: Map<string, Set<string>>): string[] {
  const found = new Set<string>()
  walkRefs(node, (id, attr) => {
    if (attr.startsWith("Outputs.") && nested.get(id)?.has(attr.slice("Outputs.".length))) {
      found.add(`${id}.${attr}`)
    }
  })
  return [...found].sort()
}

/**
 * The logical IDs in ids that node refers to through Ref, Fn::GetAtt (list or
 * "Id.Attr") or Fn::Sub, sorted. In Fn::Sub's list form, the names its
 * variable map defines shadow logical IDs.
 */
export function references(node: Json, ids: Set<string>): string[] {
  const found = new Set<string>()
  walkRefs(node, (id) => {
    if (ids.has(id)) {
      found.add(id)
    }
  })
  return [...found].sort()
}

/** Calls visit for every reference in node; attr is "" for a Ref. */
function walkRefs(node: Json, visit: (id: string, attr: string) => void): void {
  if (Array.isArray(node)) {
    for (const child of node) {
      walkRefs(child, visit)
    }
    return
  }
  if (typeof node !== "object" || node === null) {
    return
  }
  const object = node as JsonObject
  if (typeof object.Ref === "string") {
    visit(object.Ref, "")
  }
  const getAtt = object["Fn::GetAtt"]
  if (Array.isArray(getAtt) && typeof getAtt[0] === "string") {
    visit(getAtt[0], typeof getAtt[1] === "string" ? getAtt[1] : "")
  } else if (typeof getAtt === "string") {
    const dot = getAtt.indexOf(".")
    visit(dot < 0 ? getAtt : getAtt.slice(0, dot), dot < 0 ? "" : getAtt.slice(dot + 1))
  }
  const sub = object["Fn::Sub"]
  if (sub !== undefined) {
    const text =
      typeof sub === "string" ? sub : Array.isArray(sub) && typeof sub[0] === "string" ? sub[0] : ""
    const local = new Set(Array.isArray(sub) ? Object.keys(asObject(sub[1])) : [])
    for (const match of text.matchAll(subRef)) {
      if (!local.has(match[1])) {
        visit(match[1], match[2] ?? "")
      }
    }
  }
  for (const child of Object.values(object)) {
    walkRefs(child, visit)
  }
}

/** One blocker, as a strip's error names it: "S.template.json P reads CR". */
function describeBlocker(blocker: Blocker): string {
  const why = blocker.reason ? ` (${blocker.reason})` : ""
  return `${blocker.template} ${blocker.logicalId} reads ${blocker.uses.join(", ")}${why}`
}

/**
 * Refuses a destination that would destroy the source or unrelated data: the
 * source itself, a path inside or around it, a file, or a non-empty folder a
 * strip didn't write.
 */
export function checkDestination(src: string, dst: string): void {
  const srcPath = resolveExisting(src)
  const dstPath = resolveExisting(dst)
  // Compare files, not only names: on a case-insensitive filesystem "cdk.out"
  // and "CDK.OUT" are one folder.
  const { same: dstIsSrc, inside: dstInSrc } = fileWithin(srcPath, dstPath)
  const { inside: srcInDst } = fileWithin(dstPath, srcPath)
  if (srcPath === dstPath || dstIsSrc) {
    throw new EngineError("invalid", `destination ${dst} is the source assembly`)
  }
  if (within(srcPath, dstPath) || dstInSrc) {
    throw new EngineError("invalid", `destination ${dst} is inside the source assembly ${src}`)
  }
  if (within(dstPath, srcPath) || srcInDst) {
    throw new EngineError("invalid", `destination ${dst} contains the source assembly ${src}`)
  }
  let info: ReturnType<typeof lstatSync>
  try {
    info = lstatSync(dst)
  } catch {
    return
  }
  if (!info.isDirectory()) {
    throw new EngineError("invalid", `destination ${dst} exists and is not a directory`)
  }
  if (readdirSync(dst).length > 0 && !existsSync(join(dst, markerFile))) {
    throw new EngineError(
      "invalid",
      `refusing to replace ${dst}: it is not empty and was not created by AWS Emulator UI (no ${markerFile})`,
    )
  }
}

/** p as an absolute path with symlinks resolved; a missing tail stays as written. */
function resolveExisting(p: string): string {
  let existing = resolve(p)
  const missing: string[] = []
  for (;;) {
    try {
      return join(realpathSync(existing), ...missing)
    } catch {
      const parent = dirname(existing)
      if (parent === existing) {
        return resolve(p)
      }
      missing.unshift(existing.slice(parent.length).replace(/^[/\\]/, ""))
      existing = parent
    }
  }
}

/** Whether path is strictly inside dir; both absolute and resolved. */
function within(dir: string, path: string): boolean {
  const rel = relative(dir, path)
  return rel !== "" && rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel)
}

/**
 * Compares files, not names: same when path is the folder dir, inside when one
 * of path's existing ancestors is.
 */
export function fileWithin(dir: string, path: string): { same: boolean; inside: boolean } {
  let dirInfo: ReturnType<typeof statSync>
  try {
    dirInfo = statSync(dir)
  } catch {
    return { same: false, inside: false }
  }
  for (let p = path; ; ) {
    try {
      const info = statSync(p)
      if (info.dev === dirInfo.dev && info.ino === dirInfo.ino) {
        return { same: p === path, inside: p !== path }
      }
    } catch {
      // Not there yet; try its parent.
    }
    const parent = dirname(p)
    if (parent === p) {
      return { same: false, inside: false }
    }
    p = parent
  }
}

/** Copies an assembly to a new folder, with every guard copyTree has. */
export function copyAssembly(src: string, dst: string): void {
  copyTree(src, dst)
}

/**
 * Copies src to a new folder dst, keeping symlinks as links and every mode as
 * it was (the umask doesn't apply). Files are opened without following a
 * symlink, so one swapped in mid-copy can't make it read outside src. A
 * relative symlink that leaves src is made absolute, so it still points where
 * the original did.
 */
function copyTree(src: string, dst: string): void {
  const root = realpathSync(src)
  mkdirSync(dirname(dst), { recursive: true })
  mkdirSync(dst, { mode: 0o700 })
  chmodSync(dst, (statSync(src).mode & 0o777) | 0o700)
  const walk = (rel: string) => {
    for (const entry of readdirSync(join(src, rel), { withFileTypes: true })) {
      const entryRel = join(rel, entry.name)
      const from = join(src, entryRel)
      const to = join(dst, entryRel)
      const info = lstatSync(from)
      const mode = info.mode & 0o777
      if (info.isSymbolicLink()) {
        symlinkSync(retarget(root, entryRel, readlinkSync(from)), to)
      } else if (info.isDirectory()) {
        mkdirSync(to, { mode: mode | 0o700 })
        chmodSync(to, mode | 0o700)
        walk(entryRel)
      } else if (info.isFile()) {
        copyFile(from, to, mode)
      } else {
        throw new EngineError("invalid", `${entryRel}: not a file, folder or symlink`)
      }
    }
  }
  walk("")
}

/** Copies one regular file, refusing a symlink in its place, and sets its mode. */
function copyFile(from: string, to: string, mode: number): void {
  const fd = openSync(from, constants.O_RDONLY | constants.O_NOFOLLOW)
  try {
    // From the descriptor just opened, into a file that must not exist yet.
    writeFileSync(to, readFileSync(fd), { flag: "wx", mode })
  } finally {
    closeSync(fd)
  }
  // Explicitly: the umask filters the mode a new file gets.
  chmodSync(to, mode)
}

/**
 * The target for the copy of symlink rel whose target is link. Absolute
 * targets, and relative ones inside the tree, mean the same in the copy; a
 * relative one that leaves the tree is made absolute.
 */
function retarget(root: string, rel: string, link: string): string {
  if (isAbsolute(link)) {
    return link
  }
  const joined = normalize(join(dirname(rel), link))
  const leaves = joined === ".." || joined.startsWith(`..${sep}`)
  return leaves ? join(root, dirname(rel), link) : link
}

function asObject(value: Json): JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as JsonObject)
    : {}
}

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile()
  } catch {
    return false
  }
}
