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
export interface Priced {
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
export const addCosts = (costs: ReadonlyArray<Cost>): Cost =>
	costOf(
		costs.reduce<Priced>(
			(sum, cost) =>
				cost._tag === "NotKnown"
					? { ...sum, unpriced: sum.unpriced + 1 }
					: {
							micros: (sum.micros ?? 0) + cost.micros,
							unpriced: sum.unpriced + (cost._tag === "AtLeast" ? 1 : 0),
						},
			{ micros: null, unpriced: 0 },
		),
	)

/** One turn's requests, as the service priced them, and when the last of them settled. */
export interface TurnCost extends Priced {
	readonly turn: number
	readonly at: number
}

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

	/** The last turn kept: the next reading goes back no further. Null before any. */
	lastTurn: (session: string): number | null =>
		rows(
			sql,
			Schema.Struct({ turn: Schema.NullOr(Schema.Int) }),
			"SELECT MAX(turn) AS turn FROM code_turn_costs WHERE session = ?",
			session,
		)[0]?.turn ?? null,

	/** What a session cost so far. */
	of: (session: string): Cost =>
		costOf(
			rows(
				sql,
				PricedRow,
				"SELECT SUM(micros) AS micros, COALESCE(SUM(unpriced), 0) AS unpriced FROM code_turn_costs WHERE session = ?",
				session,
			)[0] ?? { micros: null, unpriced: 0 },
		),

	/** What each of its turns cost, in order. */
	turns: (session: string): ReadonlyArray<{ readonly turn: number; readonly cost: Cost }> =>
		rows(
			sql,
			TurnRow,
			"SELECT turn, micros, unpriced FROM code_turn_costs WHERE session = ? ORDER BY turn",
			session,
		).map(({ turn, ...priced }) => ({ turn, cost: costOf(priced) })),
})
