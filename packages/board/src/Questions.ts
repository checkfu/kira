import { Effect, Option, Schema } from "effect"
import { isZone, minutesIn } from "./Cron.ts"
import { refusal } from "./Refused.ts"
import { rows, whereAll } from "./Sql.ts"
import type { Bind, Sql } from "./Sql.ts"

// Saved questions: what a dashboard's chart asks of the lake. The lake is a few fixed, read-only
// views over the board's own tables, with columns only: no message, no description, no sample.
// A question is never SQL. It names a view, filters on that view's columns, a group or a time
// bucket, and a measure; the board checks every name against the view's own list and compiles it
// to one SELECT whose values are all bound. Nothing a person writes reaches SQL, and what a
// question can cost is bounded by its view's size and its limit.

/** The most rows a question answers. */
export const MOST_ROWS = 1000

const DAY = 24 * 60 * 60_000

/**
 * `money` is an amount in dollars, not always known: see `Answer`. `day` is a day with no hour to it,
 * the same wherever it is asked from.
 */
type Kind = "text" | "number" | "money" | "time" | "day"

/** The lake's views, each its columns by kind; a bucket groups by the first time column unless told another. */
type Lake = Readonly<Record<string, Readonly<Record<string, Kind>>>>

const LAKE = {
	lake_issues: {
		status: "text",
		priority: "text",
		assignee: "text",
		project: "text",
		milestone: "text",
		cycle: "text",
		estimate: "number",
		created_at: "time",
		updated_at: "time",
		finished_at: "time",
		due: "day",
	},
	lake_sessions: {
		owner: "text",
		project: "text",
		harness: "text",
		model: "text",
		created_at: "time",
	},
	lake_changes: {
		type: "text",
		field: "text",
		by: "text",
		kind: "text",
		at: "time",
	},
	lake_runs: {
		automation: "text",
		state: "text",
		seconds: "number",
		started_at: "time",
	},
	lake_spend: {
		kind: "text",
		purpose: "text",
		project: "text",
		automation: "text",
		bot: "text",
		person: "text",
		model: "text",
		billed: "text",
		amount: "money",
		input_tokens: "number",
		output_tokens: "number",
		cached_tokens: "number",
		at: "time",
	},
} satisfies Lake

export const LakeView = Schema.Literals([
	"lake_issues",
	"lake_sessions",
	"lake_changes",
	"lake_runs",
	"lake_spend",
])
export type LakeView = typeof LakeView.Type

/** What a saved chart may still ask of and nothing answers any more: it reads, and says so. */
const GoneView = Schema.Literal("lake_error_counts")
type AskedView = LakeView | typeof GoneView.Type
const GONE_VIEW_WORDS = "This source is no longer available."

const Column = Schema.String.check(Schema.isMaxLength(64))
const Scalar = Schema.Union([Schema.String.check(Schema.isMaxLength(200)), Schema.Finite])

export const Filter = Schema.Struct({
	column: Column,
	/** since: the time column is within that many days of now */
	op: Schema.Literals(["eq", "ne", "lt", "gt", "in", "since"]),
	/** null with eq or ne: nothing is there, or something is, such as an issue with no assignee */
	value: Schema.Union([Scalar, Schema.Null, Schema.Array(Scalar).check(Schema.isMaxLength(50))]),
})
export type Filter = typeof Filter.Type

export const Measure = Schema.Union([
	Schema.Struct({ count: Schema.Literal(true) }),
	Schema.Struct({ sum: Column }),
	Schema.Struct({ avg: Column }),
])

export const Question = Schema.Struct({
	view: Schema.Union([LakeView, GoneView]),
	filters: Schema.Array(Filter).check(Schema.isMaxLength(10)),
	/** a column to split the answer by */
	group: Schema.optional(Column),
	/** a time bucket to split it by */
	bucket: Schema.optional(Schema.Literals(["day", "week"])),
	/** the time column the bucket reads, the view's first when left out; what has no such time is left out */
	when: Schema.optional(Column),
	measure: Measure,
	order: Schema.Literals(["value_desc", "value_asc", "label"]),
	limit: Schema.Int.check(Schema.isGreaterThan(0)),
	shape: Schema.Literals(["table", "number", "bar", "line"]),
})
export type Question = typeof Question.Type

/** The most rows an agent is answered when it says no limit. */
const ASKED_ROWS = 100

/**
 * A question as an agent asks it at the door: the same one, with what a chart alone needs left out
 * and the rest filled in. What it may name is written from the lake itself, so the two never differ.
 */
export const QuestionAsked = Schema.Struct({
	view: LakeView.annotate({
		description: `What is counted, and its columns: ${Object.entries(LAKE)
			.map(
				([view, columns]) =>
					`${view} (${Object.entries(columns)
						.map(([column, kind]) => `${column} ${kind}`)
						.join(", ")})`,
			)
			.join(
				"; ",
			)}. A project, a milestone, a cycle and an automation are their ids, a person their email. finished_at is the last move to done, for an issue that is done now. amount is in dollars, unknown where the model had no price, and billed is own_plan for work on a person's own plan, which has tokens and no amount`,
	}),
	filters: Schema.optional(Question.fields.filters).annotate({
		description:
			'All must hold, such as {"column": "status", "op": "eq", "value": "done"}. in takes a list; since takes a number of days before now, on a time column; eq or ne with null asks whether anything is there; a time is milliseconds since 1970',
	}),
	group: Schema.optional(Column).annotate({ description: "A text column to split the answer by" }),
	bucket: Schema.optional(Schema.Literals(["day", "week"])).annotate({
		description:
			"Splits it by when, on the view's first time column or the one `when` names. With group, by both",
	}),
	when: Schema.optional(Column).annotate({
		description:
			"The time column a bucket reads, such as finished_at. A record with no such time is left out",
	}),
	measure: Schema.optional(Measure).annotate({
		description: "The count when left out; sum and avg take a number column, where a view has one",
	}),
	order: Schema.optional(Question.fields.order).annotate({
		description: "value_desc when left out; label is by name, or by when",
	}),
	limit: Schema.optional(
		Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: MOST_ROWS })),
	).annotate({ description: `How many rows, ${ASKED_ROWS} when left out` }),
})
export type QuestionAsked = typeof QuestionAsked.Type

/** The question an agent's asking stands for. */
export const questionOf = (asked: QuestionAsked): Question => ({
	...asked,
	filters: asked.filters ?? [],
	measure: asked.measure ?? { count: true },
	order: asked.order ?? "value_desc",
	limit: asked.limit ?? ASKED_ROWS,
	shape: "table",
})

/** The language of the fenced code block that is a live chart in a doc's text. */
export const CHART_BLOCK = "kira-chart"

/** What that block holds, as JSON: a title, how it is drawn, and a question as an agent asks one. */
const ChartAsked = Schema.Struct({
	title: Schema.String.check(Schema.isMaxLength(200), Schema.isPattern(/\S/u)),
	shape: Schema.optional(Question.fields.shape),
	...QuestionAsked.fields,
})
const readChart = Schema.decodeUnknownOption(Schema.fromJsonString(ChartAsked), {
	// a filter under a mistyped name would draw another answer than the one that was meant
	onExcessProperty: "error",
})

/** The chart a block's text asks for; none when it can't be read as one. */
export const chartAsked = (
	text: string,
): Option.Option<{ readonly title: string; readonly question: Question }> =>
	Option.map(readChart(text), ({ title, shape, ...asked }) => ({
		title,
		question: { ...questionOf(asked), shape: shape ?? "bar" },
	}))

/**
 * One row of an answer: its bucket or group, the group within a bucket, and the measure: null when
 * nothing there had one. `unpriced` is how many model requests in it had no price, which an amount
 * leaves out: so it is never less for want of a price without saying so.
 */
export const Answer = Schema.Struct({
	label: Schema.NullOr(Schema.String),
	series: Schema.NullOr(Schema.String),
	value: Schema.NullOr(Schema.Finite),
	unpriced: Schema.Int.pipe(Schema.withDecodingDefaultKey(Effect.succeed(0))),
})
export type Answer = typeof Answer.Type

/** A view's columns and their kinds, in the order the lake names them. */
export const columnsIn = (view: AskedView): ReadonlyArray<readonly [string, Kind]> =>
	view === GoneView.literal ? [] : Object.entries(LAKE[view])

const OPS = { eq: "=", ne: "!=", lt: "<", gt: ">" } as const

/** The view's column of that name and kind, or a refusal that names it. */
const columnOf = (view: LakeView, name: string, kinds?: ReadonlyArray<Kind>): string => {
	const kind = columnsIn(view).find(([column]) => column === name)?.[1]
	if (kind === undefined) {
		throw refusal("BadInput", `${view} has no column ${name}.`)
	}
	if (kinds !== undefined && !kinds.includes(kind)) {
		throw refusal("BadInput", `${name} is a ${kind} column: it can't be used so.`)
	}
	return `"${name}"`
}

/** The view's columns that say when: what a bucket may group by. */
export const timesIn = (view: AskedView): ReadonlyArray<string> =>
	columnsIn(view).flatMap(([column, kind]) => (kind === "time" || kind === "day" ? [column] : []))

const isDayColumn = (view: LakeView, quoted: string | null): boolean =>
	columnsIn(view).some(([column, kind]) => kind === "day" && `"${column}"` === quoted)

const MOST_OFFSET = 14 * 60
export const QuestionOffset = Schema.Int.check(
	Schema.isBetween({ minimum: -MOST_OFFSET, maximum: MOST_OFFSET }),
)
const minutesFromUtc = (offset: number) =>
	Math.max(-MOST_OFFSET, Math.min(MOST_OFFSET, Math.trunc(offset)))

/** Each filter as a condition on the view's checked columns, its values pushed to `binds`. */
const whereOf = (
	view: LakeView,
	filters: ReadonlyArray<Filter>,
	now: number,
	offset: number,
	binds: Array<Bind>,
): ReadonlyArray<string> => [
	// a chat with a bot is kept beside the coding sessions, and is none
	...(view === "lake_sessions" ? ["id IN (SELECT id FROM code_sessions WHERE bot IS NULL)"] : []),
	...filters.map((filter) => {
		if (filter.op === "since") {
			if (typeof filter.value !== "number") {
				throw refusal("BadInput", "since takes a number of days.")
			}
			const column = columnOf(view, filter.column, ["time", "day"])
			if (isDayColumn(view, column)) {
				// Calendar dates are stored as UTC midnights. Only the reader's today needs the offset.
				const today = Math.floor((now + minutesFromUtc(offset) * 60_000) / DAY) * DAY
				binds.push(today - filter.value * DAY, today)
				return `${column} > ? AND ${column} <= ?`
			}
			binds.push(now - filter.value * DAY)
			return `${column} >= ?`
		}
		const column = columnOf(view, filter.column)
		if (filter.op === "in") {
			const given = filter.value
			if (given === null) {
				throw refusal("BadInput", "in takes at least one value.")
			}
			const values = typeof given === "object" ? given : [given]
			if (values.length === 0) {
				throw refusal("BadInput", "in takes at least one value.")
			}
			// one bound value however many there are, read back as a set: a deployed board binds at
			// most 100 values in one statement, and a question may send 500
			binds.push(JSON.stringify(values))
			return `${column} IN (SELECT value FROM json_each(?))`
		}
		const one = filter.value
		if (one === null) {
			if (filter.op !== "eq" && filter.op !== "ne") {
				throw refusal("BadInput", `${filter.op} takes one value.`)
			}
			return `${column} IS ${filter.op === "eq" ? "" : "NOT "}NULL`
		}
		if (typeof one === "object") {
			throw refusal("BadInput", `${filter.op} takes one value.`)
		}
		binds.push(one)
		return `${column} ${OPS[filter.op]} ?`
	}),
]

/**
 * A measure of automations' runs, where one row may stand for many whose own rows are gone: each
 * row counts as the runs it stands for, and its length as that of those that have one.
 */
const weighed = (column: string | null, mean: boolean): string =>
	column === null
		? "COALESCE(SUM(runs), 0)"
		: `ROUND(SUM(${column} * timed)${mean ? " / SUM(timed)" : ""}, 6)`

/** A question compiled: one SELECT, and the values it binds in order. */
export interface Compiled {
	readonly query: string
	readonly binds: ReadonlyArray<Bind>
}

/** Days and weeks are the asker's own: their minutes from UTC, a whole number within a day. */
const shiftOf = (offset: number): string => `'${minutesFromUtc(offset)} minutes'`
const Span = Schema.Struct({ start: Schema.Int, end: Schema.Int })

/** Read only days with data. Gaps cost nothing and a change within a day is located to its minute.
 * Only numeric instants and offsets from the board and clock enter the expression. */
const localShift = (
	sql: Sql,
	view: LakeView,
	time: string,
	zone: string,
	fallback: number,
	condition: string,
	binds: ReadonlyArray<Bind>,
) => {
	const spans = rows(
		sql,
		Span,
		`SELECT MIN(${time}) AS start, MAX(${time}) AS end FROM ${view} ${condition} GROUP BY ${time} / ${DAY} ORDER BY start`,
		...binds,
	)
	return shiftsOf(time, zone, fallback, spans)
}

/** Usage reads up to 90 days. Work out its offsets without a second read of the charges. */
export const dayOf = (
	time: string,
	offset: number,
	from: number,
	to: number,
	zone?: string,
): string => {
	const shift =
		zone === undefined || zone === "UTC" || !isZone(zone)
			? shiftOf(offset)
			: shiftsOf(
					time,
					zone,
					offset,
					Array.from({ length: Math.ceil((to - from) / DAY) }, (_, i) => {
						const start = from + i * DAY
						return { start, end: Math.min(start + DAY, to) - 1 }
					}),
				)
	return `date(${time} / 1000, 'unixepoch', ${shift})`
}

const shiftsOf = (
	time: string,
	zone: string,
	fallback: number,
	spans: ReadonlyArray<typeof Span.Type>,
) => {
	const offset = (at: number) => minutesIn(zone, at) ?? fallback
	let current = offset(spans[0]?.start ?? 0)
	const cases: Array<string> = []
	const change = (at: number, next: number) => {
		if (next !== current) {
			cases.push(`WHEN ${time} < ${at} THEN ${shiftOf(current)}`)
			current = next
		}
	}
	for (const { start, end } of spans) {
		change(start, offset(start))
		const last = start === end ? current : offset(end)
		if (last !== current) {
			let low = Math.floor(start / 60_000)
			let high = Math.floor(end / 60_000)
			while (high - low > 1) {
				const middle = Math.floor((low + high) / 2)
				if (offset(middle * 60_000) === current) {
					low = middle
				} else {
					high = middle
				}
			}
			change(high * 60_000, last)
		}
	}
	return cases.length === 0
		? shiftOf(current)
		: `CASE ${cases.join(" ")} ELSE ${shiftOf(current)} END`
}

/** Check all column names before reading the view. Values from the question are always bound. */
export const compile = (
	question: unknown,
	now: number,
	offset = 0,
	local?: { readonly sql: Sql; readonly zone: string },
): Compiled => {
	if (!Schema.is(Question)(question)) {
		throw refusal(
			"BadInput",
			"That isn't a question: a view, filters, a measure, an order, a limit and a shape.",
		)
	}
	if (question.limit > MOST_ROWS) {
		throw refusal("BadInput", `A question answers at most ${MOST_ROWS} rows.`)
	}
	const { view } = question
	if (view === GoneView.literal) {
		throw refusal("BadInput", GONE_VIEW_WORDS)
	}
	const binds: Array<Bind> = []
	const where = whereOf(view, question.filters, now, offset, binds)
	const { measure } = question
	const measured = "count" in measure ? null : "sum" in measure ? measure.sum : measure.avg
	// a sum of dollars is kept to the millionth they are priced in
	const over = measured === null ? null : columnOf(view, measured, ["number", "money"])
	const value =
		view === "lake_runs"
			? weighed(over, "avg" in measure)
			: over === null
				? "COUNT(*)"
				: `ROUND(${"sum" in measure ? "SUM" : "AVG"}(${over}), 6)`
	const priced = columnsIn(view).some(([column, kind]) => column === measured && kind === "money")
	// a number is one figure for the whole question: what it would split by is not asked
	const whole = question.shape === "number"
	const time =
		question.bucket === undefined || whole
			? null
			: columnOf(view, question.when ?? timesIn(view)[0] ?? "", ["time", "day"])
	const dated = isDayColumn(view, time)
	const condition = whereAll(time === null ? where : [...where, `${time} IS NOT NULL`])
	const shift =
		time !== null && !dated && local !== undefined && local.zone !== "UTC" && isZone(local.zone)
			? localShift(local.sql, view, time, local.zone, offset, condition, binds)
			: shiftOf(offset)
	const moment = `${time} / 1000, 'unixepoch'${dated ? "" : `, ${shift}`}`
	const bucket =
		time === null
			? null
			: question.bucket === "day"
				? `date(${moment})`
				: `strftime('%G-W%V', ${moment})`
	const group =
		question.group === undefined || whole ? null : columnOf(view, question.group, ["text"])
	const label = bucket ?? group
	const series = bucket !== null && group !== null ? group : null
	const by = label === null ? "" : series === null ? "1" : "1, 2"
	const query = [
		`SELECT ${label ?? "NULL"} AS label, ${series ?? "NULL"} AS series, ${value} AS value, ${priced ? "SUM(unpriced)" : "0"} AS unpriced FROM ${view}`,
		condition,
		by.length === 0 ? "" : `GROUP BY ${by}`,
		by.length === 0
			? ""
			: question.order === "label"
				? `ORDER BY ${by}`
				: `ORDER BY value ${question.order === "value_desc" ? "DESC" : "ASC"}, label`,
		"LIMIT ?",
	]
		.filter((part) => part !== "")
		.join(" ")
	binds.push(question.limit)
	return { query, binds }
}

/** Asks a question of the lake; `offset` is the asker's minutes from UTC, for its days and weeks. */
export const ask = (
	sql: Sql,
	question: Question,
	now: number,
	offset = 0,
	zone?: string,
): ReadonlyArray<Answer> => {
	const { query, binds } = compile(
		question,
		now,
		offset,
		zone === undefined ? undefined : { sql, zone },
	)
	return rows(
		sql,
		Schema.Struct({
			label: Schema.NullOr(Schema.Union([Schema.String, Schema.Finite])),
			series: Schema.NullOr(Schema.String),
			value: Schema.NullOr(Schema.Finite),
			unpriced: Schema.NullOr(Schema.Int),
		}),
		query,
		...binds,
	).map((row) => ({
		...row,
		label: row.label === null ? null : String(row.label),
		unpriced: row.unpriced ?? 0,
	}))
}

/** The lake's views whose rows are records, each with the type of record it holds. */
export const RECORD_VIEWS = { lake_issues: "issue", lake_sessions: "code_session" } as const
export const RecordView = Schema.Literals(["lake_issues", "lake_sessions"])
export type RecordView = typeof RecordView.Type

/** All queue candidates. Each caller bounds the result after applying its eligibility rules. */
export const compileIds = (
	view: RecordView,
	filters: ReadonlyArray<Filter>,
	now: number,
): Compiled => {
	const binds: Array<Bind> = []
	const where = whereOf(view, filters, now, 0, binds)
	return {
		query: `SELECT id, created_at FROM ${view} ${whereAll(where)}`,
		binds,
	}
}
