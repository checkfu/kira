import { Schema } from "effect"
import { personOnly } from "./People.ts"
import { ask, Question } from "./Questions.ts"
import type { Answer } from "./Questions.ts"
import type { Records, RecordType } from "./Records.ts"
import { isRefused, refusal } from "./Refused.ts"
import { any, Flag, rows } from "./Sql.ts"
import type { Sql, Value } from "./Sql.ts"
import { Description, Id, Title } from "./Values.ts"
import type { Actor } from "./Values.ts"

// Dashboards: a page of charts, each a saved question asked of the lake (Questions.ts). A
// dashboard is a record: its title, its description and its charts are fields, each change a
// line of history anyone can undo, and its charts are kept as one value. Only people make and
// change dashboards; anyone in the workspace reads them, bots too.

/** The most charts one dashboard holds. */
const CHARTS_MOST = 12

export const Chart = Schema.Struct({
	title: Title,
	question: Question,
})
export type Chart = typeof Chart.Type

export const Charts = Schema.Array(Chart).check(Schema.isMaxLength(CHARTS_MOST))
export type Charts = typeof Charts.Type

const readCharts = Schema.decodeUnknownOption(Schema.fromJsonString(Charts))
/** A dashboard's charts as stored: the JSON text of its `Charts`. */
const ChartsText = Schema.String.check(
	Schema.makeFilter((text: string) => readCharts(text)._tag === "Some"),
)

/**
 * Charts as stored, in one spelling: their fields in the schema's order. A writer's `was` is put in
 * the same spelling first, so the same charts read back and sent again always match.
 */
const canonicalText = (charts: string): string => {
	const read = readCharts(charts)
	return read._tag === "None" ? charts : JSON.stringify(Schema.encodeSync(Charts)(read.value))
}
const canonical = (charts: Value): Value =>
	typeof charts === "string" ? canonicalText(charts) : charts

export const Dashboard = Schema.Struct({
	id: Id,
	title: Title,
	description: Description,
	charts: Charts,
	archived: Schema.Boolean,
	createdBy: Schema.String,
	createdAt: Schema.Int,
	updatedAt: Schema.Int,
})
export type Dashboard = typeof Dashboard.Type

export const NewDashboard = Schema.Struct({
	id: Id,
	title: Title,
	description: Schema.optional(Description),
	charts: Schema.optional(Charts),
})
export type NewDashboard = typeof NewDashboard.Type

export const DashboardField = Schema.Literals(["title", "description", "charts", "archived"])
export type DashboardField = typeof DashboardField.Type

const FIELDS = {
	title: Title,
	description: Description,
	charts: ChartsText,
	archived: Schema.Boolean,
} satisfies Record<DashboardField, Schema.Codec<Value>>

export const dashboardType = (): RecordType => ({
	name: "dashboard",
	table: "dashboards",
	fields: FIELDS,
	mayChange: (_, actor) => personOnly("Dashboard", actor),
})

const Row = Schema.Struct({
	...Dashboard.fields,
	charts: Schema.fromJsonString(Charts),
	archived: Flag,
})
/** A stored row as a dashboard: its flag a boolean. */
const dashboardOf = (row: typeof Row.Type): Dashboard => ({ ...row, archived: row.archived === 1 })

const SELECT =
	"SELECT id, title, description, charts, archived, created_by AS createdBy, created_at AS createdAt, updated_at AS updatedAt FROM dashboards"

/** A chart with what its question answers now, or why it couldn't be asked. */
export const ChartAnswered = Schema.Struct({
	...Chart.fields,
	answers: Schema.Array(
		Schema.Struct({
			label: Schema.NullOr(Schema.String),
			series: Schema.NullOr(Schema.String),
			value: Schema.Finite,
		}),
	),
	/** why it couldn't be asked: a view changed under it, say; null when it was */
	failed: Schema.NullOr(Schema.String),
})
export type ChartAnswered = typeof ChartAnswered.Type

export const makeDashboards = (sql: Sql, records: Records) => {
	const read = (id: string): Dashboard | undefined =>
		rows(sql, Row, `${SELECT} WHERE id = ?`, id).map(dashboardOf)[0]
	const existing = (id: string): Dashboard => {
		const found = read(id)
		if (found === undefined) {
			throw refusal("NotFound")
		}
		return found
	}
	return {
		get: read,

		/** Dashboards, the newest first; archived ones only when asked for. */
		list: (archived = false): ReadonlyArray<Dashboard> =>
			rows(
				sql,
				Row,
				`${SELECT} WHERE archived = ? ORDER BY created_at DESC, id LIMIT 500`,
				archived ? 1 : 0,
			).map(dashboardOf),

		/** Makes a dashboard. Sent again with the same key, it answers the one made. */
		create: (given: NewDashboard, actor: Actor, key: string): Dashboard =>
			existing(
				records.once(key, () => {
					personOnly("Dashboard", actor)
					if (!Schema.is(NewDashboard)(given)) {
						throw refusal("BadInput")
					}
					if (any(sql, "SELECT 1 FROM dashboards WHERE id = ?", given.id)) {
						throw refusal("IdTaken")
					}
					const charts = canonicalText(JSON.stringify(given.charts ?? []))
					const description = given.description ?? ""
					sql.run(
						`INSERT INTO dashboards (id, title, description, charts, created_by, created_at, updated_at)
						VALUES (?, ?, ?, ?, ?, ?, ?)`,
						given.id,
						given.title,
						description,
						charts,
						actor.by,
						actor.at,
						actor.at,
					)
					records.created(
						"dashboard",
						given.id,
						{ title: given.title, description, charts },
						actor,
						key,
					)
					return given.id
				}),
			),

		/**
		 * Changes its title, its description, its charts (set whole, `was` what the writer read), or
		 * puts it away or back; see `Records.edit`.
		 */
		edit: (
			id: string,
			field: DashboardField,
			was: Value,
			to: Value,
			actor: Actor,
			key: string,
		): Dashboard =>
			existing(
				records.once(key, () => {
					personOnly("Dashboard", actor)
					records.edit(
						"dashboard",
						id,
						field,
						field === "charts" ? canonical(was) : was,
						field === "charts" ? canonical(to) : to,
						actor,
						key,
					)
					return id
				}),
			),

		/** A dashboard's charts, each with what it answers now. A question that fails says so. */
		answered: (dashboard: Dashboard, now: number, offset = 0): ReadonlyArray<ChartAnswered> =>
			dashboard.charts.map((chart) => {
				try {
					return { ...chart, answers: ask(sql, chart.question, now, offset), failed: null }
				} catch (error) {
					return {
						...chart,
						answers: [] as ReadonlyArray<Answer>,
						failed: isRefused(error) ? error.message : "It couldn't be asked just now.",
					}
				}
			}),
	}
}
export type Dashboards = ReturnType<typeof makeDashboards>
