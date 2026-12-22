import { Schema } from "effect"
import { personOnly } from "./People.ts"
import type { Records } from "./Records.ts"
import { isRefused, refusal } from "./Refused.ts"
import { digestOf } from "./TextDigest.ts"
import { rows, tryOut, Value } from "./Sql.ts"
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

export const Reviewed = Schema.Struct({ seq: Schema.Int, revision: Schema.String })
export type Reviewed = typeof Reviewed.Type
export const Preview = Schema.Struct({ reviewed: Reviewed, lines: Schema.Array(GoBackLine) })
const Receipt = Schema.Struct({
	revision: Schema.String,
	lines: Schema.fromJsonString(Schema.Array(GoBackLine)),
})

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
		const lines = [...then].flatMap(([field, { was, from }]): ReadonlyArray<GoBackLine> => {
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
		const revision = digestOf(
			JSON.stringify([
				typeName,
				id,
				seq,
				history.map((line) => [line.seq, line.field, line.was, line.now]),
				lines,
			]),
		)
		return { reviewed: { seq, revision }, lines }
	}
	return {
		runDoc: (id: string, seq: number, actor: Actor, key: string) => {
			personOnly("GoBack", actor)
			return sql.atomically(() => run("doc", id, seq, actor, key).lines)
		},
		run: (
			typeName: "issue" | "project",
			id: string,
			reviewed: Reviewed,
			actor: Actor,
			key: string,
		) => {
			personOnly("GoBack", actor)
			return sql.atomically(() => {
				const before = rows(
					sql,
					Receipt,
					"SELECT revision, lines FROM restores WHERE person = ? AND key = ?",
					actor.by,
					key,
				)[0]
				const target = JSON.stringify([typeName, id, reviewed.seq, reviewed.revision])
				if (before !== undefined) {
					if (before.revision !== target) {
						throw refusal("IdTaken")
					}
					return before.lines
				}
				// The trial includes permissions and dependent records that can change a field's outcome.
				const scoped = JSON.stringify(["restore", actor.by, key])
				const preview = tryOut(sql, () => run(typeName, id, reviewed.seq, actor, scoped))
				if (preview.reviewed.revision !== reviewed.revision) {
					throw refusal(
						"Changed",
						"This record changed. Review the updated preview before going back.",
					)
				}
				const result = run(typeName, id, reviewed.seq, actor, scoped)
				if (result.reviewed.revision !== reviewed.revision) {
					throw refusal("Changed")
				}
				sql.run(
					"INSERT INTO restores (person,key,revision,lines) VALUES (?,?,?,?)",
					actor.by,
					key,
					target,
					JSON.stringify(result.lines),
				)
				return result.lines
			})
		},
		plan: (typeName: "issue" | "project", id: string, seq: number, actor: Actor) => {
			personOnly("GoBack", actor)
			return tryOut(sql, () => run(typeName, id, seq, actor, `plan:${id}:${seq}:${actor.at}`))
		},
	}
}
