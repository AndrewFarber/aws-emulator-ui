// Run task's command override. Plain functions, no React, so `just test-frontend`
// tests them under plain Node.

/** A command typed one argument a line, as ECS takes it; blank lines at the end don't count. */
export function commandArgs(text: string): string[] {
  const lines = text.split("\n")
  while (lines.length > 0 && lines[lines.length - 1].trim() === "") lines.pop()
  return lines
}

/** The task definitions page's search: a family, and one of its revisions ("web:3"). */
export type DefinitionsSearch = { family?: string; revision?: string }

/** The router's check of the task definitions page's search. */
export function definitionsSearch(search: Record<string, unknown>): DefinitionsSearch {
  const text = (v: unknown) => (typeof v === "string" && v !== "" ? v : undefined)
  const family = text(search.family)
  const revision = text(search.revision)
  return { ...(family && { family }), ...(family && revision && { revision }) }
}

/**
 * A task definition to start from: one Fargate container that prints a line
 * and exits. No awslogs: on Fargate that needs an execution role.
 */
export const starterTaskDefinition = JSON.stringify(
  {
    family: "hello",
    requiresCompatibilities: ["FARGATE"],
    networkMode: "awsvpc",
    cpu: "256",
    memory: "512",
    containerDefinitions: [
      {
        name: "app",
        image: "node:24-alpine",
        essential: true,
        command: ["node", "-e", "console.log('hello from ECS')"],
      },
    ],
  },
  null,
  2,
)
