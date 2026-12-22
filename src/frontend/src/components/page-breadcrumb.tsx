import { Fragment } from "react"

import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb"
import { Button } from "@/components/ui/button"

/** One step of a trail: where it leads, or nothing for the page you're on. */
export interface Crumb {
  label: string
  /** Opens this step; leave it out on the last step, the current page. */
  onOpen?: () => void
}

/**
 * The trail at the top of every page, from the section down to the page.
 * Steps are Buttons, not links, so the agent bridge can follow them too.
 */
export function PageBreadcrumb({ crumbs }: { crumbs: Crumb[] }) {
  // Labels can repeat (folder a/ inside folder a/), so each step's key is
  // the trail up to it, which is unique.
  const steps = crumbs.map((crumb, i) => ({
    crumb,
    key: JSON.stringify(crumbs.slice(0, i + 1).map((c) => c.label)),
    first: i === 0,
  }))
  return (
    <Breadcrumb>
      <BreadcrumbList>
        {steps.map(({ crumb, key, first }) => (
          <Fragment key={key}>
            {!first && <BreadcrumbSeparator />}
            <BreadcrumbItem>
              {crumb.onOpen ? (
                <Button variant="link" size="xs" className="px-0" onClick={crumb.onOpen}>
                  {crumb.label}
                </Button>
              ) : (
                <BreadcrumbPage>{crumb.label}</BreadcrumbPage>
              )}
            </BreadcrumbItem>
          </Fragment>
        ))}
      </BreadcrumbList>
    </Breadcrumb>
  )
}
