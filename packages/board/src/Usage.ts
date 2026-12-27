import { Order, Schema } from "effect"
import { monthOf } from "./BotBudgets.ts"
import { Cost, costOf } from "./Costs.ts"
import { dayOf } from "./Questions.ts"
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
	day: Schema.String,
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

type Sums = Omit<typeof Row.Type, "id" | "day">

const usedOf = ({ micros, paid, ...rest }: Sums): Used => ({
	...rest,
	cost: paid === 0 ? null : costOf({ micros, unpriced: rest.unpriced }),
})

const NONE: Sums = {
	micros: null,
	paid: 0,
	unpriced: 0,
	input: 0,
	output: 0,
	cached: 0,
	uncounted: 0,
	ownPlan: 0,
}
/** Two parts as one; what has no price adds none, and two such have none. */
const together = (one: Sums, other: Sums): Sums => ({
	micros:
		one.micros === null
			? other.micros
			: other.micros === null
				? one.micros
				: one.micros + other.micros,
	paid: one.paid + other.paid,
	unpriced: one.unpriced + other.unpriced,
	input: one.input + other.input,
	output: one.output + other.output,
	cached: one.cached + other.cached,
	uncounted: one.uncounted + other.uncounted,
	ownPlan: one.ownPlan + other.ownPlan,
})
const sumsOf = (parts: ReadonlyArray<Sums>): Sums => parts.reduce(together, NONE)

/** What cost most first, what has no price after it; among equals the most tokens, then by name. */
const byCost = Order.combineAll<{ readonly id: string | null; readonly sums: Sums }>([
	Order.mapInput(Order.Boolean, ({ sums }) => sums.micros === null),
	Order.mapInput(Order.flip(Order.Number), ({ sums }) => sums.micros ?? 0),
	Order.mapInput(Order.flip(Order.Number), ({ sums }) => sums.input + sums.output),
	Order.mapInput(Order.String, ({ id }) => id ?? ""),
])

/**
 * The sums of a period, in all, by one column and by the reader's days: read once, by both, as a
 * quarter of a busy workspace is tens of thousands of turns.
 */
export const usageIn = (sql: Sql, { from, to }: During, by: UsageBy, offset = 0, zone?: string) => {
	const read = rows(
		sql,
		Row,
		`SELECT ${COLUMN[by]} AS id, ${dayOf("at", offset, from, to, zone)} AS day, ${SUMS} FROM lake_spend
		WHERE at >= ? AND at < ? GROUP BY 1, 2`,
		from,
		to,
	)
	return {
		whole: usedOf(sumsOf(read)),
		lines: [...Map.groupBy(read, ({ id }) => id)]
			.map(([id, parts]) => ({ id, sums: sumsOf(parts) }))
			.toSorted(byCost)
			.map(({ id, sums }) => ({ id, ...usedOf(sums) })),
		days: [...Map.groupBy(read, ({ day }) => day)]
			.map(([day, parts]) => ({ day, micros: sumsOf(parts).micros }))
			.toSorted(Order.mapInput(Order.String, ({ day }) => day))
			.map(({ day, micros }) => ({ day, amount: micros === null ? null : micros / 1_000_000 })),
	}
}
