import { Schema } from "effect"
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

type Kind = "text" | "number" | "time"

/** Each view's columns, by kind; the first time column is what a bucket groups by. */
/** The lake's views, each its columns by kind. */
type Lake = Readonly<Record<string, Readonly<Record<string, Kind>>>>

const LAKE = {
	lake_issues: {
		status: "text",
		priority: "text",
		assignee: "text",
		project: "text",
		created_at: "time",
		updated_at: "time",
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
} satisfies Lake

export const LakeView = Schema.Literals(["lake_issues", "lake_sessions", "lake_changes"])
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
	/** a time bucket to split it by, on the view's time column */
	bucket: Schema.optional(Schema.Literals(["day", "week"])),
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
			.join("; ")}. A project is its id, a person their email`,
	}),
	filters: Schema.optional(Question.fields.filters).annotate({
		description:
			'All must hold, such as {"column": "status", "op": "eq", "value": "done"}. in takes a list; since takes a number of days before now, on a time column; eq or ne with null asks whether anything is there; a time is milliseconds since 1970',
	}),
	group: Schema.optional(Column).annotate({ description: "A text column to split the answer by" }),
	bucket: Schema.optional(Schema.Literals(["day", "week"])).annotate({
		description: "Splits it by when, on the view's first time column. With group, by both",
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

/** One row of an answer: its bucket or group, the group within a bucket, and the measure. */
export const Answer = Schema.Struct({
	label: Schema.NullOr(Schema.String),
	series: Schema.NullOr(Schema.String),
	value: Schema.Finite,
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

/** The view's time column, which a bucket groups by and `since` filters on. */
const timeOf = (view: LakeView) => {
	const found = columnsIn(view).find(([, kind]) => kind === "time")?.[0]
	if (found === undefined) {
		throw refusal("BadInput", `${view} has no time to bucket by.`)
	}
	return `"${found}"`
}

/** Each filter as a condition on the view's checked columns, its values pushed to `binds`. */
const whereOf = (
	view: LakeView,
	filters: ReadonlyArray<Filter>,
	now: number,
	binds: Array<Bind>,
): ReadonlyArray<string> => [
	// a chat with a bot is kept beside the coding sessions, and is none
	...(view === "lake_sessions" ? ["id IN (SELECT id FROM code_sessions WHERE bot IS NULL)"] : []),
	...filters.map((filter) => {
		if (filter.op === "since") {
			if (typeof filter.value !== "number") {
				throw refusal("BadInput", "since takes a number of days.")
			}
			binds.push(now - filter.value * DAY)
			return `${columnOf(view, filter.column, ["time"])} >= ?`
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

/** A question compiled: one SELECT, and the values it binds in order. */
export interface Compiled {
	readonly query: string
	readonly binds: ReadonlyArray<Bind>
}

/**
 * A question as one SELECT and its bound values: every name checked, every value bound. It takes
 * whatever it is sent and checks it is a question first: a saved chart may be from an older build.
 */
/** The most minutes any place is from UTC. */
const MOST_OFFSET = 14 * 60

export const compile = (question: unknown, now: number, offset = 0): Compiled => {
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
	const where = whereOf(view, question.filters, now, binds)
	const measure =
		"count" in question.measure
			? "COUNT(*)"
			: "sum" in question.measure
				? `COALESCE(SUM(${columnOf(view, question.measure.sum, ["number"])}), 0)`
				: `COALESCE(AVG(${columnOf(view, question.measure.avg, ["number"])}), 0)`
	// days and weeks are the asker's own: their minutes from UTC, a whole number within a day
	const shift = `'${Math.max(-MOST_OFFSET, Math.min(MOST_OFFSET, Math.trunc(offset)))} minutes'`
	// a number is one figure for the whole question: what it would split by is not asked
	const whole = question.shape === "number"
	const bucket =
		question.bucket === undefined || whole
			? null
			: question.bucket === "day"
				? `date(${timeOf(view)} / 1000, 'unixepoch', ${shift})`
				: `strftime('%Y-W%W', ${timeOf(view)} / 1000, 'unixepoch', ${shift})`
	const group =
		question.group === undefined || whole ? null : columnOf(view, question.group, ["text"])
	const label = bucket ?? group
	const series = bucket !== null && group !== null ? group : null
	const by = [label, series].filter((each) => each !== null)
	const query = [
		`SELECT ${label ?? "NULL"} AS label, ${series ?? "NULL"} AS series, ${measure} AS value FROM ${view}`,
		whereAll(where),
		by.length === 0 ? "" : `GROUP BY ${by.join(", ")}`,
		by.length === 0
			? ""
			: question.order === "label"
				? `ORDER BY ${by.join(", ")}`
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
): ReadonlyArray<Answer> => {
	const { query, binds } = compile(question, now, offset)
	return rows(
		sql,
		Schema.Struct({
			label: Schema.NullOr(Schema.Union([Schema.String, Schema.Finite])),
			series: Schema.NullOr(Schema.String),
			value: Schema.Finite,
		}),
		query,
		...binds,
	).map((row) => ({ ...row, label: row.label === null ? null : String(row.label) }))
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
	const where = whereOf(view, filters, now, binds)
	return {
		query: `SELECT id, created_at FROM ${view} ${whereAll(where)}`,
		binds,
	}
}
