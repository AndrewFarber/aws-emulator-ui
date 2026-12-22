// The engine's protocol, written once in src/engine/src/protocol.ts, so the UI
// and the engine can't disagree on it: the UI shows what the engine returns
// (ontology rule 5).

export type { ErrorData, ErrorKind } from "../../../engine/src/errors.ts"
export * from "../../../engine/src/protocol.ts"
