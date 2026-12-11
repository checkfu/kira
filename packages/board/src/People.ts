import { Schema } from "effect"
import { refusal } from "./Refused.ts"
import { any, rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import { Email } from "./Values.ts"
import type { Actor } from "./Values.ts"

/** A person's name as the workspace shows it. */
export const PersonName = Schema.String.check(
	Schema.isTrimmed(),
	Schema.isMinLength(1),
	Schema.isMaxLength(100),
)

export const Person = Schema.Struct({
	email: Email,
	name: PersonName,
	joinedAt: Schema.Int,
})
export type Person = typeof Person.Type

/** One spelling per address: Access may send any case. */
export const emailOf = (email: string): string => email.trim().toLowerCase()

/** Only a person may: an agent acting for them is refused. */
export const peopleOnly = (actor: Actor): void => {
	if (actor.kind !== "person") {
		throw refusal("PeopleOnly")
	}
}

const SELECT = "SELECT email, name, joined_at AS joinedAt FROM people"

export const makePeople = (sql: Sql) => {
	const get = (email: string): Person | undefined =>
		rows(sql, Person, `${SELECT} WHERE email = ?`, emailOf(email))[0]

	return {
		/**
		 * Joins the workspace. A person joins only as themselves, on a screen;
		 * joining again changes nothing and answers with who they already are.
		 */
		join: (email: string, name: string, actor: Actor): Person => {
			peopleOnly(actor)
			const address = emailOf(email)
			if (emailOf(actor.by) !== address) {
				throw refusal("NotYours", "You can only join as yourself.")
			}
			if (!Schema.is(Email)(address) || !Schema.is(PersonName)(name)) {
				throw refusal("BadInput")
			}
			sql.run(
				"INSERT INTO people (email, name, joined_at) VALUES (?, ?, ?) ON CONFLICT (email) DO NOTHING",
				address,
				name,
				actor.at,
			)
			const joined = get(address)
			if (joined === undefined) {
				throw refusal("NotFound")
			}
			return joined
		},

		get,
		has: (email: string): boolean =>
			any(sql, "SELECT 1 FROM people WHERE email = ?", emailOf(email)),
		/** Everyone in the workspace, by name. */
		list: (): ReadonlyArray<Person> => rows(sql, Person, `${SELECT} ORDER BY name, email`),
	}
}
export type People = ReturnType<typeof makePeople>
