import { Schema } from "effect"
import { rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"

// What the agent service says a session's model requests cost, kept a turn at a time, for a coding
// session and a bot's chat alike (both are rows of code_sessions). The service prices a request once
// it has settled, and for some it has no price. So a cost is known, or at least so much, or not
// known, and a page says which: it is never $0 for want of a price. Amounts are in millionths of a
// dollar, as the service gives them.

export const Cost = Schema.Union([
	Schema.TaggedStruct("Known", { micros: Schema.Int }),
	/** some requests had no price: it came to this and more */
	Schema.TaggedStruct("AtLeast", { micros: Schema.Int }),
	Schema.TaggedStruct("NotKnown", {}),
])
export type Cost = typeof Cost.Type

/** What was read of some requests: the sum of those with a price, null when none had one, and how many did not. */
interface Priced {
	readonly micros: number | null
	readonly unpriced: number
}

export const costOf = ({ micros, unpriced }: Priced): Cost =>
	micros === null
		? { _tag: "NotKnown" }
		: unpriced > 0
			? { _tag: "AtLeast", micros }
			: { _tag: "Known", micros }

/** Costs together. One that is not known leaves the rest at least what it is; none is not known. */
export const addCosts = (costs: ReadonlyArray<Cost>): Cost => {
	const known = costs.flatMap((cost) => (cost._tag === "NotKnown" ? [] : [cost.micros]))
	return costOf({
		micros: known.length === 0 ? null : known.reduce((sum, micros) => sum + micros, 0),
		unpriced: costs.filter((cost) => cost._tag !== "Known").length,
	})
}

/** One turn's requests, as the service priced them, and when the last of them settled. */
export interface TurnCost extends Priced {
	readonly turn: number
	readonly at: number
}

/** What kira itself asks a model for, beside its agents' turns. */
type SidePurpose = "title"

/** What a turn cost, and when. */
export const TurnSpent = Schema.Struct({ turn: Schema.Int, at: Schema.Int, cost: Cost })
export type TurnSpent = typeof TurnSpent.Type

/** What a run of a task costs on average, over how many. */
export const TaskSpent = Schema.Struct({ task: Schema.String, runs: Schema.Int, each: Cost })
export type TaskSpent = typeof TaskSpent.Type

const PricedRow = Schema.Struct({ micros: Schema.NullOr(Schema.Int), unpriced: Schema.Int })
const TurnRow = Schema.Struct({ turn: Schema.Int, ...PricedRow.fields })

export const makeCosts = (sql: Sql, beat: () => void) => ({
	/**
	 * Keeps what turns of a session cost, one row a turn, over what was kept of them: the last one read
	 * may have had a request still going. A settled request stays as it was priced, so a reading with
	 * less than is known of a turn missed some of it, and changes nothing. Answers whether anything
	 * changed.
	 */
	keep: (session: string, turns: ReadonlyArray<TurnCost>): boolean =>
		sql.atomically(() => {
			const before = new Map(
				rows(
					sql,
					TurnRow,
					"SELECT turn, micros, unpriced FROM code_turn_costs WHERE session = ?",
					session,
				).map((row) => [row.turn, row]),
			)
			const changed = turns.filter((turn) => {
				const was = before.get(turn.turn)
				if (was === undefined) {
					return true
				}
				const less = was.micros !== null && (turn.micros === null || turn.micros < was.micros)
				return !less && (was.micros !== turn.micros || was.unpriced !== turn.unpriced)
			})
			for (const { turn, micros, unpriced, at } of changed) {
				sql.run(
					"INSERT INTO code_turn_costs (session, turn, micros, unpriced, at) VALUES (?, ?, ?, ?, ?) ON CONFLICT (session, turn) DO UPDATE SET micros = excluded.micros, unpriced = excluded.unpriced, at = excluded.at",
					session,
					turn,
					micros,
					unpriced,
					at,
				)
			}
			if (changed.length > 0) {
				beat()
			}
			return changed.length > 0
		}),

	/** What a question of kira's own to a model cost, asked for a session: it is part of what the session cost. */
	keepSide: (
		session: string,
		purpose: SidePurpose,
		{ micros, unpriced, at }: Omit<TurnCost, "turn">,
	): void => {
		sql.run(
			`INSERT INTO side_costs (session, purpose, micros, unpriced, at) VALUES (?, ?, ?, ?, ?)
			ON CONFLICT (session, purpose) DO UPDATE SET micros = excluded.micros, unpriced = excluded.unpriced, at = excluded.at`,
			session,
			purpose,
			micros,
			unpriced,
			at,
		)
		beat()
	},

	/** The last turn kept: the next reading goes back no further. Null before any. */
	lastTurn: (session: string): number | null =>
		rows(
			sql,
			Schema.Struct({ turn: Schema.NullOr(Schema.Int) }),
			"SELECT MAX(turn) AS turn FROM code_turn_costs WHERE session = ?",
			session,
		)[0]?.turn ?? null,

	/** What a session cost so far: its turns, and what kira asked a model for it. */
	of: (session: string): Cost =>
		costOf(
			rows(
				sql,
				PricedRow,
				`SELECT SUM(micros) AS micros, COALESCE(SUM(unpriced), 0) AS unpriced FROM (
					SELECT micros, unpriced FROM code_turn_costs WHERE session = ?1
					UNION ALL SELECT micros, unpriced FROM side_costs WHERE session = ?1
				)`,
				session,
			)[0] ?? { micros: null, unpriced: 0 },
		),

	/** What each of its turns cost, in order, and when the last request of each settled. */
	turns: (session: string): ReadonlyArray<TurnSpent> =>
		rows(
			sql,
			Schema.Struct({ ...TurnRow.fields, at: Schema.Int }),
			"SELECT turn, micros, unpriced, at FROM code_turn_costs WHERE session = ? ORDER BY turn",
			session,
		).map(({ turn, at, ...priced }) => ({ turn, at, cost: costOf(priced) })),

	/**
	 * What a bot's conversations cost from a moment on, whoever each is with; null when no turn's cost
	 * was read since.
	 */
	ofBot: (bot: string, from: number): Cost | null => {
		const [sum] = rows(
			sql,
			Schema.Struct({ ...PricedRow.fields, turns: Schema.Int }),
			`SELECT SUM(t.micros) AS micros, COALESCE(SUM(t.unpriced), 0) AS unpriced, COUNT(*) AS turns
			FROM code_turn_costs t JOIN code_sessions s ON s.id = t.session WHERE s.bot = ? AND t.at >= ?`,
			bot,
			from,
		)
		return sum === undefined || sum.turns === 0 ? null : costOf(sum)
	},

	/**
	 * What a run of each of a bot's tasks came to, on average over the runs whose cost was read. A run
	 * in a chat of its own cost what the chat did; one in the conversation, the turns from when it was
	 * sent to when it was answered.
	 */
	ofTasks: (bot: string): ReadonlyArray<TaskSpent> =>
		rows(
			sql,
			Schema.Struct({ task: Schema.String, ...PricedRow.fields, runs: Schema.Int }),
			`SELECT task, SUM(micros) AS micros, SUM(unpriced) AS unpriced, COUNT(DISTINCT run) AS runs FROM (
				SELECT s.task AS task, s.id AS run, t.micros, t.unpriced FROM code_sessions s
					JOIN code_turn_costs t ON t.session = s.id WHERE s.bot = ?1 AND s.task IS NOT NULL
				UNION ALL
				SELECT r.source_id AS task, r.id AS run, t.micros, t.unpriced FROM bot_conversation_runs r
					JOIN code_turn_costs t ON t.session = r.chat AND t.at BETWEEN r.sent_at AND r.ended_at
					WHERE r.bot = ?1 AND r.source = 'task'
			) WHERE task IN (SELECT id FROM bot_tasks WHERE bot = ?1) GROUP BY task ORDER BY task`,
			bot,
		).map(({ task, runs, micros, unpriced }) => ({
			task,
			runs,
			each: costOf({ micros: micros === null ? null : Math.round(micros / runs), unpriced }),
		})),
})
