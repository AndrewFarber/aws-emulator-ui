import type { CfFunctionRuntime } from "@/api/cloudfront-functions/client"

/** A viewer-request handler for cloudfront-js-2.0 that adds a header. */
const helloCode = `function handler(event) {
  const request = event.request
  request.headers["x-hello"] = { value: "from CloudFront Functions" }
  return request
}
`

/**
 * A viewer-request handler for cloudfront-js-2.0 that reads the key "greeting"
 * from the function's key value store and puts it in a header.
 */
const storeCode = `import cf from "cloudfront"

// The key value store associated with this function.
const kvs = cf.kvs()

async function handler(event) {
  const request = event.request
  let greeting = "no greeting yet"
  try {
    greeting = await kvs.get("greeting")
  } catch (err) {
    // get() throws when the key doesn't exist.
    console.log("No key greeting: " + err)
  }
  request.headers["x-greeting"] = { value: greeting }
  return request
}
`

/** The same header handler for cloudfront-js-1.0, which predates const and modules. */
const helloCodeV1 = `function handler(event) {
  var request = event.request
  request.headers["x-hello"] = { value: "from CloudFront Functions" }
  return request
}
`

/** The code a new function starts with, for its runtime and whether it has a store. */
export function starterCode(runtime: CfFunctionRuntime, withStore: boolean): string {
  if (runtime === "cloudfront-js-1.0") return helloCodeV1
  return withStore ? storeCode : helloCode
}

/** Whether code is one of the starters, so it can be swapped without losing a person's edits. */
export function isStarterCode(code: string): boolean {
  return [helloCode, storeCode, helloCodeV1].includes(code)
}
