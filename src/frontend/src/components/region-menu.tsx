import { ChevronDownIcon, GlobeIcon } from "lucide-react"

import { useInstanceChoice } from "@/components/instance-provider"
import { Button } from "@/components/ui/button"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { defaultRegion, offeredRegions } from "@/lib/region-choice"

/**
 * The top bar's region dropdown, beside the instance's: the region the pages
 * call the current instance in (ontology rule 16), remembered for that
 * instance. Shown only while an instance answers.
 */
export function RegionMenu() {
  const { current, region, chooseRegion } = useInstanceChoice()
  if (!current?.healthy || region === undefined) {
    return null
  }
  const runFolderRegion = defaultRegion(current)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="outline"
            size="sm"
            aria-label={`Region: ${region}`}
            title="The region the pages call this instance in"
          />
        }
      >
        <GlobeIcon data-icon="inline-start" />
        {region}
        <ChevronDownIcon data-icon="inline-end" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-96 min-w-56">
        <DropdownMenuRadioGroup value={region} onValueChange={chooseRegion}>
          <DropdownMenuLabel>Region</DropdownMenuLabel>
          {offeredRegions(current).map((offered) => (
            <DropdownMenuRadioItem key={offered} value={offered} closeOnSelect>
              {offered}
              {offered === runFolderRegion && (
                <span className="ml-auto text-muted-foreground text-xs">run folder&apos;s</span>
              )}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
