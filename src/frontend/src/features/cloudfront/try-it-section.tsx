import { useId, useState } from "react"

import { type DistributionDetails, distributionUrls } from "@/api/cloudfront/client"
import { CopyButton } from "@/components/copy-button"
import { useInstanceChoice } from "@/components/instance-provider"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { behaviorFor, curlLine, normalizedPath } from "./paths"

/**
 * Where the instance serves the distribution: a path to try, the behavior
 * that serves it (as CloudFront picks one), and a curl line per address that
 * trusts the instance's CA. The app itself sends nothing to the distribution:
 * it reaches the instance only through calls.
 */
export function TryItSection({ distribution }: { distribution: DistributionDetails }) {
  const { current } = useInstanceChoice()
  const [typed, setTyped] = useState(
    distribution.defaultRootObject ? `/${distribution.defaultRootObject}` : "/",
  )
  const pathId = useId()
  const urls = distributionUrls(distribution, current?.endpoint)
  const caBundle = current?.runDir ? `${current.runDir}/ca.pem` : undefined
  const path = normalizedPath(typed)
  // The default behavior comes first and has no pattern; the others are tried in order.
  const patterned = distribution.behaviors.filter((b) => b.pathPattern !== undefined)
  const index = behaviorFor(
    patterned.map((b) => b.pathPattern ?? ""),
    path,
  )
  const behavior = index === undefined ? undefined : patterned[index]
  const fallback = distribution.behaviors.find((b) => b.pathPattern === undefined)
  const serving = behavior ?? fallback

  let body: React.ReactNode
  if (!distribution.enabled) {
    body = (
      <p className="text-sm text-muted-foreground">
        The distribution is disabled, so it serves nothing. Enable it to try it.
      </p>
    )
  } else if (urls.length === 0) {
    body = (
      <p className="text-sm text-muted-foreground">
        The instance doesn&apos;t serve this distribution at any address this machine can reach.
      </p>
    )
  } else {
    body = (
      <ul className="flex flex-col gap-2">
        {urls.map((url) => {
          const line = curlLine(url, path, caBundle)
          return (
            <li key={url} className="flex items-start gap-1">
              <pre className="flex-1 overflow-x-auto rounded-md bg-muted p-3 font-mono text-xs">
                {line}
              </pre>
              <CopyButton text={line} what={`curl line for ${url}`} />
            </li>
          )
        })}
      </ul>
    )
  }

  return (
    <section aria-labelledby="try-it-title" className="flex flex-col gap-3">
      <h2 id="try-it-title" className="font-heading font-medium">
        Try a path
      </h2>
      <Field className="max-w-md">
        <FieldLabel htmlFor={pathId}>Path</FieldLabel>
        <Input
          id={pathId}
          spellCheck={false}
          value={typed}
          onValueChange={(next) => setTyped(next)}
        />
        <FieldDescription role="status">
          {serving
            ? `Served by ${behavior ? `the ${behavior.pathPattern} behavior` : "the default behavior"}, from origin ${serving.targetOriginId}.`
            : "No behavior serves it."}
        </FieldDescription>
      </Field>
      <p className="text-sm text-muted-foreground">
        The instance serves the distribution at its domain name, a port of its own, and under
        /_aws/cloudfront/ at the instance&apos;s endpoint. Run these in a terminal: X-Cache says
        whether the instance answered from its cache.
      </p>
      {body}
    </section>
  )
}
