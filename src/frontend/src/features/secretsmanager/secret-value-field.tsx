import { DatabaseIcon, PlusIcon, XIcon } from "lucide-react"
import type { RegionParams } from "@/api/types"

import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { GeneratePasswordButton } from "./generate-password"
import {
  newPair,
  type Pair,
  type ValueDraft,
  type ValueMode,
  withDatabaseCredentials,
} from "./value-draft"

/**
 * Edits a secret's value, as plain text or as key/value pairs, with a
 * generated password for the whole text or any one field.
 */
export function SecretValueField({
  where,
  id,
  draft,
  onChange,
}: {
  where: RegionParams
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
  const addPair = () => onChange({ ...draft, pairs: [...draft.pairs, newPair()] })
  const addDatabaseCredentials = () =>
    onChange({ ...draft, pairs: withDatabaseCredentials(draft.pairs) })

  return (
    <Tabs
      value={draft.mode}
      onValueChange={(mode) => onChange({ ...draft, mode: mode as ValueMode })}
    >
      <TabsList aria-label="Value as">
        <TabsTrigger value="text">Plain text</TabsTrigger>
        <TabsTrigger value="pairs">Key/value pairs</TabsTrigger>
      </TabsList>
      <TabsContent value="text" className="flex flex-col gap-2 pt-3">
        <Textarea
          id={id}
          aria-label="Secret value"
          spellCheck={false}
          className="min-h-24 font-mono text-xs"
          value={draft.text}
          onChange={(e) => onChange({ ...draft, text: e.target.value })}
        />
        <div className="flex items-center gap-2 text-xs text-muted-foreground">
          <GeneratePasswordButton
            where={where}
            what="the value"
            onGenerated={(text) => onChange({ ...draft, text })}
          />
          <span>Generate a password as the whole value</span>
        </div>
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
            <GeneratePasswordButton
              where={where}
              what={pair.key.trim() ? `"${pair.key.trim()}"` : `value ${i + 1}`}
              onGenerated={(value) => setPair(pair.id, { value })}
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
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" size="sm" onClick={addPair}>
            <PlusIcon data-icon="inline-start" />
            Add pair
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={addDatabaseCredentials}>
            <DatabaseIcon data-icon="inline-start" />
            Database credentials
          </Button>
        </div>
        <p className="text-xs text-muted-foreground">
          Stored as one JSON object of strings. Database credentials adds username, password,
          engine, host, port and dbname, keeping what's typed.
        </p>
      </TabsContent>
    </Tabs>
  )
}
