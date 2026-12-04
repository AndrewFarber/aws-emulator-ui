import { PlusIcon, XIcon } from "lucide-react"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"

/** One key/value row. The id keeps React's rows stable while people edit. */
type Pair = { id: number; key: string; value: string }

/** How the value is typed: as plain text, or as key/value pairs stored as a JSON object. */
type Mode = "text" | "pairs"

/** A secret's value while it's being typed. */
export type ValueDraft = { mode: Mode; text: string; pairs: Pair[] }

let nextPairId = 0

function emptyPair(): Pair {
  nextPairId += 1
  return { id: nextPairId, key: "", value: "" }
}

/** A blank draft: plain text, with one empty pair ready if people switch. */
export function emptyDraft(): ValueDraft {
  return { mode: "text", text: "", pairs: [emptyPair()] }
}

/** The pairs that have a key; a row with no key is ignored. */
function filledPairs(draft: ValueDraft): Pair[] {
  return draft.pairs.filter((pair) => pair.key.trim() !== "")
}

/** The SecretString a draft stores: its text, or its pairs as a JSON object. */
export function draftValue(draft: ValueDraft): string {
  if (draft.mode === "text") return draft.text
  const entries = filledPairs(draft).map((pair) => [pair.key.trim(), pair.value])
  return JSON.stringify(Object.fromEntries(entries))
}

/** Why a draft can't be saved yet, or undefined when it can. */
export function draftProblem(draft: ValueDraft): string | undefined {
  if (draft.mode === "text") {
    return draft.text === "" ? "Enter a value." : undefined
  }
  const keys = filledPairs(draft).map((pair) => pair.key.trim())
  if (keys.length === 0) return "Add at least one key."
  const repeated = keys.find((key, i) => keys.indexOf(key) !== i)
  return repeated === undefined ? undefined : `The key "${repeated}" appears more than once.`
}

/** Edits a secret's value, as plain text or as key/value pairs. */
export function SecretValueField({
  id,
  draft,
  onChange,
}: {
  /** The textarea's id, for its label. */
  id: string
  draft: ValueDraft
  onChange: (draft: ValueDraft) => void
}) {
  const setPair = (pairId: number, change: Partial<Pair>) =>
    onChange({
      ...draft,
      pairs: draft.pairs.map((pair) => (pair.id === pairId ? { ...pair, ...change } : pair)),
    })
  const removePair = (pairId: number) =>
    onChange({ ...draft, pairs: draft.pairs.filter((pair) => pair.id !== pairId) })
  const addPair = () => onChange({ ...draft, pairs: [...draft.pairs, emptyPair()] })

  return (
    <Tabs value={draft.mode} onValueChange={(mode) => onChange({ ...draft, mode: mode as Mode })}>
      <TabsList aria-label="Value as">
        <TabsTrigger value="text">Plain text</TabsTrigger>
        <TabsTrigger value="pairs">Key/value pairs</TabsTrigger>
      </TabsList>
      <TabsContent value="text" className="pt-3">
        <Textarea
          id={id}
          aria-label="Secret value"
          spellCheck={false}
          className="min-h-24 font-mono text-xs"
          value={draft.text}
          onChange={(e) => onChange({ ...draft, text: e.target.value })}
        />
      </TabsContent>
      <TabsContent value="pairs" className="flex flex-col gap-2 pt-3">
        {draft.pairs.map((pair, i) => (
          <div key={pair.id} className="flex items-center gap-2">
            <Input
              aria-label={`Key ${i + 1}`}
              placeholder="Key"
              autoComplete="off"
              spellCheck={false}
              value={pair.key}
              onValueChange={(key) => setPair(pair.id, { key })}
            />
            <Input
              aria-label={`Value ${i + 1}`}
              placeholder="Value"
              autoComplete="off"
              spellCheck={false}
              className="font-mono"
              value={pair.value}
              onValueChange={(value) => setPair(pair.id, { value })}
            />
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label={`Remove pair ${i + 1}`}
              onClick={() => removePair(pair.id)}
            >
              <XIcon />
            </Button>
          </div>
        ))}
        <div>
          <Button type="button" variant="outline" size="sm" onClick={addPair}>
            <PlusIcon data-icon="inline-start" />
            Add pair
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">Stored as one JSON object of strings.</p>
      </TabsContent>
    </Tabs>
  )
}
