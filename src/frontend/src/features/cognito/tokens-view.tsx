import { EyeIcon, EyeOffIcon, LogOutIcon } from "lucide-react"
import { useState } from "react"

import type { SignInTokens } from "@/api/cognito/client"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table"
import { claimText, decodeJwt, formatClaimTime, timeClaims } from "./jwt"

/** The tokens of a sign-in: each hidden until revealed, and the JWTs decoded. */
export function TokensView({ tokens, onSignOut }: { tokens: SignInTokens; onSignOut: () => void }) {
  return (
    <section aria-labelledby="tokens-title" className="flex flex-col gap-4 rounded-lg border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="tokens-title" className="font-heading font-medium">
          Signed in
        </h2>
        <Button variant="outline" size="sm" onClick={onSignOut}>
          <LogOutIcon data-icon="inline-start" />
          Forget tokens
        </Button>
      </div>
      <p className="text-sm text-muted-foreground">
        Decoded here, in the app; signatures aren't verified. The tokens stay on this page only.
      </p>
      <Token label="ID token" token={tokens.idToken} decode />
      <Token label="Access token" token={tokens.accessToken} decode />
      {tokens.refreshToken && (
        <Token label="Refresh token" token={tokens.refreshToken} decode={false} />
      )}
    </section>
  )
}

/** One token: hidden until revealed; a JWT's header and claims shown decoded. */
function Token({ label, token, decode }: { label: string; token: string; decode: boolean }) {
  const [revealed, setRevealed] = useState(false)
  const decoded = decode ? decodeJwt(token) : undefined
  const exp = decoded?.claims.exp

  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-medium">{label}</h3>
        {typeof exp === "number" && <Badge variant="outline">Expires {formatClaimTime(exp)}</Badge>}
        <Button
          variant="ghost"
          size="sm"
          aria-label={`${revealed ? "Hide" : "Reveal"} ${label}`}
          onClick={() => setRevealed(!revealed)}
        >
          {revealed ? (
            <EyeOffIcon data-icon="inline-start" />
          ) : (
            <EyeIcon data-icon="inline-start" />
          )}
          {revealed ? "Hide" : "Reveal"}
        </Button>
      </div>
      {revealed ? (
        <pre className="max-h-32 overflow-auto rounded-md bg-muted/40 p-2 font-mono text-xs break-all whitespace-pre-wrap">
          {token}
        </pre>
      ) : (
        <p className="text-xs text-muted-foreground">
          Hidden ({token.length} characters).
          {!decode && " Cognito encrypts refresh tokens, so there's nothing to decode."}
        </p>
      )}
      {decoded && (
        <div className="grid gap-3 md:grid-cols-[1fr_2fr]">
          <Claims title={`${label} header`} values={decoded.header} />
          <Claims title={`${label} claims`} values={decoded.claims} />
        </div>
      )}
    </div>
  )
}

/** A JWT part's names and values; times also as local time. */
function Claims({ title, values }: { title: string; values: Record<string, unknown> }) {
  return (
    <Table aria-label={title}>
      <TableHeader>
        <TableRow>
          <TableHead>{title.endsWith("header") ? "Header" : "Claim"}</TableHead>
          <TableHead>Value</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {Object.entries(values).map(([name, value]) => (
          <TableRow key={name}>
            <TableCell className="font-mono text-xs">{name}</TableCell>
            <TableCell className="font-mono text-xs break-all whitespace-normal">
              {claimText(value)}
              {timeClaims.has(name) && typeof value === "number" && (
                <span className="text-muted-foreground"> ({formatClaimTime(value)})</span>
              )}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}
