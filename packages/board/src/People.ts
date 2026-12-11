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

/**
 * What only a person may do, never an agent, whoever it acts for: the one
 * list of the board's person-only operations. Each grows with its part.
 */
export const PERSON_ONLY = [
	"Join",
	"ConnectAgent",
	"DisconnectAgent",
	"UndoLast",
	"ImportTask",
	"TakeBackup",
	"PurgeProject",
	"PurgeTask",
	"Star",
	"Notice",
	"Follow",
	"UndoSession",
	"AnswerApproval",
	"ChangeAgent",
] as const
export type PersonOnly = (typeof PERSON_ONLY)[number]

/** Refuses an agent the operation: it is on the person-only list, by its name. */
export const personOnly = (operation: PersonOnly, actor: Actor): void => {
	if (PERSON_ONLY.includes(operation) && actor.kind !== "person") {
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
			personOnly("Join", actor)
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
