import { Schema } from "effect"
import type { Records, RecordType } from "./Records.ts"
import { refusal } from "./Refused.ts"
import { any, rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import { FIRST_PREFIX } from "./Values.ts"
import type { Actor } from "./Values.ts"

// The letters before an issue's number: KIR-12. An issue stores only its number; its key is the
// workspace's prefix and that number, so changing the prefix renames every issue at once. What was
// written down with an old key (an address, a pull request, a message) keeps working, because the
// workspace remembers every prefix it has had and any of them names the same issue.
//
// The prefix is a field of the workspace's one row, so changing it is a line of history, undone like
// any change. The row is made the first time it is needed: a workspace that never picked a prefix
// has none, and reads as FIRST_PREFIX.

/** The id of the workspace's one row. */
const WORKSPACE = "workspace"

/** One to five capitals. */
const Prefix = Schema.String.check(Schema.isPattern(/^[A-Z]{1,5}$/u))

/** The prefix, what the next issue will be called, and the prefixes it had before. */
export const PrefixShown = Schema.Struct({
	prefix: Prefix,
	/** The number the next issue takes. */
	next: Schema.Int,
	/** Every prefix the workspace has had besides this one, which still name its issues. */
	former: Schema.Array(Prefix),
})
export type PrefixShown = typeof PrefixShown.Type

const PrefixRow = Schema.Struct({ prefix: Schema.String })
const NumberRow = Schema.Struct({ next: Schema.Int })

/** The workspace's own issue prefix, as its row holds it. */
export const prefixHere = (sql: Sql): string =>
	rows(sql, PrefixRow, "SELECT prefix FROM workspace WHERE id = ?", WORKSPACE)[0]?.prefix ??
	FIRST_PREFIX

/** Every prefix a key here may have: the one now, then those it had, which still name its issues. */
export const prefixesHere = (sql: Sql): ReadonlyArray<string> => {
	const now = prefixHere(sql)
	return [
		now,
		...rows(
			sql,
			PrefixRow,
			"SELECT prefix FROM prefixes WHERE prefix != ? ORDER BY prefix",
			now,
		).map((row) => row.prefix),
	]
}

/** Whether letters are a prefix the workspace has: its own, or one it had. Any case. */
export const isAPrefix = (sql: Sql, letters: string): boolean => {
	const upper = letters.toUpperCase()
	return upper === prefixHere(sql) || any(sql, "SELECT 1 FROM prefixes WHERE prefix = ?", upper)
}

/** Refuses letters that are no prefix. */
const must = (to: string) => {
	if (!Schema.is(Prefix)(to)) {
		throw refusal("BadInput", "A prefix is one to five capital letters, like KIR.")
	}
}

export const workspaceType = (sql: Sql): RecordType => ({
	name: "workspace",
	table: WORKSPACE,
	fields: { prefix: Prefix },
	neverPutAway: true,
	// a change, and an undo of it, puts its prefix among those the workspace has had
	follow: (_row, field, to) => {
		if (field === "prefix") {
			sql.run("INSERT OR IGNORE INTO prefixes (prefix) VALUES (?)", String(to))
		}
	},
})

export const makePrefixes = (
	sql: Sql,
	records: Records,
	/** the counter issue numbers are taken from */
	counter: string,
) => {
	const formerOf = (prefix: string): ReadonlyArray<string> =>
		rows(
			sql,
			PrefixRow,
			"SELECT prefix FROM prefixes WHERE prefix != ? ORDER BY prefix",
			prefix,
		).map((row) => row.prefix)
	/** The row is made when it is first needed, with the prefix the workspace reads as. */
	const ensure = (at: number): string => {
		const now = prefixHere(sql)
		sql.run(
			"INSERT OR IGNORE INTO workspace (id, prefix, created_at, updated_at) VALUES (?, ?, ?, ?)",
			WORKSPACE,
			now,
			at,
			at,
		)
		sql.run("INSERT OR IGNORE INTO prefixes (prefix) VALUES (?)", now)
		return now
	}
	return {
		/** The prefix issues are named by. */
		current: (): string => prefixHere(sql),

		/** Whether letters name this workspace's issues: its prefix now, or one it had. */
		has: (letters: string): boolean => isAPrefix(sql, letters),

		/**
		 * The prefix the workspace starts with, as whoever starts it picks it: nothing was named
		 * before, so nothing of an earlier prefix stays. Not a change to undo.
		 */
		start: (to: string, at: number): void => {
			must(to)
			sql.run("DELETE FROM prefixes")
			sql.run("DELETE FROM workspace")
			sql.run(
				"INSERT INTO workspace (id, prefix, created_at, updated_at) VALUES (?, ?, ?, ?)",
				WORKSPACE,
				to,
				at,
				at,
			)
			sql.run("INSERT INTO prefixes (prefix) VALUES (?)", to)
		},

		/**
		 * Changes the prefix: every issue takes the new key, and the old one still reaches it. `was`
		 * is the prefix the caller saw; one that has moved since refuses the change. One line of
		 * history, which undoes. A prefix the workspace had before is allowed again.
		 */
		set: (to: string, was: string | undefined, actor: Actor, key: string): void => {
			must(to)
			records.once(key, () => {
				const current = ensure(actor.at)
				if (was !== undefined && was !== current) {
					throw refusal("Changed")
				}
				if (to !== current) {
					records.edit("workspace", WORKSPACE, "prefix", current, to, actor, key)
				}
				return WORKSPACE
			})
		},

		/** The prefixes before this one, which still name its issues. */
		former: (): ReadonlyArray<string> => formerOf(prefixHere(sql)),

		/** The prefix, the number the next issue takes, and the prefixes before this one. */
		shown: (): PrefixShown => {
			const prefix = prefixHere(sql)
			return {
				prefix,
				next:
					rows(
						sql,
						NumberRow,
						"SELECT MAX(COALESCE((SELECT last FROM counters WHERE name = ?), 0), COALESCE((SELECT MAX(number) FROM issues WHERE counter = ?), 0)) + 1 AS next",
						counter,
						counter,
					)[0]?.next ?? 1,
				former: formerOf(prefix),
			}
		},
	}
}
export type Prefixes = ReturnType<typeof makePrefixes>
