import { CheckIcon, XIcon } from "lucide-react"
import { useState } from "react"
import { parseHeaders } from "@/api/apigateway-rest/requests"
import type { Listener } from "@/api/elb/map"
import { useRules, useTargetGroups } from "@/api/elb/queries"
import { inPriorityOrder, routeRequest } from "@/api/elb/routing"
import { Badge } from "@/components/ui/badge"
import { Field, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Skeleton } from "@/components/ui/skeleton"
import { Textarea } from "@/components/ui/textarea"
import { ActionLabel } from "./action-label"

const methods = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]

/**
 * Which rule a request would match: each rule's conditions checked as an
 * Application Load Balancer checks them, in priority order, the first match
 * marked with what it does. Worked out here, without sending the request.
 */
export function RouteTesterTab({
  instance,
  listeners,
}: {
  instance: string
  listeners: Listener[]
}) {
  const [listenerArn, setListenerArn] = useState(listeners[0]?.arn)
  const [method, setMethod] = useState("GET")
  const [host, setHost] = useState("example.com")
  const [path, setPath] = useState("/")
  const [query, setQuery] = useState("")
  const [headers, setHeaders] = useState("")
  const [sourceIp, setSourceIp] = useState("127.0.0.1")
  const rules = useRules(instance, listenerArn ?? "")
  const groups = useTargetGroups(instance)

  if (listeners.length === 0)
    return <p className="text-sm text-muted-foreground">No listeners to test.</p>
  const ordered = rules.data ? inPriorityOrder(rules.data) : []
  const result = rules.data
    ? routeRequest(
        ordered.map((r) => ({ priority: r.priority, conditions: r.conditions })),
        {
          method,
          host: host.trim().replace(/:\d+$/, ""),
          path: path.trim() || "/",
          query: query.trim().replace(/^\?/, ""),
          headers: parseHeaders(headers),
          sourceIp: sourceIp.trim(),
        },
      )
    : undefined

  return (
    <div className="grid gap-6 lg:grid-cols-[22rem_1fr]">
      <form
        className="flex flex-col gap-3"
        aria-label="Request"
        onSubmit={(e) => e.preventDefault()}
      >
        <Field>
          <FieldLabel>Listener</FieldLabel>
          <Select
            value={listenerArn ?? null}
            onValueChange={(next) => setListenerArn((next as string) ?? undefined)}
          >
            <SelectTrigger aria-label="Listener" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {listeners.map((l) => (
                <SelectItem key={l.arn} value={l.arn} label={`${l.protocol} :${l.port}`}>
                  {l.protocol} :{l.port}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <div className="flex gap-2">
          <Field className="w-32">
            <FieldLabel>Method</FieldLabel>
            <Select value={method} onValueChange={(next) => setMethod((next as string) ?? "GET")}>
              <SelectTrigger aria-label="Method" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {methods.map((m) => (
                  <SelectItem key={m} value={m} label={m}>
                    {m}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field className="flex-1">
            <FieldLabel htmlFor="tester-host">Host</FieldLabel>
            <Input
              id="tester-host"
              spellCheck={false}
              value={host}
              onValueChange={(v) => setHost(v)}
            />
          </Field>
        </div>
        <Field>
          <FieldLabel htmlFor="tester-path">Path</FieldLabel>
          <Input
            id="tester-path"
            spellCheck={false}
            value={path}
            onValueChange={(v) => setPath(v)}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="tester-query">Query string</FieldLabel>
          <Input
            id="tester-query"
            spellCheck={false}
            placeholder="a=1&b=2"
            value={query}
            onValueChange={(v) => setQuery(v)}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="tester-headers">Headers</FieldLabel>
          <Textarea
            id="tester-headers"
            spellCheck={false}
            className="min-h-16 font-mono text-xs"
            placeholder="Name: value, one a line"
            value={headers}
            onChange={(e) => setHeaders(e.target.value)}
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="tester-ip">Source IP</FieldLabel>
          <Input
            id="tester-ip"
            spellCheck={false}
            value={sourceIp}
            onValueChange={(v) => setSourceIp(v)}
          />
        </Field>
      </form>
      {!result ? (
        <Skeleton className="h-40" />
      ) : (
        <ol aria-label="Rules, in the order they're checked" className="flex flex-col gap-2">
          {result.outcomes.map((o, i) => {
            const rule = ordered[i]
            const winner = i === result.winner
            const skipped = result.winner >= 0 && i > result.winner
            return (
              <li
                key={rule.arn}
                aria-current={winner ? "true" : undefined}
                className={`flex flex-col gap-1 rounded-lg border p-3 ${winner ? "border-primary" : ""} ${skipped ? "opacity-50" : ""}`}
              >
                <div className="flex flex-wrap items-center gap-2 text-sm">
                  <span className="font-medium tabular-nums">{o.priority}</span>
                  {winner && <Badge>Matches</Badge>}
                  {!o.matched && !skipped && <Badge variant="outline">No match</Badge>}
                  {skipped && <span className="text-muted-foreground">not reached</span>}
                </div>
                {o.conditions.length === 0 ? (
                  <p className="text-sm text-muted-foreground">anything else</p>
                ) : (
                  <ul className="flex flex-col gap-0.5 text-sm">
                    {o.conditions.map((c) => (
                      <li key={c.label} className="flex items-center gap-1">
                        {c.matched ? (
                          <CheckIcon aria-label="matches" className="size-4" />
                        ) : (
                          <XIcon
                            aria-label="doesn't match"
                            className="size-4 text-muted-foreground"
                          />
                        )}
                        {c.label}
                      </li>
                    ))}
                  </ul>
                )}
                {winner && (
                  <div className="text-sm">
                    <ActionLabel
                      instance={instance}
                      action={rule.action}
                      groups={groups.data ?? []}
                    />
                  </div>
                )}
              </li>
            )
          })}
        </ol>
      )}
    </div>
  )
}
