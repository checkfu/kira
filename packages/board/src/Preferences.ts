import { Schema } from "effect"
import { personOnly } from "./People.ts"
import { refusal } from "./Refused.ts"
import { rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import type { Actor } from "./Values.ts"
import { personFor } from "./Values.ts"

// How the app is for one person, on every device they sign in on: the keys they changed.

/** A person's keys: each shortcut they changed, by its id, with the key it has for them. */
const Keys = Schema.Record(Schema.String, Schema.String)

export const Preferences = Schema.Struct({
	/** only what differs from the app's own keys, so a new or changed default still reaches them */
	keys: Keys,
})
export type Preferences = typeof Preferences.Type

/** A shortcut's id ("issue.status") and a key ("mod+shift+u") are short. */
const Short = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(60))

/** A change to them: what is not named stays as it is. */
export const PreferencesChange = Schema.Struct({
	/** the shortcuts to change, each with its new key, or null for the app's own again */
	keys: Schema.optional(Schema.Record(Short, Schema.NullOr(Short))),
})
export type PreferencesChange = typeof PreferencesChange.Type

/** More shortcuts than the app has: past it, something other than a person is writing. */
export const KEYS_MOST = 300

const Row = Schema.Struct({ keys: Schema.fromJsonString(Keys) })

export const makePreferences = (sql: Sql) => {
	const of = (person: string): Preferences => {
		const [row] = rows(sql, Row, "SELECT keys FROM person_settings WHERE person = ?", person)
		return { keys: row?.keys ?? {} }
	}
	return {
		of,

		/** Changes the caller's own. Personal: no history. */
		set: (change: PreferencesChange, actor: Actor): Preferences => {
			personOnly("Preferences", actor)
			const person = personFor(actor)
			const changed = { ...of(person).keys, ...change.keys }
			const keys = Object.fromEntries(
				Object.entries(changed).flatMap(([id, key]) => (key === null ? [] : [[id, key]])),
			)
			if (Object.keys(keys).length > KEYS_MOST) {
				throw refusal("TooMany")
			}
			sql.run(
				`INSERT INTO person_settings (person, keys) VALUES (?, ?)
				ON CONFLICT DO UPDATE SET keys = excluded.keys`,
				person,
				JSON.stringify(keys),
			)
			return of(person)
		},
	}
}
