import { useNavigate } from "@tanstack/react-router"
import { EyeIcon, EyeOffIcon, KeyRoundIcon } from "lucide-react"
import { useState } from "react"
import { type DbInstance, dbClientCommand } from "@/api/rds/client"
import { secretsManager } from "@/api/secretsmanager/client"
import type { RegionParams } from "@/api/types"
import { CopyButton } from "@/components/copy-button"
import { Button } from "@/components/ui/button"
import { toast } from "@/components/ui/toast"
import { errorMessage } from "@/lib/format"
import { envLines, passwordFromSecret, uriWithPassword } from "./connect"

/**
 * How to reach a DB instance, ready to paste: the client command, the
 * connection URI and an environment block, each with copy. When RDS manages
 * the password, Reveal reads it from its secret and fills it in; it lives in
 * this card's state only, and Hide forgets it. The emulator serves each DB
 * instance's engine wire on a local port, so these work from this machine.
 */
export function ConnectCard({ where, db }: { where: RegionParams; db: DbInstance }) {
  const navigate = useNavigate()
  const [password, setPassword] = useState<string>()
  const [revealing, setRevealing] = useState(false)
  const isPostgres = db.engine === "postgres"
  const clientName = isPostgres ? "psql" : "mysql"

  async function reveal() {
    if (!db.masterSecretArn) return
    setRevealing(true)
    try {
      const value = await secretsManager.getValue(where, db.masterSecretArn)
      const found = passwordFromSecret(value.text)
      if (found === undefined) throw new Error("The secret holds no password field")
      setPassword(found)
    } catch (err) {
      toast.error("Couldn't read the password", { description: errorMessage(err) })
    } finally {
      setRevealing(false)
    }
  }

  const blocks = db.endpointHost
    ? [
        { id: "connect-command", title: `${clientName} command`, text: dbClientCommand(db) },
        { id: "connect-uri", title: "Connection URI", text: uriWithPassword(db, password) },
        { id: "connect-env", title: "Environment", text: envLines(db, password) },
      ]
    : []

  return (
    <section aria-labelledby="connect-title" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="connect-title" className="font-heading font-medium">
          Connect
        </h2>
        {db.masterSecretArn &&
          (password === undefined ? (
            <Button variant="outline" size="sm" disabled={revealing} onClick={() => void reveal()}>
              <EyeIcon data-icon="inline-start" />
              {revealing ? "Reading…" : "Fill in the password"}
            </Button>
          ) : (
            <Button variant="outline" size="sm" onClick={() => setPassword(undefined)}>
              <EyeOffIcon data-icon="inline-start" />
              Hide the password
            </Button>
          ))}
      </div>
      <div className="flex flex-col gap-3 rounded-lg border p-3">
        {blocks.length === 0 && (
          <p className="text-sm text-muted-foreground">
            The endpoint appears once RDS has created the database.
          </p>
        )}
        {blocks.map((block) => (
          <section key={block.id} aria-labelledby={block.id} className="flex flex-col gap-1">
            <div className="flex items-center gap-1">
              <h3 id={block.id} className="text-sm font-medium">
                {block.title}
              </h3>
              <CopyButton text={block.text} what={block.title.toLowerCase()} />
            </div>
            <pre className="overflow-auto rounded-md bg-muted/40 p-2 font-mono text-xs">
              {block.text}
            </pre>
          </section>
        ))}
        {db.masterSecretArn ? (
          <div className="flex flex-col items-start gap-2 text-sm">
            <p className="min-w-0 break-all">
              The password is in Secrets Manager secret{" "}
              <span className="font-mono text-xs">{db.masterSecretArn}</span>.
            </p>
            <Button
              variant="outline"
              size="sm"
              onClick={() =>
                navigate({
                  to: "/secretsmanager/$secret",
                  params: { secret: db.masterSecretArn ?? "" },
                })
              }
            >
              <KeyRoundIcon data-icon="inline-start" />
              Open the master password secret
            </Button>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            Use the master password set when the database was created; RDS doesn&apos;t show it
            again.
          </p>
        )}
        <p className="text-xs text-muted-foreground">
          The emulator answers on this endpoint itself, speaking the{" "}
          {isPostgres ? "PostgreSQL" : "MySQL"} protocol over TLS with its own certificate
          {isPostgres ? " (sslmode=require encrypts without checking it)" : ""}. It runs your SQL
          against an emulated engine, not a real server, so not every statement behaves the same.
        </p>
      </div>
    </section>
  )
}
