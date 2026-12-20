import { useId, useState } from "react"

import { EngineError } from "@/api/client"
import type { KmsKeyDetails } from "@/api/kms/client"
import {
  useKmsDecrypt,
  useKmsEncrypt,
  useKmsGenerateMac,
  useKmsSign,
  useKmsVerify,
  useKmsVerifyMac,
} from "@/api/kms/queries"
import { CopyButton } from "@/components/copy-button"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { Field, FieldLabel } from "@/components/ui/field"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { Textarea } from "@/components/ui/textarea"
import { errorMessage } from "@/lib/format"

/** What some of KMS's error codes mean here, where the message alone says little. */
const errorHints: Record<string, string> = {
  InvalidCiphertextException: "The ciphertext isn't one this key made, or it's damaged.",
  IncorrectKeyException: "The ciphertext was made with a different key.",
  DisabledException: "The key is disabled.",
  KMSInvalidStateException: "The key's state doesn't allow this.",
}

/**
 * Tries a key with the operations its usage allows: encrypt and decrypt,
 * sign and verify, or generate and verify a MAC. Text goes in as UTF-8.
 */
export function TryKey({ instance, details }: { instance: string; details: KmsKeyDetails }) {
  let body: React.ReactNode
  if (details.usage === "ENCRYPT_DECRYPT") {
    body = (
      <EncryptDecrypt
        instance={instance}
        keyId={details.id}
        algorithms={details.encryptionAlgorithms}
      />
    )
  } else if (details.usage === "SIGN_VERIFY") {
    body = (
      <SignVerify instance={instance} keyId={details.id} algorithms={details.signingAlgorithms} />
    )
  } else if (details.usage === "GENERATE_VERIFY_MAC") {
    body = (
      <GenerateVerifyMac
        instance={instance}
        keyId={details.id}
        algorithms={details.macAlgorithms}
      />
    )
  } else {
    body = (
      <p className="text-sm text-muted-foreground">
        Trying a {details.usage} key isn't offered here; call its operations from the catalog.
      </p>
    )
  }

  return (
    <section aria-labelledby="try-title" className="flex flex-col gap-3 rounded-lg border p-4">
      <h2 id="try-title" className="font-heading font-medium">
        Try it
      </h2>
      {body}
    </section>
  )
}

type TryProps = { instance: string; keyId: string; algorithms: string[] }

function EncryptDecrypt({ instance, keyId, algorithms }: TryProps) {
  const [algorithm, setAlgorithm] = useState(algorithms[0] ?? "")
  const [text, setText] = useState("")
  const [ciphertext, setCiphertext] = useState("")
  const encrypt = useKmsEncrypt(instance, keyId)
  const decrypt = useKmsDecrypt(instance, keyId)

  async function onEncrypt(e: React.FormEvent) {
    e.preventDefault()
    const result = await encrypt.mutateAsync({ text, algorithm }).catch(() => undefined)
    // Ready to decrypt again, to see the round trip.
    if (result) setCiphertext(result)
  }

  function onDecrypt(e: React.FormEvent) {
    e.preventDefault()
    decrypt.mutate({ ciphertext, algorithm })
  }

  return (
    <div className="flex flex-col gap-3">
      <AlgorithmField algorithms={algorithms} value={algorithm} onChange={setAlgorithm} />
      <Tabs defaultValue="encrypt">
        <TabsList aria-label="Operation">
          <TabsTrigger value="encrypt">Encrypt</TabsTrigger>
          <TabsTrigger value="decrypt">Decrypt</TabsTrigger>
        </TabsList>
        <TabsContent value="encrypt">
          <form onSubmit={onEncrypt} className="flex flex-col gap-3">
            <TextField label="Plaintext" value={text} onChange={setText} />
            <div>
              <Button type="submit" disabled={!text || encrypt.isPending}>
                {encrypt.isPending ? "Encrypting…" : "Encrypt"}
              </Button>
            </div>
            {encrypt.data && <Output label="Ciphertext (base64)" value={encrypt.data} />}
            {encrypt.isError && <CallError title="Couldn't encrypt" error={encrypt.error} />}
          </form>
        </TabsContent>
        <TabsContent value="decrypt">
          <form onSubmit={onDecrypt} className="flex flex-col gap-3">
            <TextField
              label="Ciphertext (base64)"
              mono
              value={ciphertext}
              onChange={setCiphertext}
            />
            <div>
              <Button type="submit" disabled={!ciphertext.trim() || decrypt.isPending}>
                {decrypt.isPending ? "Decrypting…" : "Decrypt"}
              </Button>
            </div>
            {decrypt.data?.text !== undefined && (
              <Output label="Plaintext" value={decrypt.data.text} />
            )}
            {decrypt.data && decrypt.data.text === undefined && (
              <Output label="Plaintext (not UTF-8 text, so base64)" value={decrypt.data.base64} />
            )}
            {decrypt.isError && <CallError title="Couldn't decrypt" error={decrypt.error} />}
          </form>
        </TabsContent>
      </Tabs>
    </div>
  )
}

function SignVerify({ instance, keyId, algorithms }: TryProps) {
  const [algorithm, setAlgorithm] = useState(algorithms[0] ?? "")
  const [text, setText] = useState("")
  const [signature, setSignature] = useState("")
  const sign = useKmsSign(instance, keyId)
  const verify = useKmsVerify(instance, keyId)

  async function onSign(e: React.FormEvent) {
    e.preventDefault()
    const result = await sign.mutateAsync({ text, algorithm }).catch(() => undefined)
    // Ready to verify, to see the round trip.
    if (result) setSignature(result)
  }

  function onVerify(e: React.FormEvent) {
    e.preventDefault()
    verify.mutate({ text, signature, algorithm })
  }

  // A new message makes the last verdict stale.
  function onTextChange(value: string) {
    setText(value)
    verify.reset()
  }

  return (
    <div className="flex flex-col gap-3">
      <AlgorithmField algorithms={algorithms} value={algorithm} onChange={setAlgorithm} />
      <TextField label="Message" value={text} onChange={onTextChange} />
      <Tabs defaultValue="sign">
        <TabsList aria-label="Operation">
          <TabsTrigger value="sign">Sign</TabsTrigger>
          <TabsTrigger value="verify">Verify</TabsTrigger>
        </TabsList>
        <TabsContent value="sign">
          <form onSubmit={onSign} className="flex flex-col gap-3">
            <div>
              <Button type="submit" disabled={!text || !algorithm || sign.isPending}>
                {sign.isPending ? "Signing…" : "Sign"}
              </Button>
            </div>
            {sign.data && <Output label="Signature (base64)" value={sign.data} />}
            {sign.isError && <CallError title="Couldn't sign" error={sign.error} />}
          </form>
        </TabsContent>
        <TabsContent value="verify">
          <form onSubmit={onVerify} className="flex flex-col gap-3">
            <TextField
              label="Signature (base64)"
              mono
              value={signature}
              onChange={(value) => {
                setSignature(value)
                verify.reset()
              }}
            />
            <div>
              <Button
                type="submit"
                disabled={!text || !signature.trim() || !algorithm || verify.isPending}
              >
                {verify.isPending ? "Verifying…" : "Verify"}
              </Button>
            </div>
            {verify.data !== undefined && <Validity valid={verify.data} what="The signature" />}
            {verify.isError && <CallError title="Couldn't verify" error={verify.error} />}
          </form>
        </TabsContent>
      </Tabs>
    </div>
  )
}

function GenerateVerifyMac({ instance, keyId, algorithms }: TryProps) {
  const [algorithm, setAlgorithm] = useState(algorithms[0] ?? "")
  const [text, setText] = useState("")
  const [mac, setMac] = useState("")
  const generate = useKmsGenerateMac(instance, keyId)
  const verify = useKmsVerifyMac(instance, keyId)

  async function onGenerate(e: React.FormEvent) {
    e.preventDefault()
    const result = await generate.mutateAsync({ text, algorithm }).catch(() => undefined)
    // Ready to verify, to see the round trip.
    if (result) setMac(result)
  }

  function onVerify(e: React.FormEvent) {
    e.preventDefault()
    verify.mutate({ text, mac, algorithm })
  }

  // A new message makes the last verdict stale.
  function onTextChange(value: string) {
    setText(value)
    verify.reset()
  }

  return (
    <div className="flex flex-col gap-3">
      <AlgorithmField algorithms={algorithms} value={algorithm} onChange={setAlgorithm} />
      <TextField label="Message" value={text} onChange={onTextChange} />
      <Tabs defaultValue="generate">
        <TabsList aria-label="Operation">
          <TabsTrigger value="generate">Generate MAC</TabsTrigger>
          <TabsTrigger value="verify">Verify MAC</TabsTrigger>
        </TabsList>
        <TabsContent value="generate">
          <form onSubmit={onGenerate} className="flex flex-col gap-3">
            <div>
              <Button type="submit" disabled={!text || !algorithm || generate.isPending}>
                {generate.isPending ? "Generating…" : "Generate MAC"}
              </Button>
            </div>
            {generate.data && <Output label="MAC (base64)" value={generate.data} />}
            {generate.isError && (
              <CallError title="Couldn't generate the MAC" error={generate.error} />
            )}
          </form>
        </TabsContent>
        <TabsContent value="verify">
          <form onSubmit={onVerify} className="flex flex-col gap-3">
            <TextField
              label="MAC (base64)"
              mono
              value={mac}
              onChange={(value) => {
                setMac(value)
                verify.reset()
              }}
            />
            <div>
              <Button
                type="submit"
                disabled={!text || !mac.trim() || !algorithm || verify.isPending}
              >
                {verify.isPending ? "Verifying…" : "Verify MAC"}
              </Button>
            </div>
            {verify.data !== undefined && <Validity valid={verify.data} what="The MAC" />}
            {verify.isError && <CallError title="Couldn't verify the MAC" error={verify.error} />}
          </form>
        </TabsContent>
      </Tabs>
    </div>
  )
}

/** The algorithm to use: a select when the key has several, otherwise just its name. */
function AlgorithmField({
  algorithms,
  value,
  onChange,
}: {
  algorithms: string[]
  value: string
  onChange: (algorithm: string) => void
}) {
  if (algorithms.length === 0) {
    return <p className="text-sm text-muted-foreground">The key lists no algorithms.</p>
  }
  if (algorithms.length === 1) {
    return (
      <p className="text-sm">
        <span className="text-muted-foreground">Algorithm </span>
        <span className="font-mono text-xs">{algorithms[0]}</span>
      </p>
    )
  }
  return (
    <Field className="max-w-sm">
      <FieldLabel>Algorithm</FieldLabel>
      <Select value={value} onValueChange={(next) => onChange((next as string | null) ?? value)}>
        <SelectTrigger aria-label="Algorithm" className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {algorithms.map((a) => (
            <SelectItem key={a} value={a} label={a}>
              {a}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </Field>
  )
}

function TextField({
  label,
  value,
  onChange,
  mono = false,
}: {
  label: string
  value: string
  onChange: (value: string) => void
  /** For base64, which reads better in a fixed-width font. */
  mono?: boolean
}) {
  const id = useId()
  return (
    <Field>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Textarea
        id={id}
        spellCheck={false}
        className={mono ? "min-h-20 font-mono text-xs" : "min-h-20"}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </Field>
  )
}

/** A call's result, selectable, with a copy button. Encrypt and decrypt shows them too. */
export function Output({ label, value }: { label: string; value: string }) {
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

function Validity({ valid, what }: { valid: boolean; what: string }) {
  return valid ? (
    <p className="flex items-center gap-2 text-sm">
      <Badge>Valid</Badge>
      {what} matches the message.
    </p>
  ) : (
    <p className="flex items-center gap-2 text-sm">
      <Badge variant="destructive">Invalid</Badge>
      {what} doesn't match the message, or was made with another key or algorithm.
    </p>
  )
}

/**
 * The error the instance answered with, its code, and what the code means
 * when it says little: by these hints, or those for trying a key.
 */
export function CallError({
  title,
  error,
  hints = errorHints,
}: {
  title: string
  error: unknown
  hints?: Record<string, string>
}) {
  const code = error instanceof EngineError ? error.code : undefined
  const hint = code ? hints[code] : undefined
  return (
    <Alert variant="destructive">
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription>
        {errorMessage(error)}
        {code && code !== errorMessage(error) && ` (${code})`}
        {hint && ` ${hint}`}
      </AlertDescription>
    </Alert>
  )
}
