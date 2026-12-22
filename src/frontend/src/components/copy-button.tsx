import { CopyIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"

/**
 * An icon button that writes text to the clipboard (the app allows writing,
 * never reading), saying so in a toast. what names it: "S3 URI".
 */
export function CopyButton({ text, what }: { text: string; what: string }) {
  async function copy() {
    try {
      await navigator.clipboard.writeText(text)
    } catch (err) {
      toast.error("Couldn't copy to the clipboard", { description: errorMessage(err) })
      return
    }
    toast.success(`Copied the ${what}`)
  }
  return (
    <Button variant="ghost" size="icon-sm" aria-label={`Copy the ${what}`} onClick={copy}>
      <CopyIcon />
    </Button>
  )
}
