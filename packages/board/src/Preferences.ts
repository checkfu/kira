import { Schema } from "effect"
import { personOnly } from "./People.ts"
import { refusal } from "./Refused.ts"
import { rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import type { Actor } from "./Values.ts"
import { personFor } from "./Values.ts"

// How the app is for one person, on every device they sign in on: the keys they changed,
// the colors they picked, and their language.

/** A person's keys: each shortcut they changed, by its id, with the key it has for them. */
const Keys = Schema.Record(Schema.String, Schema.String)

/** "#1a2b3c", in small letters. */
const Hex = Schema.String.check(Schema.isPattern(/^#[0-9a-f]{6}$/u))

/** A theme of a person's own: the colors they picked, which the app works its others out from. */
export const OwnTheme = Schema.Struct({
	/** off, it is kept for when they want it again */
	on: Schema.Boolean,
	background: Hex,
	text: Hex,
	accent: Hex,
})
export type OwnTheme = typeof OwnTheme.Type

/** The languages kira has words in. */
export const Language = Schema.Literals(["en", "de"])
export type Language = typeof Language.Type

export const Preferences = Schema.Struct({
	/** only what differs from the app's own keys, so a new or changed default still reaches them */
	keys: Keys,
	/** absent until they make one */
	theme: Schema.optionalKey(OwnTheme),
	/** absent until they pick one: English */
	language: Schema.optionalKey(Language),
})
export type Preferences = typeof Preferences.Type

/** A shortcut's id ("issue.status") and a key ("mod+shift+u") are short. */
const Short = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(60))

/** A change to them: what is not named stays as it is. */
export const PreferencesChange = Schema.Struct({
	/** the shortcuts to change, each with its new key, or null for the app's own again */
	keys: Schema.optional(Schema.Record(Short, Schema.NullOr(Short))),
	theme: Schema.optional(OwnTheme),
	language: Schema.optional(Language),
})
export type PreferencesChange = typeof PreferencesChange.Type

/** More shortcuts than the app has: past it, something other than a person is writing. */
export const KEYS_MOST = 300

const Row = Schema.Struct({
	keys: Schema.fromJsonString(Keys),
	theme: Schema.NullOr(Schema.fromJsonString(OwnTheme)),
	language: Schema.NullOr(Language),
})

export const makePreferences = (sql: Sql) => {
	const of = (person: string): Preferences => {
		const [row] = rows(
			sql,
			Row,
			"SELECT keys, theme, language FROM person_settings WHERE person = ?",
			person,
		)
		const theme = row?.theme ?? null
		const language = row?.language ?? null
		return {
			keys: row?.keys ?? {},
			...(theme === null ? {} : { theme }),
			...(language === null ? {} : { language }),
		}
	}
	return {
		of,

		/** Changes the caller's own. Personal: no history. */
		set: (change: PreferencesChange, actor: Actor): Preferences => {
			personOnly("Preferences", actor)
			const person = personFor(actor)
			const before = of(person)
			const changed = { ...before.keys, ...change.keys }
			const theme = change.theme ?? before.theme
			const language = change.language ?? before.language
			const keys = Object.fromEntries(
				Object.entries(changed).flatMap(([id, key]) => (key === null ? [] : [[id, key]])),
			)
			if (Object.keys(keys).length > KEYS_MOST) {
				throw refusal("TooMany")
			}
			sql.run(
				`INSERT INTO person_settings (person, keys, theme, language) VALUES (?, ?, ?, ?)
				ON CONFLICT DO UPDATE SET keys = excluded.keys, theme = excluded.theme,
					language = excluded.language`,
				person,
				JSON.stringify(keys),
				theme === undefined ? null : JSON.stringify(theme),
				language ?? null,
			)
			return of(person)
		},
	}
}
