import { Schema } from "effect"
import { RefusalTag } from "./Refused.ts"
import { rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import { Door, Kind } from "./Values.ts"

/** How many refusals are kept: the newest, so the list never grows without end. */
const KEPT = 10_000

/**
 * A command that was refused: who sent it, which command, and why. Never
 * what it was sent with, so no text a person or an agent wrote is kept here.
 */
export const RefusalNoted = Schema.Struct({
	seq: Schema.Int,
	at: Schema.Int,
	/** Who called: a person's email or an agent's id; null when nobody was signed in. */
	by: Schema.NullOr(Schema.String),
	kind: Schema.NullOr(Kind),
	/** The person an agent acted for. */
	for: Schema.NullOr(Schema.String),
	door: Schema.NullOr(Door),
	command: Schema.String,
	refused: RefusalTag,
})
export type RefusalNoted = typeof RefusalNoted.Type

/** Who a refused command came from, as far as it was known. */
export interface RefusedCaller {
	readonly by: string | null
	readonly kind: typeof Kind.Type | null
	readonly for: string | null
	readonly door: typeof Door.Type | null
	readonly at: number
}

/**
 * The gate log: every refused command leaves a line. It is not history
 * (nothing changed) and not in a backup; it answers "why didn't that work?".
 */
export const makeRefusals = (sql: Sql) => ({
	/** Notes one refusal. Written on its own, after the refused command wrote nothing. */
	note: (command: string, refused: RefusalTag, caller: RefusedCaller): void => {
		sql.run(
			`INSERT INTO refusals (at, by, kind, "for", door, command, refused) VALUES (?, ?, ?, ?, ?, ?, ?)`,
			caller.at,
			caller.by,
			caller.kind,
			caller.for,
			caller.door,
			command,
			refused,
		)
		sql.run("DELETE FROM refusals WHERE seq <= (SELECT MAX(seq) FROM refusals) - ?", KEPT)
	},
	/** The newest refusals first. */
	list: (take: number): ReadonlyArray<RefusalNoted> =>
		rows(
			sql,
			RefusalNoted,
			`SELECT seq, at, by, kind, "for", door, command, refused FROM refusals ORDER BY seq DESC LIMIT ?`,
			take,
		),
})
