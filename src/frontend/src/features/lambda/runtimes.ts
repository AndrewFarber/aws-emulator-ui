// The runtimes the inline editor offers, and the hello-world handler each starts with.
//
// AWS Emulator runs a .zip function's code inside its own process, with no
// Docker: Python on an embedded interpreter (RustPython) and Node.js on an
// embedded JavaScript engine (QuickJS). Other runtimes (Java, .NET, Ruby, a
// custom runtime) and container images can be created but not invoked.

/** The two languages the emulator runs. */
type Language = "python" | "node"

/** A runtime the inline editor offers. */
export type InlineRuntime = {
  id: string
  label: string
  language: Language
}

export const inlineRuntimes: InlineRuntime[] = [
  { id: "python3.13", label: "Python 3.13", language: "python" },
  { id: "python3.12", label: "Python 3.12", language: "python" },
  { id: "python3.11", label: "Python 3.11", language: "python" },
  { id: "nodejs22.x", label: "Node.js 22", language: "node" },
  { id: "nodejs20.x", label: "Node.js 20", language: "node" },
]

export const defaultRuntime = inlineRuntimes[0].id

/** The file extension of each language's handler file. Node's .mjs is an ES module. */
const extensions: Record<Language, string> = { python: ".py", node: ".mjs" }

/** The handler each language starts with: file (module) name, then function name. */
const defaultHandlers: Record<Language, string> = {
  python: "lambda_function.lambda_handler",
  node: "index.handler",
}

/** A handler that logs the event it gets and returns it, so a test shows the round trip. */
const templates: Record<Language, (fn: string) => string> = {
  python: (fn) => `import json


def ${fn}(event, context):
    print("Received event: " + json.dumps(event))
    return {"statusCode": 200, "body": event}
`,
  node: (fn) => `export const ${fn} = async (event) => {
  console.log("Received event:", JSON.stringify(event))
  return { statusCode: 200, body: event }
}
`,
}

/** The language a runtime ID belongs to, or undefined when the emulator can't run it. */
export function runtimeLanguage(runtime: string): Language | undefined {
  if (runtime.startsWith("python")) return "python"
  if (runtime.startsWith("nodejs")) return "node"
  return undefined
}

/** The handler a runtime starts with. */
export function defaultHandler(runtime: string): string {
  return defaultHandlers[runtimeLanguage(runtime) ?? "python"]
}

/** The hello-world code for a runtime, with the function name the handler names. */
export function templateCode(runtime: string, handler: string): string {
  const language = runtimeLanguage(runtime) ?? "python"
  return templates[language](handlerParts(handler).fn || "handler")
}

/** A handler's two parts: module ("lambda_function") and function ("lambda_handler"). */
function handlerParts(handler: string): { module: string; fn: string } {
  const dot = handler.lastIndexOf(".")
  if (dot < 0) return { module: handler, fn: "" }
  return { module: handler.slice(0, dot), fn: handler.slice(dot + 1) }
}

/**
 * The file the handler's module lives in, which is what the package holds:
 * lambda_function.lambda_handler on Python is lambda_function.py.
 */
export function handlerFileName(runtime: string, handler: string): string {
  const language = runtimeLanguage(runtime) ?? "python"
  return `${handlerParts(handler).module}${extensions[language]}`
}

/** Whether a handler names both a module and a function, as module.function. */
export function isValidHandler(handler: string): boolean {
  const { module, fn } = handlerParts(handler)
  return module !== "" && fn !== ""
}
