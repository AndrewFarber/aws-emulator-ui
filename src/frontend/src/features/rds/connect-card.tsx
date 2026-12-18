import { useNavigate } from "@tanstack/react-router"
import { KeyRoundIcon } from "lucide-react"

import { type DbInstance, dbClientCommand, dbConnectionUri } from "@/api/rds/client"
import { Button } from "@/components/ui/button"

/**
 * How to reach a DB instance: a psql (or mysql) command line and a connection
 * URI for its endpoint, and where its password is. The emulator serves each
 * DB instance's engine wire on a local port, so these work from this machine.
 */
export function ConnectCard({ db }: { db: DbInstance }) {
  const navigate = useNavigate()
  const isPostgres = db.engine === "postgres"
  const clientName = isPostgres ? "psql" : "mysql"

  return (
    <section aria-labelledby="connect-title" className="flex flex-col gap-3">
      <h2 id="connect-title" className="font-heading font-medium">
        Connect
      </h2>
      <div className="flex flex-col gap-3 rounded-lg border p-3">
        {db.endpointHost ? (
          <>
            <section aria-labelledby="connect-command" className="flex flex-col gap-1">
              <h3 id="connect-command" className="text-sm font-medium">
                {clientName} command
              </h3>
              <pre className="overflow-auto rounded-md bg-muted/40 p-2 font-mono text-xs">
                {dbClientCommand(db)}
              </pre>
            </section>
            <section aria-labelledby="connect-uri" className="flex flex-col gap-1">
              <h3 id="connect-uri" className="text-sm font-medium">
                Connection URI
              </h3>
              <pre className="overflow-auto rounded-md bg-muted/40 p-2 font-mono text-xs">
                {dbConnectionUri(db)}
              </pre>
            </section>
          </>
        ) : (
          <p className="text-sm text-muted-foreground">
            The endpoint appears once RDS has created the database.
          </p>
        )}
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
