import { Schema } from "effect"
import { personOnly } from "./People.ts"
import type { Records } from "./Records.ts"
import { isRefused, refusal } from "./Refused.ts"
import { tryOut, Value } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import type { Actor } from "./Values.ts"

/** How one field of a record ended when the record went back, or would. */
export const GoBackLine = Schema.Struct({
	field: Schema.String,
	/** reverted: set to what it was then. cannot: nothing can set it, and why. */
	outcome: Schema.Literals(["reverted", "cannot"]),
	why: Schema.NullOr(Schema.String),
})
export type GoBackLine = typeof GoBackLine.Type

/**
 * One record back to how it was just after one of its changes: every field
 * that differs now is set to what it was then, each as a change of its own
 * that says what is there now, so each can be undone. A field with no
 * command of its own, such as what the record was made with, is listed as
 * cannot.
 */
export const makeGoBack = (sql: Sql, records: Records) => {
	const run = (typeName: string, id: string, seq: number, actor: Actor, key: string) => {
		const history = records.history(typeName, id)
		if (!history.some((line) => line.seq === seq)) {
			throw refusal("NotFound", "That record has no such version.")
		}
		// a field's value then is what its first later change replaced; its value now is what its last one set
		const then = new Map<string, { readonly was: unknown; readonly from: number }>()
		const now = new Map<string, unknown>()
		for (const line of history.filter((each) => each.seq > seq)) {
			if (!then.has(line.field)) {
				then.set(line.field, { was: line.was, from: line.seq })
			}
			now.set(line.field, line.now)
		}
		return [...then].flatMap(([field, { was, from }]): ReadonlyArray<GoBackLine> => {
			const current = now.get(field)
			if (JSON.stringify(was) === JSON.stringify(current)) {
				return []
			}
			try {
				if (!Schema.is(Value)(was) || !Schema.is(Value)(current)) {
					throw refusal("CannotUndo")
				}
				records.setBack(typeName, id, field, current, was, from, actor, `${key}:${field}`)
				return [{ field, outcome: "reverted", why: null }]
			} catch (error) {
				if (!isRefused(error)) {
					throw error
				}
				return [{ field, outcome: "cannot", why: error.message }]
			}
		})
	}
	return {
		/** Sets the record back. Only a person may. */
		run: (typeName: string, id: string, seq: number, actor: Actor, key: string) => {
			personOnly("GoBack", actor)
			return sql.atomically(() => run(typeName, id, seq, actor, key))
		},
		/** What going back would do, field by field, without doing it. Only a person may. */
		plan: (typeName: string, id: string, seq: number, actor: Actor) => {
			personOnly("GoBack", actor)
			return tryOut(sql, () => run(typeName, id, seq, actor, `plan:${id}:${seq}:${actor.at}`))
		},
	}
}
