import { useNavigate, useParams, useSearch } from "@tanstack/react-router"
import { FolderOpenIcon } from "lucide-react"

import { useHealthyInstance } from "@/components/instance-provider"
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb"
import { Button } from "@/components/ui/button"
import { groups, settings } from "./specs"
import { SettingView } from "./views"

/** A bucket's settings, grouped, with one shown at a time. */
export function SettingsPage() {
  const instance = useHealthyInstance()
  const { bucket } = useParams({ from: "/s3/$bucket/settings" })
  const { setting: chosen } = useSearch({ from: "/s3/$bucket/settings" })
  const navigate = useNavigate()
  const spec = settings.find((s) => s.id === chosen) ?? settings[0]
  const choose = (id: string) =>
    navigate({ to: "/s3/$bucket/settings", params: { bucket }, search: { setting: id } })

  return (
    <section className="flex flex-col gap-4" aria-labelledby="settings-title">
      <Breadcrumb>
        <BreadcrumbList>
          <BreadcrumbItem>
            <Button
              variant="link"
              size="xs"
              className="px-0"
              onClick={() => navigate({ to: "/s3" })}
            >
              Buckets
            </Button>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <Button
              variant="link"
              size="xs"
              className="px-0"
              onClick={() => navigate({ to: "/s3/$bucket", params: { bucket } })}
            >
              {bucket}
            </Button>
          </BreadcrumbItem>
          <BreadcrumbSeparator />
          <BreadcrumbItem>
            <BreadcrumbPage>Settings</BreadcrumbPage>
          </BreadcrumbItem>
        </BreadcrumbList>
      </Breadcrumb>

      <div className="flex items-center justify-between gap-4">
        <h1 id="settings-title" className="truncate font-heading text-lg font-medium">
          s3://{bucket} settings
        </h1>
        <Button
          variant="outline"
          onClick={() => navigate({ to: "/s3/$bucket", params: { bucket } })}
        >
          <FolderOpenIcon data-icon="inline-start" />
          Objects
        </Button>
      </div>

      <div className="grid gap-6 md:grid-cols-[14rem_1fr]">
        <nav aria-label="Settings" className="flex flex-col gap-3">
          {groups.map((group) => (
            <div key={group} className="flex flex-col gap-0.5">
              <h2 className="px-2 text-xs font-medium text-muted-foreground">{group}</h2>
              {settings
                .filter((s) => s.group === group)
                .map((s) => (
                  <Button
                    key={s.id}
                    variant={s.id === spec.id ? "secondary" : "ghost"}
                    size="sm"
                    className="justify-start"
                    aria-current={s.id === spec.id ? "page" : undefined}
                    onClick={() => choose(s.id)}
                  >
                    {s.title}
                  </Button>
                ))}
            </div>
          ))}
        </nav>
        {/* With no healthy instance, the alert above the page says why. */}
        {instance && <SettingView key={spec.id} instance={instance} bucket={bucket} spec={spec} />}
      </div>
    </section>
  )
}
