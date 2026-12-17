import { Schema } from "effect"
import { emailOf } from "./People.ts"
import { rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"

// Where a person was, conversation by conversation: the chat or group they last had open, or wrote
// in. A bot's answer or a task run in the background moves a conversation's own clock, not this:
// the landing opens where the person themselves last was (Landing.ts).

/** One person's row per conversation: the last time they had it open, or wrote in it. */
const Row = Schema.Struct({ conversation: Schema.String, at: Schema.Int })

export const makeOpened = (sql: Sql) => ({
	/** The person was in the conversation at `at`. */
	mark: (person: string, conversation: string, at: number): void => {
		sql.run(
			`INSERT INTO conversation_opened (person, conversation, at) VALUES (?, ?, ?)
			ON CONFLICT(person, conversation) DO UPDATE SET at = excluded.at WHERE excluded.at > at`,
			emailOf(person),
			conversation,
			at,
		)
	},

	/** Every conversation the person was in, by id to when. */
	list: (person: string): ReadonlyArray<typeof Row.Type> =>
		rows(
			sql,
			Row,
			"SELECT conversation, at FROM conversation_opened WHERE person = ? ORDER BY at DESC",
			emailOf(person),
		),
})

export type Opened = ReturnType<typeof makeOpened>
