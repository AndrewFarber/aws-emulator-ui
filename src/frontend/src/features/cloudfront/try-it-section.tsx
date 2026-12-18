import {
  type DistributionDetails,
  distributionCurlExample,
  distributionUrls,
} from "@/api/cloudfront/client"
import { useInstanceChoice } from "@/components/instance-provider"

/** The paths to try: the root, and the default root object it fetches, when there is one. */
function pathsToTry(distribution: DistributionDetails): string[] {
  const paths = ["/"]
  if (distribution.defaultRootObject) {
    paths.push(`/${distribution.defaultRootObject}`)
  }
  return paths
}

/**
 * Where the instance serves the distribution, with a curl command per path.
 * The app itself sends nothing to the distribution: it reaches the instance
 * only through calls.
 */
export function TryItSection({ distribution }: { distribution: DistributionDetails }) {
  const { current } = useInstanceChoice()
  const urls = distributionUrls(distribution, current?.endpoint)
  const paths = pathsToTry(distribution)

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
      <ul className="flex flex-col gap-3">
        {urls.map((url) => (
          <li key={url} className="flex flex-col gap-1">
            <span className="font-mono text-xs break-all text-muted-foreground">{url}</span>
            <pre className="overflow-x-auto rounded-md bg-muted p-3 font-mono text-xs">
              {paths.map((path) => distributionCurlExample(url, path)).join("\n")}
            </pre>
          </li>
        ))}
      </ul>
    )
  }

  return (
    <section aria-labelledby="try-it-title" className="flex flex-col gap-3">
      <h2 id="try-it-title" className="font-heading font-medium">
        Try it with curl
      </h2>
      <p className="text-sm text-muted-foreground">
        The instance serves the distribution at its domain name, which is a port of its own, and
        under /_aws/cloudfront/ at the instance&apos;s endpoint. Run these in a terminal; the app
        doesn&apos;t send requests to the distribution itself. -k skips the certificate check, since
        curl doesn&apos;t trust the instance&apos;s certificate.
      </p>
      {body}
    </section>
  )
}
