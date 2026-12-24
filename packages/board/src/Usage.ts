import { Schema } from "effect"
import { monthOf } from "./BotBudgets.ts"
import { Cost, costOf } from "./Costs.ts"
import { rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"

// What the workspace used of its models over a period, in all and split one way: what the Usage page
// shows. It is read from `lake_spend`, as every chart of spend is, where a turn, a side question and
// an automation's run each stand once: so the parts come to the whole, and a chart to the same.

const DAY = 24 * 60 * 60_000

/** Months are UTC's, as a bot's monthly limit counts them. */
export const UsagePeriod = Schema.Literals(["month", "last_month", "7", "30", "90"])
export type UsagePeriod = typeof UsagePeriod.Type

/** What it may be split by: `kind` is what it was for, each side question of kira's apart. */
export const UsageBy = Schema.Literals(["kind", "project", "bot", "person", "model", "automation"])
export type UsageBy = typeof UsageBy.Type

const used = {
	/** null where the workspace pays for none of it: it all ran on people's own plans */
	cost: Schema.NullOr(Cost),
	/** requests the agent service gave no price for */
	unpriced: Schema.Int,
	input: Schema.Int,
	output: Schema.Int,
	cached: Schema.Int,
	/** turns, side questions and runs in it that have no count of tokens */
	uncounted: Schema.Int,
	/** turns in it that ran on a person's own plan, which have tokens and no price */
	ownPlan: Schema.Int,
}
export const Used = Schema.Struct(used)
export type Used = typeof Used.Type

export const UsageLine = Schema.Struct({
	/** the project, bot, address, model or automation; null for what has none */
	id: Schema.NullOr(Schema.String),
	...used,
	/** the limit its page sets, in millionths of a dollar: a bot's for a month, a project's for each session */
	limit: Schema.NullOr(Schema.Int),
	/** whether the reader can open its page */
	opens: Schema.Boolean,
})
export type UsageLine = typeof UsageLine.Type

export const UsageRead = Schema.Struct({
	from: Schema.Int,
	to: Schema.Int,
	whole: Used,
	/** what cost most first; what has no price after it */
	lines: Schema.Array(UsageLine),
	/** each day anything ran, by the reader's own days, with what is known of its cost in dollars */
	days: Schema.Array(Schema.Struct({ day: Schema.String, amount: Schema.NullOr(Schema.Finite) })),
})
export type UsageRead = typeof UsageRead.Type

/** From a moment up to, and not with, another. */
interface During {
	readonly from: number
	readonly to: number
}

export const periodOf = (period: UsagePeriod, now: number): During => {
	const month = monthOf(now)
	switch (period) {
		case "month": {
			return { from: month.from, to: now + 1 }
		}
		case "last_month": {
			return monthOf(month.from - 1)
		}
		case "7":
		case "30":
		case "90": {
			return { from: now - Number(period) * DAY, to: now + 1 }
		}
	}
}

const COLUMN = {
	kind: "CASE WHEN kind = 'kira' THEN 'kira:' || purpose ELSE kind END",
	project: "project",
	bot: "bot",
	person: "person",
	model: "model",
	automation: "automation",
} satisfies Record<UsageBy, string>

const Row = Schema.Struct({
	id: Schema.NullOr(Schema.String),
	micros: Schema.NullOr(Schema.Int),
	paid: Schema.Int,
	unpriced: Schema.Int,
	input: Schema.Int,
	output: Schema.Int,
	cached: Schema.Int,
	uncounted: Schema.Int,
	ownPlan: Schema.Int,
})
const SUMS = `CAST(ROUND(SUM(amount) * 1000000) AS INTEGER) AS micros,
	COALESCE(SUM(billed = 'workspace'), 0) AS paid, COALESCE(SUM(unpriced), 0) AS unpriced,
	COALESCE(SUM(input_tokens), 0) AS input, COALESCE(SUM(output_tokens), 0) AS output,
	COALESCE(SUM(cached_tokens), 0) AS cached, COALESCE(SUM(input_tokens IS NULL), 0) AS uncounted,
	COALESCE(SUM(billed = 'own_plan'), 0) AS ownPlan`

const usedOf = ({ id: _, micros, paid, ...rest }: typeof Row.Type): Used => ({
	...rest,
	cost: paid === 0 ? null : costOf({ micros, unpriced: rest.unpriced }),
})

const NONE: Used = {
	cost: null,
	unpriced: 0,
	input: 0,
	output: 0,
	cached: 0,
	uncounted: 0,
	ownPlan: 0,
}

/** The sums of a period, in all and by one column. */
export const usageIn = (sql: Sql, { from, to }: During, by: UsageBy) => {
	const [whole] = rows(
		sql,
		Row,
		`SELECT NULL AS id, ${SUMS} FROM lake_spend WHERE at >= ? AND at < ?`,
		from,
		to,
	)
	return {
		whole: whole === undefined ? NONE : usedOf(whole),
		lines: rows(
			sql,
			Row,
			`SELECT ${COLUMN[by]} AS id, ${SUMS} FROM lake_spend WHERE at >= ? AND at < ?
			GROUP BY 1 ORDER BY micros IS NULL, micros DESC, input + output DESC, id`,
			from,
			to,
		).map((row) => ({ id: row.id, ...usedOf(row) })),
	}
}
