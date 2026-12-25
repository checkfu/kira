import { Schema } from "effect"
import { rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import { ContextUse } from "./CodeFeed.ts"
import type { TurnTokens } from "./CodeFeed.ts"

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
	/** the tokens they came to; left out where the service gave none */
	readonly spent?: TurnTokens
	/** how full its context was at its end, on the newest turn read */
	readonly context?: ContextUse
}

/** What kira itself asks a model for, beside its agents' turns. */
type SidePurpose = "title" | "pick" | "notes" | "review"

/** What a turn cost, and when. */
export const TurnSpent = Schema.Struct({ turn: Schema.Int, at: Schema.Int, cost: Cost })
export type TurnSpent = typeof TurnSpent.Type

/** What a run of a task costs on average, over how many. */
export const TaskSpent = Schema.Struct({ task: Schema.String, runs: Schema.Int, each: Cost })
export type TaskSpent = typeof TaskSpent.Type

const DAY_MS = 86_400_000

const PricedRow = Schema.Struct({ micros: Schema.NullOr(Schema.Int), unpriced: Schema.Int })
const TurnRow = Schema.Struct({ turn: Schema.Int, ...PricedRow.fields })
const KeptRow = Schema.Struct({
	...TurnRow.fields,
	input: Schema.NullOr(Schema.Int),
	output: Schema.NullOr(Schema.Int),
	cached: Schema.NullOr(Schema.Int),
})

const contextIn = (sql: Sql, session: string): ContextUse | null =>
	rows(
		sql,
		ContextUse,
		"SELECT context_used AS used, context_size AS size FROM code_sessions WHERE id = ? AND context_used IS NOT NULL",
		session,
	)[0] ?? null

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
					KeptRow,
					"SELECT turn, micros, unpriced, input, output, cached FROM code_turn_costs WHERE session = ?",
					session,
				).map((row) => [row.turn, row]),
			)
			const changed = turns.filter((turn) => {
				const was = before.get(turn.turn)
				if (was === undefined) {
					return true
				}
				const less = was.micros !== null && (turn.micros === null || turn.micros < was.micros)
				return (
					!less &&
					(was.micros !== turn.micros ||
						was.unpriced !== turn.unpriced ||
						(turn.spent !== undefined &&
							(was.input !== turn.spent.input ||
								was.output !== turn.spent.output ||
								was.cached !== turn.spent.cached)))
				)
			})
			for (const { turn, micros, unpriced, at, spent } of changed) {
				sql.run(
					"INSERT INTO code_turn_costs (session, turn, micros, unpriced, at, input, output, cached, model) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (session, turn) DO UPDATE SET micros = excluded.micros, unpriced = excluded.unpriced, at = excluded.at, input = COALESCE(excluded.input, input), output = COALESCE(excluded.output, output), cached = COALESCE(excluded.cached, cached), model = COALESCE(excluded.model, model)",
					session,
					turn,
					micros,
					unpriced,
					at,
					spent?.input ?? null,
					spent?.output ?? null,
					spent?.cached ?? null,
					spent?.model ?? null,
				)
			}
			if (changed.length > 0) {
				beat()
			}
			return changed.length > 0
		}),

	/**
	 * Keeps what a turn of an agent on its person's machine used. It ran on a plan of that person's, so
	 * the workspace pays nothing and no price is missing. `turn` is the place of its end in the feed.
	 */
	ownPlan: (session: string, turn: number, at: number, spent: TurnTokens): void =>
		sql.run(
			"INSERT INTO code_turn_costs (session, turn, micros, unpriced, at, input, output, cached, model, billed) VALUES (?, ?, NULL, 0, ?, ?, ?, ?, ?, 'own_plan') ON CONFLICT (session, turn) DO UPDATE SET micros = NULL, unpriced = 0, at = excluded.at, input = excluded.input, output = excluded.output, cached = excluded.cached, model = excluded.model, billed = excluded.billed",
			session,
			turn,
			at,
			spent.input,
			spent.output,
			spent.cached,
			spent.model,
		),

	/** Keeps how much of its model's context a session fills. Answers whether that is news. */
	fills: (session: string, { used, size }: ContextUse): boolean =>
		sql.atomically(() => {
			const was = contextIn(sql, session)
			if (was?.used === used && was.size === size) {
				return false
			}
			sql.run(
				"UPDATE code_sessions SET context_used = ?, context_size = ? WHERE id = ?",
				used,
				size,
				session,
			)
			beat()
			return true
		}),

	/** How much of its model's context a session fills; null until its agent, or the service, has said. */
	context: (session: string): ContextUse | null => contextIn(sql, session),

	/** What a question of kira's own to a model cost, asked for a session: it is part of what the session cost. One asked again adds to its day's, so each day keeps its own. */
	keepSide: (
		session: string,
		purpose: SidePurpose,
		{ micros, unpriced, at }: Omit<TurnCost, "turn">,
	): void => {
		sql.run(
			`INSERT INTO side_costs (session, purpose, day, micros, unpriced, at) VALUES (?, ?, ?, ?, ?, ?)
			ON CONFLICT (session, purpose, day) DO UPDATE SET
				micros = CASE WHEN micros IS NULL THEN excluded.micros ELSE micros + COALESCE(excluded.micros, 0) END,
				unpriced = unpriced + excluded.unpriced, at = excluded.at`,
			session,
			purpose,
			Math.floor(at / DAY_MS),
			micros,
			unpriced,
			at,
		)
		beat()
	},

	/** What a bot's conversations cost in such questions from a moment on; null for none. */
	ofSide: (bot: string, purpose: SidePurpose, from: number): Cost | null => {
		const [sum] = rows(
			sql,
			Schema.Struct({ ...PricedRow.fields, asked: Schema.Int }),
			`SELECT SUM(c.micros) AS micros, COALESCE(SUM(c.unpriced), 0) AS unpriced, COUNT(*) AS asked
			FROM side_costs AS c JOIN code_sessions AS s ON s.id = c.session
			WHERE s.bot = ? AND c.purpose = ? AND c.at >= ?`,
			bot,
			purpose,
			from,
		)
		return sum === undefined || sum.asked === 0 ? null : costOf(sum)
	},

	/** The last turn kept: the next reading goes back no further. Null before any. */
	lastTurn: (session: string): number | null =>
		rows(
			sql,
			Schema.Struct({ turn: Schema.NullOr(Schema.Int) }),
			"SELECT MAX(turn) AS turn FROM code_turn_costs WHERE session = ?",
			session,
		)[0]?.turn ?? null,

	/** What a session's turns cost is to be read at this time: the service prices a turn's last request a moment late. */
	readAt: (session: string, at: number): void => {
		sql.run(
			"UPDATE code_sessions SET costs_due = ? WHERE id = ? AND checkfu IS NOT NULL",
			at,
			session,
		)
	},

	/** What was due at this time was read, or can't be. A turn that ended meanwhile is due later, and stays. */
	readDone: (session: string, now: number): void => {
		sql.run(
			"UPDATE code_sessions SET costs_due = NULL WHERE id = ? AND costs_due <= ?",
			session,
			now,
		)
	},

	/** When the soonest is to be read; null when none is. */
	nextRead: (): number | null =>
		rows(
			sql,
			Schema.Struct({ at: Schema.NullOr(Schema.Int) }),
			"SELECT MIN(costs_due) AS at FROM code_sessions WHERE costs_due IS NOT NULL",
		)[0]?.at ?? null,

	/** The sessions to read now, each with its run on the service, the longest due first. */
	toRead: (
		now: number,
		take: number,
	): ReadonlyArray<{ readonly session: string; readonly run: string }> =>
		rows(
			sql,
			Schema.Struct({ session: Schema.String, run: Schema.String }),
			`SELECT id AS session, checkfu AS run FROM code_sessions
			WHERE costs_due <= ? AND checkfu IS NOT NULL ORDER BY costs_due, id LIMIT ?`,
			now,
			take,
		),

	/** What a session cost so far: its turns, what kira asked a model for it, and the pictures made in it. */
	of: (session: string): Cost =>
		costOf(
			rows(
				sql,
				PricedRow,
				`SELECT SUM(micros) AS micros, COALESCE(SUM(unpriced), 0) AS unpriced FROM (
					SELECT micros, unpriced FROM code_turn_costs WHERE session = ?1
					UNION ALL SELECT micros, unpriced FROM side_costs WHERE session = ?1
					UNION ALL SELECT micros, 0 FROM bot_pictures WHERE session = ?1 AND state <> 'refused'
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
	 * What a bot's conversations cost from a moment on, whoever each is with: their turns, what kira asked
	 * a model for them, and the pictures it made. Null when there was none of these since.
	 */
	ofBot: (bot: string, from: number): Cost | null => {
		const [sum] = rows(
			sql,
			Schema.Struct({ ...PricedRow.fields, counted: Schema.Int }),
			`SELECT SUM(micros) AS micros, COALESCE(SUM(unpriced), 0) AS unpriced, COUNT(*) AS counted FROM (
				SELECT t.micros, t.unpriced
				FROM code_turn_costs t JOIN code_sessions s ON s.id = t.session WHERE s.bot = ?1 AND t.at >= ?2
				UNION ALL SELECT c.micros, c.unpriced
				FROM side_costs c JOIN code_sessions s ON s.id = c.session WHERE s.bot = ?1 AND c.at >= ?2
				UNION ALL SELECT micros, 0 FROM bot_pictures WHERE bot = ?1 AND at >= ?2 AND state <> 'refused'
			)`,
			bot,
			from,
		)
		return sum === undefined || sum.counted === 0 ? null : costOf(sum)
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
