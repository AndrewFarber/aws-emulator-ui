import { PencilIcon, PlusIcon } from "lucide-react"
import { useState } from "react"
import {
  type ApiIntegration,
  type ApiRoute,
  type ApiRouteInput,
  apiDefaultRouteKey,
  apiRouteMethods,
} from "@/api/apigateway/client"
import { useCreateApiRoute, useUpdateApiRoute } from "@/api/apigateway/queries"
import type { RegionParams } from "@/api/types"
import { Button } from "@/components/ui/button"
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"
import { whereText } from "@/lib/region-choice"
import { integrationLabel } from "./labels"

/** The integration select's value for a route without one. */
const noIntegration = "none"

/** What the method select offers: each method, and the catch-all $default route. */
const methodChoices = [...apiRouteMethods, apiDefaultRouteKey]

/** A route key split into the method select's value and the path ("" for $default). */
function splitRouteKey(key: string): { method: string; path: string } {
  if (key === apiDefaultRouteKey) {
    return { method: apiDefaultRouteKey, path: "" }
  }
  const [method = "GET", path = "/"] = key.split(" ")
  return { method, path }
}

/** The route key for a method and path: "GET /hello", or "$default". A path gets its leading /. */
function joinRouteKey(method: string, path: string): string {
  if (method === apiDefaultRouteKey) {
    return apiDefaultRouteKey
  }
  const trimmed = path.trim()
  const withSlash = trimmed.startsWith("/") ? trimmed : `/${trimmed}`
  return `${method} ${withSlash}`
}

type Props = {
  where: RegionParams
  apiId: string
  integrations: ApiIntegration[]
  /** The route to edit; leave it out to create one. */
  route?: ApiRoute
}

/** Creates a route, or with route set, edits that one: its method, path and integration. */
export function RouteDialog(props: Props) {
  if (props.route) {
    return <EditRouteDialog {...props} route={props.route} />
  }
  return <CreateRouteDialog {...props} />
}

function CreateRouteDialog({ where, apiId, integrations }: Props) {
  const create = useCreateApiRoute(where, apiId)
  return (
    <RouteForm
      where={where}
      integrations={integrations}
      mutation={create}
      trigger={
        <DialogTrigger render={<Button variant="outline" size="sm" />}>
          <PlusIcon data-icon="inline-start" />
          Add route
        </DialogTrigger>
      }
      title="Add route"
      done={(key) => `Added route ${key}`}
    />
  )
}

function EditRouteDialog({ where, apiId, integrations, route }: Props & { route: ApiRoute }) {
  const update = useUpdateApiRoute(where, apiId, route.id)
  return (
    <RouteForm
      where={where}
      integrations={integrations}
      route={route}
      mutation={update}
      trigger={
        <DialogTrigger
          render={<Button variant="ghost" size="icon-sm" aria-label={`Edit route ${route.key}`} />}
        >
          <PencilIcon />
        </DialogTrigger>
      }
      title={`Edit route ${route.key}`}
      done={(key) => `Saved route ${key}`}
    />
  )
}

/** The part of a TanStack mutation the form uses. */
type RouteMutation = {
  mutateAsync: (route: ApiRouteInput) => Promise<unknown>
  isPending: boolean
  isError: boolean
  error: Error | null
  reset: () => void
}

function RouteForm({
  where,
  integrations,
  route,
  mutation,
  trigger,
  title,
  done,
}: {
  where: RegionParams
  integrations: ApiIntegration[]
  route?: ApiRoute
  mutation: RouteMutation
  trigger: React.ReactNode
  title: string
  done: (key: string) => string
}) {
  const initial = route ? splitRouteKey(route.key) : { method: "GET", path: "" }
  // A new route starts with the API's first integration, the one most often wanted.
  const firstIntegration = integrations[0]?.id ?? noIntegration
  const initialIntegration = route ? (route.integrationId ?? noIntegration) : firstIntegration
  const [open, setOpen] = useState(false)
  const [method, setMethod] = useState(initial.method)
  const [path, setPath] = useState(initial.path)
  const [integration, setIntegration] = useState(initialIntegration)

  // Each opening starts from the route as it is now, which an earlier save may have changed.
  function onOpenChange(next: boolean) {
    setOpen(next)
    if (next) {
      setMethod(initial.method)
      setPath(initial.path)
      setIntegration(initialIntegration)
      mutation.reset()
    }
  }

  const catchAll = method === apiDefaultRouteKey
  const key = joinRouteKey(method, path)
  const ready = catchAll || path.trim() !== ""

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const integrationId = integration === noIntegration ? undefined : integration
    try {
      await mutation.mutateAsync({ key, integrationId })
    } catch {
      return // shown under the form
    }
    toast.success(done(key))
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {trigger}
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription>
              In {whereText(where)} only; nothing reaches real AWS. A stage that deploys on its own
              serves the change at once; any other stage needs a deploy.
            </DialogDescription>
          </DialogHeader>
          <div className="flex items-end gap-2">
            <Field className="w-36 shrink-0">
              <FieldLabel>Method</FieldLabel>
              <Select value={method} onValueChange={(next) => setMethod(next ?? "GET")}>
                <SelectTrigger aria-label="Method" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {methodChoices.map((m) => (
                    <SelectItem key={m} value={m} label={m}>
                      {m}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
            {!catchAll && (
              <Field>
                <FieldLabel htmlFor="route-path">Path</FieldLabel>
                <Input
                  id="route-path"
                  autoFocus
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="/items/{id}"
                  value={path}
                  onValueChange={(next) => setPath(next)}
                />
              </Field>
            )}
          </div>
          <FieldDescription>
            {catchAll
              ? "$default matches every request no other route matches."
              : `Matches ${key}. {name} matches one path segment, {name+} the rest of the path.`}
          </FieldDescription>
          <Field>
            <FieldLabel>Integration</FieldLabel>
            <Select value={integration} onValueChange={(next) => setIntegration(next ?? "")}>
              <SelectTrigger aria-label="Integration" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={noIntegration} label="None">
                  None
                </SelectItem>
                {integrations.map((i) => (
                  <SelectItem key={i.id} value={i.id} label={integrationLabel(i)}>
                    {integrationLabel(i)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <FieldDescription>
              What answers the route's requests. Without one, its requests fail.
            </FieldDescription>
          </Field>
          {mutation.isError && <FieldError>{errorMessage(mutation.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={!ready || mutation.isPending}>
              {mutation.isPending ? "Saving…" : "Save route"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
