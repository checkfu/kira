import * as Schema from "effect/Schema"
import type * as SchemaAST from "effect/SchemaAST"

/**
 * Marks a string as naming something rather than saying something, so CI's
 * free-text check passes it (ground rule 7). A mark and not a pattern check:
 * a check on the stamp would be in every event, and the prover would explore it.
 */
export const identifier = { "kit/identifier": true } as const

export const isIdentifier = (ast: SchemaAST.AST) => ast.annotations?.["kit/identifier"] === true

/** A string that names something: an email, a session, a run, an event. */
export const Identifier = Schema.String.annotate(identifier)
