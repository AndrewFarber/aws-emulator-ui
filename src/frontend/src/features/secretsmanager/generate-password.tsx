import { WandSparklesIcon } from "lucide-react"
import { useId, useState } from "react"
import type { PasswordOptions } from "@/api/secretsmanager/client"
import { useRandomPassword } from "@/api/secretsmanager/queries"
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
import { Switch } from "@/components/ui/switch"
import { errorMessage } from "@/lib/format"
import { whereText } from "@/lib/region-choice"
import { passwordOptionsProblem } from "./password-options"

/** The switches, by what each one turns on. */
const switches = [
  { key: "numbers", label: "Numbers" },
  { key: "punctuation", label: "Punctuation" },
  { key: "uppercase", label: "Uppercase letters" },
  { key: "lowercase", label: "Lowercase letters" },
  { key: "includeSpace", label: "Spaces" },
  { key: "requireEachIncludedType", label: "At least one of each kind" },
] as const

type SwitchKey = (typeof switches)[number]["key"]

/** GetRandomPassword's defaults: 32 characters of every kind but spaces, one of each at least. */
const defaultSwitches: Record<SwitchKey, boolean> = {
  numbers: true,
  punctuation: true,
  uppercase: true,
  lowercase: true,
  includeSpace: false,
  requireEachIncludedType: true,
}

/**
 * Generates a password with Secrets Manager (GetRandomPassword) and hands it
 * to onGenerated, for one field or the whole value. what names where it goes.
 */
export function GeneratePasswordButton({
  where,
  what,
  onGenerated,
}: {
  where: RegionParams
  what: string
  onGenerated: (password: string) => void
}) {
  const id = useId()
  const [open, setOpen] = useState(false)
  // Kept between openings, so the same rules make the next password too.
  const [length, setLength] = useState("32")
  const [excludeCharacters, setExcludeCharacters] = useState("")
  const [on, setOn] = useState(defaultSwitches)
  const generate = useRandomPassword(where)

  function onOpenChange(next: boolean) {
    setOpen(next)
    if (!next) generate.reset()
  }

  const options: PasswordOptions = {
    length: Number(length),
    excludeCharacters,
    excludeNumbers: !on.numbers,
    excludePunctuation: !on.punctuation,
    excludeUppercase: !on.uppercase,
    excludeLowercase: !on.lowercase,
    includeSpace: on.includeSpace,
    requireEachIncludedType: on.requireEachIncludedType,
  }
  const problem = passwordOptionsProblem(options)

  async function submit(e: React.FormEvent) {
    // React bubbles this submit to the editor's own form (its parent in React's
    // tree, though not in the page): keep that one from submitting.
    e.preventDefault()
    e.stopPropagation()
    let password: string
    try {
      password = await generate.mutateAsync(options)
    } catch {
      return // shown under the form
    }
    onGenerated(password)
    onOpenChange(false)
  }

  return (
    // Rendered under body: in place it would sit inside the editor's form, and a
    // form nested in a form submits natively (blocked by the CSP) instead.
    <Dialog open={open} onOpenChange={onOpenChange} container={document.body}>
      <DialogTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            aria-label={`Generate a password for ${what}`}
            title="Generate password"
          />
        }
      >
        <WandSparklesIcon />
      </DialogTrigger>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>Generate password</DialogTitle>
            <DialogDescription>
              Made by GetRandomPassword in {whereText(where)}; it goes into {what}, and nothing is
              stored until you save.
            </DialogDescription>
          </DialogHeader>
          <Field>
            <FieldLabel htmlFor={`${id}-length`}>Length</FieldLabel>
            <Input
              id={`${id}-length`}
              type="number"
              min={1}
              max={4096}
              className="w-24"
              value={length}
              onValueChange={(value) => setLength(value)}
            />
          </Field>
          <Field>
            <FieldLabel htmlFor={`${id}-exclude`}>Leave out these characters (optional)</FieldLabel>
            <Input
              id={`${id}-exclude`}
              autoComplete="off"
              spellCheck={false}
              className="font-mono"
              value={excludeCharacters}
              onValueChange={(value) => setExcludeCharacters(value)}
            />
            <FieldDescription>
              Such as <span className="font-mono">{"\"'\\@/"}</span>, for a password a shell or a
              URL takes as is.
            </FieldDescription>
          </Field>
          <div className="grid gap-2 text-sm sm:grid-cols-2">
            {switches.map((s) => (
              <span key={s.key} className="flex items-center gap-3">
                <Switch
                  aria-label={s.label}
                  checked={on[s.key]}
                  onCheckedChange={(checked) => setOn({ ...on, [s.key]: checked })}
                />
                <span>{s.label}</span>
              </span>
            ))}
          </div>
          {problem && <FieldError>{problem}</FieldError>}
          {generate.isError && <FieldError>{errorMessage(generate.error)}</FieldError>}
          <DialogFooter>
            <Button type="submit" disabled={problem !== undefined || generate.isPending}>
              {generate.isPending ? "Generating…" : "Generate"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
