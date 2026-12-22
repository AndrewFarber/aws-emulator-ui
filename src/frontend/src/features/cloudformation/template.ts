// Reading a template's resources without a YAML library: JSON is parsed, and
// YAML is scanned line by line for the keys under Resources and their Type.
// It's a light scan for a preview, not a parser: CloudFormation itself has
// the last word.

/** One resource a template declares. */
export type TemplateResource = { logicalId: string; type: string }

/** A template that creates an SQS queue and an SNS topic, and publishes both as outputs. */
export const starterTemplate = `AWSTemplateFormatVersion: "2010-09-09"
Description: An SQS queue and an SNS topic, from AWS Emulator UI's starter template.
Parameters:
  QueueVisibility:
    Type: Number
    Default: 30
    Description: Seconds a received message stays hidden from other consumers.
Resources:
  Queue:
    Type: AWS::SQS::Queue
    Properties:
      VisibilityTimeout: !Ref QueueVisibility
  Topic:
    Type: AWS::SNS::Topic
Outputs:
  QueueUrl:
    Description: The queue's URL.
    Value: !Ref Queue
  TopicArn:
    Description: The topic's ARN.
    Value: !Ref Topic
`

/** The resources a template declares, in the order it declares them. */
export function templateResources(body: string): TemplateResource[] {
  const trimmed = body.trim()
  if (trimmed.startsWith("{")) {
    return jsonResources(trimmed)
  }
  return yamlResources(body)
}

/** The distinct resource types a template declares, sorted. */
export function templateResourceTypes(body: string): string[] {
  const types = templateResources(body)
    .map((r) => r.type)
    .filter((type) => type !== "")
  return [...new Set(types)].sort()
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function jsonResources(body: string): TemplateResource[] {
  let parsed: unknown
  try {
    parsed = JSON.parse(body)
  } catch {
    return []
  }
  if (!isRecord(parsed) || !isRecord(parsed.Resources)) {
    return []
  }
  return Object.entries(parsed.Resources).map(([logicalId, resource]) => {
    const type = isRecord(resource) && typeof resource.Type === "string" ? resource.Type : ""
    return { logicalId, type }
  })
}

/** A top-level "Resources:" line, perhaps with a comment after it. */
const resourcesLine = /^Resources:\s*(#.*)?$/
/** A logical ID on a line of its own: "Queue:". */
const logicalIdLine = /^([A-Za-z0-9]+):\s*(#.*)?$/
/** A resource's Type line: "Type: AWS::SQS::Queue", maybe quoted. */
const typeLine = /^Type:\s*["']?([A-Za-z0-9:]+)/

function indentOf(line: string): number {
  return line.length - line.trimStart().length
}

function isBlankOrComment(line: string): boolean {
  const text = line.trim()
  return text === "" || text.startsWith("#")
}

function yamlResources(body: string): TemplateResource[] {
  const resources: TemplateResource[] = []
  let inResources = false
  // How deep the logical IDs sit, and how deep the current resource's own keys sit.
  let idIndent: number | undefined
  let keyIndent: number | undefined
  let current: TemplateResource | undefined
  for (const line of body.split(/\r?\n/)) {
    if (isBlankOrComment(line)) continue
    const indent = indentOf(line)
    const text = line.trim()
    if (indent === 0) {
      inResources = resourcesLine.test(text)
      idIndent = undefined
      current = undefined
      continue
    }
    if (!inResources) continue
    idIndent ??= indent
    if (indent === idIndent) {
      const match = logicalIdLine.exec(text)
      current = match ? { logicalId: match[1], type: "" } : undefined
      keyIndent = undefined
      if (current) resources.push(current)
      continue
    }
    if (!current || indent < idIndent) continue
    keyIndent ??= indent
    if (indent !== keyIndent) continue
    const type = typeLine.exec(text)
    if (type && current.type === "") {
      current.type = type[1]
    }
  }
  return resources
}
