import { useNavigate } from "@tanstack/react-router"
import { useState } from "react"
import { EngineError, textToBase64 } from "@/api/client"
import type { Decrypted } from "@/api/kms/client"
import {
  useKmsDecryptAny,
  useKmsEncryptBase64,
  useKmsGenerateDataKey,
  useKmsGenerateRandom,
  useKmsKeys,
} from "@/api/kms/queries"
import { CopyButton } from "@/components/copy-button"
import { useHealthyInstance } from "@/components/instance-provider"
import { PageBreadcrumb } from "@/components/page-breadcrumb"
import { type Pair, pairsProblem, pairsRecord } from "@/components/pairs"
import { PairsEditor } from "@/components/pairs-editor"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldError, FieldLabel } from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Switch } from "@/components/ui/switch"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { errorMessage } from "@/lib/format"
import { isBase64 } from "./kms-data"

/** What some of KMS's error codes mean here, where the message alone says little. */
const errorHints: Record<string, string> = {
  InvalidCiphertextException:
    "The ciphertext is damaged, or its encryption context differs: the same pairs must be given again.",
  IncorrectKeyException: "The ciphertext was made with a different key.",
  DisabledException: "The key that made it is disabled.",
  KMSInvalidStateException: "The key's state doesn't allow this, such as pending deletion.",
  NotFoundException: "No key on this instance made it.",
}

/**
 * Encrypt and decrypt without starting from a key: decrypt any ciphertext
 * (KMS finds its key), encrypt with a chosen key, make a data key, or random
 * bytes. Each with an optional encryption context.
 */
export function CryptoPage() {
  const instance = useHealthyInstance()
  return (
    <section className="flex flex-col gap-4" aria-labelledby="crypto-title">
      <PageBreadcrumb crumbs={[{ label: "KMS" }, { label: "Encrypt and decrypt" }]} />
      <h1 id="crypto-title" className="font-heading text-lg font-medium">
        Encrypt and decrypt
      </h1>
      <p className="text-sm text-muted-foreground">
        For ciphertext your code made or will read. Decrypt finds the key from the ciphertext
        itself, for symmetric keys.
      </p>
      {instance && (
        <Tabs defaultValue="decrypt">
          <TabsList aria-label="Operation">
            <TabsTrigger value="decrypt">Decrypt</TabsTrigger>
            <TabsTrigger value="encrypt">Encrypt</TabsTrigger>
            <TabsTrigger value="data-key">Data key</TabsTrigger>
            <TabsTrigger value="random">Random</TabsTrigger>
          </TabsList>
          <TabsContent value="decrypt" className="pt-3">
            <DecryptAny instance={instance} />
          </TabsContent>
          <TabsContent value="encrypt" className="pt-3">
            <EncryptWithKey instance={instance} />
          </TabsContent>
          <TabsContent value="data-key" className="pt-3">
            <DataKey instance={instance} />
          </TabsContent>
          <TabsContent value="random" className="pt-3">
            <Random instance={instance} />
          </TabsContent>
        </Tabs>
      )}
    </section>
  )
}

/** Key/value rows for an encryption context, with why they can't be sent. */
function ContextField({ pairs, onChange }: { pairs: Pair[]; onChange: (pairs: Pair[]) => void }) {
  const problem = pairs.length > 0 ? pairsProblem(pairs) : undefined
  return (
    <Field>
      <FieldLabel>Encryption context (optional)</FieldLabel>
      <PairsEditor pairs={pairs} onChange={onChange} what="pair" />
      <FieldDescription>
        {problem ?? "Pairs bound to the ciphertext: decrypting needs the same ones again."}
      </FieldDescription>
    </Field>
  )
}

/** The context to send: none when there are no pairs. */
function contextOf(pairs: Pair[]): Record<string, string> | undefined {
  return pairs.length > 0 ? pairsRecord(pairs) : undefined
}

function DecryptAny({ instance }: { instance: string }) {
  const [ciphertext, setCiphertext] = useState("")
  const [context, setContext] = useState<Pair[]>([])
  const decrypt = useKmsDecryptAny(instance)
  const problem = ciphertext.trim() && !isBase64(ciphertext) ? "Not base64." : undefined
  const ready =
    ciphertext.trim() !== "" && !problem && !(context.length > 0 && pairsProblem(context))

  function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    decrypt.mutate({ ciphertext, context: contextOf(context) })
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3">
      <Field data-invalid={problem ? true : undefined}>
        <FieldLabel htmlFor="decrypt-any-ciphertext">Ciphertext (base64)</FieldLabel>
        <Textarea
          id="decrypt-any-ciphertext"
          spellCheck={false}
          className="min-h-20 font-mono text-xs"
          value={ciphertext}
          onChange={(e) => setCiphertext(e.target.value)}
          aria-invalid={problem ? true : undefined}
        />
        {problem && <FieldError>{problem}</FieldError>}
      </Field>
      <ContextField pairs={context} onChange={setContext} />
      <div>
        <Button type="submit" disabled={!ready || decrypt.isPending}>
          {decrypt.isPending ? "Decrypting…" : "Decrypt"}
        </Button>
      </div>
      {decrypt.data && <DecryptedView instance={instance} decrypted={decrypt.data} />}
      {decrypt.isError && <CallError title="Couldn't decrypt" error={decrypt.error} />}
    </form>
  )
}

/** The key that made the ciphertext (a link), and the plaintext in the forms it reads best. */
function DecryptedView({ decrypted }: { instance: string; decrypted: Decrypted }) {
  const navigate = useNavigate()
  const keyId = decrypted.keyId.slice(decrypted.keyId.lastIndexOf("/") + 1)
  const { text, base64 } = decrypted.plaintext
  let json: string | undefined
  if (text !== undefined) {
    try {
      const parsed: unknown = JSON.parse(text)
      if (typeof parsed === "object" && parsed !== null) json = JSON.stringify(parsed, null, 2)
    } catch {
      json = undefined
    }
  }
  return (
    <section aria-label="Decrypted" className="flex flex-col gap-3 border-t pt-3">
      <p className="text-sm">
        Made with key{" "}
        <Button
          type="button"
          variant="link"
          className="h-auto px-0 font-mono text-xs"
          onClick={() => navigate({ to: "/kms/keys/$key", params: { key: keyId } })}
        >
          {keyId}
        </Button>
      </p>
      {json !== undefined && <Output label="Plaintext (JSON, formatted)" value={json} />}
      {json === undefined && text !== undefined && <Output label="Plaintext" value={text} />}
      <Output label="Plaintext (base64)" value={base64} />
    </section>
  )
}

/** The instance's keys that can encrypt, by alias or ID. */
function useEncryptingKeys(instance: string) {
  const keys = useKmsKeys(instance)
  const usable = (keys.data ?? []).filter(
    (k) => k.usage === "ENCRYPT_DECRYPT" && k.state === "Enabled" && k.spec === "SYMMETRIC_DEFAULT",
  )
  return { keys, usable }
}

function KeySelect({
  instance,
  value,
  onChange,
}: {
  instance: string
  value: string
  onChange: (key: string) => void
}) {
  const { keys, usable } = useEncryptingKeys(instance)
  return (
    <Field className="max-w-md">
      <FieldLabel>Key</FieldLabel>
      <Select
        value={value || null}
        placeholder="Choose a symmetric key"
        onValueChange={(next) => onChange((next as string | null) ?? "")}
      >
        <SelectTrigger aria-label="Key" className="w-full" disabled={usable.length === 0}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {usable.map((k) => (
            <SelectItem key={k.id} value={k.id} label={k.aliases[0] ?? k.id}>
              {k.aliases[0] ?? k.id}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
      {keys.isSuccess && usable.length === 0 && (
        <FieldDescription>No enabled symmetric key yet: create one on Keys.</FieldDescription>
      )}
      {keys.isError && <FieldError>{errorMessage(keys.error)}</FieldError>}
    </Field>
  )
}

function EncryptWithKey({ instance }: { instance: string }) {
  const [key, setKey] = useState("")
  const [plaintext, setPlaintext] = useState("")
  const [asBase64, setAsBase64] = useState(false)
  const [context, setContext] = useState<Pair[]>([])
  const encrypt = useKmsEncryptBase64(instance)
  const problem = asBase64 && plaintext.trim() && !isBase64(plaintext) ? "Not base64." : undefined
  const ready =
    key !== "" && plaintext !== "" && !problem && !(context.length > 0 && pairsProblem(context))

  function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    encrypt.mutate({
      key,
      plaintext: asBase64 ? plaintext : textToBase64(plaintext),
      context: contextOf(context),
    })
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3">
      <KeySelect instance={instance} value={key} onChange={setKey} />
      <Field data-invalid={problem ? true : undefined}>
        <FieldLabel htmlFor="encrypt-plaintext">Plaintext</FieldLabel>
        <Textarea
          id="encrypt-plaintext"
          spellCheck={false}
          className="min-h-20 font-mono text-xs"
          value={plaintext}
          onChange={(e) => setPlaintext(e.target.value)}
          aria-invalid={problem ? true : undefined}
        />
        {problem && <FieldError>{problem}</FieldError>}
      </Field>
      <div className="flex items-center gap-3 text-sm">
        <Switch aria-label="Plaintext is base64" checked={asBase64} onCheckedChange={setAsBase64} />
        <span>The plaintext is base64 (bytes), not text</span>
      </div>
      <ContextField pairs={context} onChange={setContext} />
      <div>
        <Button type="submit" disabled={!ready || encrypt.isPending}>
          {encrypt.isPending ? "Encrypting…" : "Encrypt"}
        </Button>
      </div>
      {encrypt.data && <Output label="Ciphertext (base64)" value={encrypt.data} />}
      {encrypt.isError && <CallError title="Couldn't encrypt" error={encrypt.error} />}
    </form>
  )
}

function DataKey({ instance }: { instance: string }) {
  const [key, setKey] = useState("")
  const [context, setContext] = useState<Pair[]>([])
  const generate = useKmsGenerateDataKey(instance)
  const decrypt = useKmsDecryptAny(instance)

  function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    decrypt.reset()
    generate.mutate({ key, context: contextOf(context) })
  }

  const matches =
    decrypt.data && generate.data && decrypt.data.plaintext.base64 === generate.data.plaintext

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3">
      <p className="text-sm text-muted-foreground">
        A 256-bit key for envelope encryption: use the plaintext to encrypt data locally, keep only
        the encrypted copy, and ask KMS to decrypt that copy when needed.
      </p>
      <KeySelect instance={instance} value={key} onChange={setKey} />
      <ContextField pairs={context} onChange={setContext} />
      <div>
        <Button type="submit" disabled={key === "" || generate.isPending}>
          {generate.isPending ? "Generating…" : "Generate data key"}
        </Button>
      </div>
      {generate.data && (
        <section aria-label="Data key" className="flex flex-col gap-3 border-t pt-3">
          <Output label="Plaintext data key (base64)" value={generate.data.plaintext} />
          <Output label="Encrypted data key (base64)" value={generate.data.ciphertext} />
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={decrypt.isPending}
              onClick={() =>
                generate.data &&
                decrypt.mutate({
                  ciphertext: generate.data.ciphertext,
                  context: contextOf(context),
                })
              }
            >
              Decrypt the encrypted copy
            </Button>
            {matches && <span className="text-sm">It decrypts to the same key.</span>}
          </div>
          {decrypt.isError && <CallError title="Couldn't decrypt" error={decrypt.error} />}
        </section>
      )}
      {generate.isError && (
        <CallError title="Couldn't generate a data key" error={generate.error} />
      )}
    </form>
  )
}

function Random({ instance }: { instance: string }) {
  const [bytes, setBytes] = useState("32")
  const random = useKmsGenerateRandom(instance)
  const count = Number(bytes)
  const valid = Number.isInteger(count) && count >= 1 && count <= 1024

  function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    random.mutate(count)
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-3">
      <Field className="max-w-48" data-invalid={valid ? undefined : true}>
        <FieldLabel htmlFor="random-bytes">Bytes</FieldLabel>
        <Input
          id="random-bytes"
          type="number"
          min={1}
          max={1024}
          value={bytes}
          onValueChange={(next) => setBytes(next)}
          aria-invalid={valid ? undefined : true}
        />
        <FieldDescription>1 to 1024.</FieldDescription>
      </Field>
      <div>
        <Button type="submit" disabled={!valid || random.isPending}>
          {random.isPending ? "Generating…" : "Generate"}
        </Button>
      </div>
      {random.data && <Output label="Random bytes (base64)" value={random.data} />}
      {random.isError && <CallError title="Couldn't generate random bytes" error={random.error} />}
    </form>
  )
}

/** A result, selectable, with a copy button. */
function Output({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center gap-1">
        <span className="text-sm text-muted-foreground">{label}</span>
        <CopyButton text={value} what={label.toLowerCase()} />
      </div>
      <pre className="max-h-64 overflow-auto rounded-md bg-muted/40 p-2 font-mono text-xs break-all whitespace-pre-wrap">
        {value}
      </pre>
    </div>
  )
}

/** A failed call, with what its error code means here. */
function CallError({ title, error }: { title: string; error: Error }) {
  const hint = error instanceof EngineError && error.code ? errorHints[error.code] : undefined
  return (
    <Alert variant="destructive">
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription>
        {errorMessage(error)}
        {hint && <p>{hint}</p>}
      </AlertDescription>
    </Alert>
  )
}
