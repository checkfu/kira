import * as stylex from "@stylexjs/stylex"
import type { Chart as SavedChart, ChartAnswered } from "@kira/board/Dashboards"
import { Charts as SavedCharts } from "@kira/board/Dashboards"
import { Answer, LakeView, Question, timesIn } from "@kira/board/Questions"
import { Option, Schema } from "effect"
import { Command, Head, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { keptDrawn } from "./Drawn.ts"
import { columnWords } from "@kira/board/ChartWords"
import {
	blankQuestion,
	EXAMPLES,
	groupsOf,
	measuresOf,
	timeColumnOf,
	VIEWS,
} from "./dashboard/Charts.ts"
import { figuresOf, NAMES_READ } from "./dashboard/Figure.ts"
import {
	AskQuestion,
	DashboardOf,
	offsetHere,
	EditDashboard,
	failureText,
	readFailed,
	refusedAs,
	settledAs,
} from "./Kira.ts"
import { lookingOf, lookingSource } from "./Looking.ts"
import { NoSuchPage } from "./NoSuchPage.ts"
import { NotLoaded } from "./NotLoaded.ts"
import { record } from "./RecordPage.ts"
import * as Save from "./Save.ts"
import { dashboardsHref } from "./routes.ts"
import { Page } from "./ui/uicontext/components/AppFrame.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { Dialog, DialogBody } from "./ui/uicontext/components/Dialog.ts"
import { EmptyState } from "./ui/uicontext/components/EmptyState.ts"
import { FormField, Input, Select } from "./ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { SegmentedControl } from "./ui/uicontext/components/SegmentedControl.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, corner, density, font } from "./ui/uicontext/components/tokens.stylex.ts"
import { stillOpen } from "./StillOpen.ts"

// One dashboard: its title and its charts, each a question asked of the lake and drawn as bars, a
// line, one number or a table. A person adds a chart from an example or from nothing, picks what it
// asks with the editor's controls and sees the answer as they go; saving sets the charts whole, one
// line of history. Nothing a person types here is SQL: the board checks every name it is sent.

const styles = stylex.create({
	grid: {
		display: "grid",
		gridTemplateColumns: "repeat(auto-fill, minmax(340px, 1fr))",
		gap: 16,
	},
	card: {
		display: "flex",
		flexDirection: "column",
		gap: 8,
		minWidth: 0,
		padding: 16,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: corner.card,
	},
	cardHead: { display: "flex", alignItems: "center", gap: 8, minHeight: density.control },
	cardTitle: {
		flexGrow: 1,
		minWidth: 0,
		margin: 0,
		fontSize: font.base,
		fontWeight: 500,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
	},
	failed: { margin: 0, fontSize: font.base, color: color.muted },
	editor: {
		display: "flex",
		flexDirection: "column",
		gap: 12,
		margin: 0,
		padding: 0,
		borderWidth: 0,
		minInlineSize: 0,
	},
	pickers: { display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: 12 },
	preview: { minHeight: 160 },
	frame: { flex: 1, minHeight: 0, display: "flex", flexDirection: "column" },
	// a dashboard uses the page's whole width: charts sit side by side as it allows
	head: {
		display: "flex",
		flexDirection: "column",
		gap: 16,
		flex: 1,
		minHeight: 0,
		overflowY: "auto",
		paddingBlock: 24,
		paddingInline: 32,
	},
})

/**
 * Where the chart in the editor goes. A new one goes after whatever is there as it is saved. A
 * changed one replaces the chart at `index` among the charts as they stood when its editor opened
 * (`seen`, as stored text): the page re-reads while the editor is open, and by then a teammate may
 * have removed or changed a chart, so the same index among the newer charts can be another chart.
 * A save from `seen` is refused by the board when the charts have changed since.
 */
const Place = Schema.Union([
	Schema.TaggedStruct("New", { example: Schema.Int }),
	Schema.TaggedStruct("At", { index: Schema.Int, seen: Schema.String }),
])

/** The charts a changed chart's editor opened on, read back from their stored text. */
const seenCharts = (
	seen: string,
	otherwise: ReadonlyArray<SavedChart>,
): ReadonlyArray<SavedChart> =>
	Option.getOrElse(Schema.decodeOption(Schema.fromJsonString(SavedCharts))(seen), () => otherwise)

/** The chart being made or changed: its place, its words, its question, its answer. */
const Editing = Schema.Struct({
	place: Place,
	title: Schema.String,
	question: Question,
	answers: Schema.NullOr(Schema.Array(Answer)),
	save: Save.SaveField,
})
type Editing = typeof Editing.Type

const DashboardMessage = UiSchema.TaggedEnum({
	TypedTitle: { title: Schema.String },
	ChangedTitle: { title: Schema.String },
	TitleSaved: { reason: Schema.NullOr(Schema.String) },
	ClickedAdd: {},
	ClickedChart: { index: Schema.Int },
	ClickedRemove: { index: Schema.Int },
	PickedExample: { value: Schema.String },
	TypedChartTitle: { title: Schema.String },
	PickedView: { value: Schema.String },
	PickedGroup: { value: Schema.String },
	PickedBucket: { value: Schema.String },
	PickedMeasure: { value: Schema.String },
	PickedSince: { value: Schema.String },
	PickedWhen: { value: Schema.String },
	PickedShape: { value: Schema.String },
	Asked: { answers: Schema.NullOr(Schema.Array(Answer)), reason: Schema.NullOr(Schema.String) },
	ClickedSave: {},
	ClosedEditor: {},
	/** Archive, or Restore an archived one */
	ToggledArchived: {},
	Settled: { reason: Schema.NullOr(Schema.String) },
	/** the editor's chart was kept, or was not and why */
	ChartSaved: { reason: Schema.NullOr(Schema.String) },
})

const SHAPES = [
	{ value: "bar", label: "Bars" },
	{ value: "line", label: "Line" },
	{ value: "number", label: "Number" },
	{ value: "table", label: "Table" },
] as const

const SINCE = [
	{ value: "", label: "All time" },
	{ value: "7", label: "Last 7 days" },
	{ value: "30", label: "Last 30 days" },
	{ value: "90", label: "Last 90 days" },
] as const

/** A question with its view changed: what the new view lacks is dropped, its time filter kept. */
const withView = (question: Question, view: LakeView): Question => {
	const since = question.filters.find((filter) => filter.op === "since")
	const time = timeColumnOf({ view })
	return {
		...blankQuestion(view),
		shape: question.shape,
		filters: since !== undefined && time !== undefined ? [{ ...since, column: time }] : [],
	}
}

/** How long ago a question reaches back, in days, as its `since` filter says: "" for all time. */
const sinceOf = (question: Question): string => {
	const since = question.filters.find((filter) => filter.op === "since")
	return since === undefined ? "" : String(since.value)
}

/** A question as the editor's measure picker holds it: "count", "sum:count". */
const measureValue = (question: Question): string =>
	"count" in question.measure
		? "count"
		: "sum" in question.measure
			? `sum:${question.measure.sum}`
			: `avg:${question.measure.avg}`

const isView = Schema.is(LakeView)

/** One dashboard, its charts answered. */
export const DashboardPage = Html.component({
	name: "DashboardPage",
	props: Schema.Struct({ id: Schema.String }),
	model: Schema.Struct({
		title: Schema.NullOr(
			Schema.Struct({ was: Schema.String, words: Schema.String, save: Save.Save }),
		),
		editing: Schema.NullOr(Editing),
		error: Schema.NullOr(Schema.String),
	}),
	message: DashboardMessage,
	restore: ({ title, editing, ...rest }) => ({
		...rest,
		title: title && { ...title, save: Save.restored(title.save) },
		editing: editing && { ...editing, save: Save.restored(editing.save) },
	}),
	reads: { looking: lookingSource },
	queries: {
		dashboard: {
			query: DashboardOf,
			args: ({ props }) => ({ id: props.id, offset: offsetHere() }),
		},
		...NAMES_READ,
	},
}).make({
	init: () => ({ title: null, editing: null, error: null }),
	update: ($, message) => {
		const got = Option.getOrUndefined(stillOpen($.queries.dashboard))
		const saved: ReadonlyArray<SavedChart> = got?.dashboard.charts ?? []
		/** Sets the editor's question and asks it again, for the preview. */
		const asking = (editing: Editing, question: Question) =>
			$.evolve({ editing: { ...editing, question, answers: null, save: Save.IDLE } }).run(
				AskQuestion.make({ question, offset: offsetHere() }).pipe(
					Command.match({
						onSuccess: (answers) => DashboardMessage.Asked({ answers, reason: null }),
						onFailure: (failure) =>
							DashboardMessage.Asked({ answers: null, reason: failureText(failure) }),
					}),
				),
			)
		const naming = $.model.title
		const editing = $.model.editing?.save._tag === "Saving" ? null : $.model.editing
		/** The charts set whole: what this page read, changed by `change`. */
		const setCharts = (change: (charts: ReadonlyArray<SavedChart>) => ReadonlyArray<SavedChart>) =>
			got === undefined
				? $.model
				: $.evolve({ error: null, editing: null }).run(
						EditDashboard.make({
							id: $.props.id,
							field: "charts",
							was: JSON.stringify(saved),
							to: JSON.stringify(change(saved)),
						}).pipe(
							Command.match({
								onSuccess: () => DashboardMessage.Settled({ reason: null }),
								onFailure: (failure) => DashboardMessage.Settled({ reason: failureText(failure) }),
							}),
						),
					)
		return DashboardMessage.match(message, {
			TypedTitle: ({ title }) => {
				if (got === undefined || naming?.save._tag === "Saving") {
					return $.model
				}
				const was = naming?.save._tag === "Idle" ? naming.was : got.dashboard.title
				return $.evolve({ title: { was, words: title, save: Save.IDLE } })
			},
			ToggledArchived: () =>
				got === undefined
					? $.model
					: $.evolve({ error: null }).run(
							EditDashboard.make({
								id: $.props.id,
								field: "archived",
								was: got.dashboard.archived,
								to: !got.dashboard.archived,
							}).pipe(
								Command.match({
									onSuccess: () => DashboardMessage.Settled({ reason: null }),
									onFailure: (failure) =>
										DashboardMessage.Settled({ reason: failureText(failure) }),
								}),
							),
						),
			ChangedTitle: ({ title }) => {
				if (got === undefined || naming?.save._tag === "Saving") {
					return $.model
				}
				const was = naming?.was ?? got.dashboard.title
				const to = title.trim()
				return to === "" || to === was || to === got.dashboard.title
					? $.evolve({ title: null })
					: $.evolve({ title: { was, words: title, save: Save.SAVING }, error: null }).run(
							EditDashboard.make({ id: $.props.id, field: "title", was, to }).pipe(
								settledAs((reason) => DashboardMessage.TitleSaved({ reason })),
							),
						)
			},
			TitleSaved: ({ reason }) =>
				$.evolve({
					title:
						reason === null || naming === null ? null : { ...naming, save: Save.failed(reason) },
				}),
			ClickedAdd: () => {
				const start = EXAMPLES[0]
				const fresh: Editing = {
					place: { _tag: "New", example: 0 },
					title: start?.title ?? "Chart",
					question: start?.question ?? blankQuestion(),
					answers: null,
					save: Save.IDLE,
				}
				return asking(fresh, fresh.question)
			},
			ClickedChart: ({ index }) => {
				const chart = saved[index]
				return chart === undefined
					? $.model
					: asking(
							{
								place: { _tag: "At", index, seen: JSON.stringify(saved) },
								title: chart.title,
								question: chart.question,
								answers: null,
								save: Save.IDLE,
							},
							chart.question,
						)
			},
			ClickedRemove: ({ index }) => setCharts((charts) => charts.filter((_, at) => at !== index)),
			PickedExample: ({ value }) => {
				const index = Number(value)
				const example = EXAMPLES[index]
				return editing?.place._tag !== "New" || example === undefined
					? $.model
					: asking(
							{ ...editing, place: { _tag: "New", example: index }, title: example.title },
							example.question,
						)
			},
			TypedChartTitle: ({ title }) =>
				editing === null ? $.model : $.evolve({ editing: { ...editing, title } }),
			PickedView: ({ value }) =>
				editing === null || !isView(value)
					? $.model
					: asking(editing, withView(editing.question, value)),
			PickedGroup: ({ value }) => {
				if (editing === null) {
					return $.model
				}
				const { group: _, ...rest } = editing.question
				return asking(editing, value === "" ? rest : { ...rest, group: value })
			},
			PickedBucket: ({ value }) => {
				if (editing === null) {
					return $.model
				}
				const { bucket: _, ...rest } = editing.question
				// over time, the rows read in the order of the days
				return asking(
					editing,
					value === "day" || value === "week"
						? { ...rest, bucket: value, order: "label", limit: 1000 }
						: { ...rest, order: "value_desc", limit: 100 },
				)
			},
			PickedMeasure: ({ value }) => {
				if (editing === null) {
					return $.model
				}
				const [how, column] = value.split(":")
				const measure =
					how === "sum" && column !== undefined
						? { sum: column }
						: how === "avg" && column !== undefined
							? { avg: column }
							: { count: true as const }
				return asking(editing, { ...editing.question, measure })
			},
			PickedSince: ({ value }) => {
				if (editing === null) {
					return $.model
				}
				const time = timeColumnOf(editing.question)
				const others = editing.question.filters.filter((filter) => filter.op !== "since")
				return asking(editing, {
					...editing.question,
					filters:
						value === "" || time === undefined
							? others
							: [...others, { column: time, op: "since", value: Number(value) }],
				})
			},
			PickedWhen: ({ value }) => {
				if (editing === null) {
					return $.model
				}
				const { when: _, ...rest } = editing.question
				return asking(editing, {
					...rest,
					...(value === timeColumnOf(rest) ? {} : { when: value }),
					// how far back it reaches is by the same time
					filters: rest.filters.map((filter) =>
						filter.op === "since" ? { ...filter, column: value } : filter,
					),
				})
			},
			PickedShape: ({ value }) =>
				editing === null
					? $.model
					: asking(editing, {
							...editing.question,
							shape: value === "line" || value === "number" || value === "table" ? value : "bar",
						}),
			Asked: ({ answers, reason }) =>
				editing?.save._tag !== "Idle"
					? $.model
					: $.evolve({ editing: { ...editing, answers, save: Save.settled(reason) } }),
			ClickedSave: () => {
				if (editing === null) {
					return $.model
				}
				const chart: SavedChart = {
					title: editing.title.trim() === "" ? "Chart" : editing.title.trim(),
					question: editing.question,
				}
				const place = editing.place
				// from the charts the person was looking at: see `Place`
				const from: ReadonlyArray<SavedChart> =
					place._tag === "New" ? saved : seenCharts(place.seen, saved)
				const to =
					place._tag === "New"
						? [...from, chart]
						: from.map((each, index) => (index === place.index ? chart : each))
				// the editor stays open until the save is answered: refused, the chart is still the
				// person's to save again or copy from
				return got === undefined
					? $.model
					: $.evolve({ error: null, editing: { ...editing, save: Save.SAVING } }).run(
							EditDashboard.make({
								id: $.props.id,
								field: "charts",
								was: JSON.stringify(from),
								to: JSON.stringify(to),
							}).pipe(settledAs((reason) => DashboardMessage.ChartSaved({ reason }))),
						)
			},
			ChartSaved: ({ reason }) =>
				reason === null
					? $.evolve({ editing: null })
					: $.model.editing === null
						? $.evolve({ error: reason })
						: $.evolve({
								editing: {
									...$.model.editing,
									save: Save.failed(
										`${reason} Your chart is still here: close this to see the charts as they are now.`,
									),
								},
							}),
			ClosedEditor: () => (editing === null ? $.model : $.evolve({ editing: null })),
			Settled: ({ reason }) => $.evolve({ error: reason }),
		})
	},
	head: ({ queries }) => [
		Head.title(Option.getOrUndefined(stillOpen(queries.dashboard))?.dashboard.title ?? "Dashboard"),
	],
	view: keptDrawn((h, model) => {
		const got = Option.getOrUndefined(stillOpen(h.queries.dashboard))
		if (got === undefined && refusedAs(h.queries.dashboard, "NotFound")) {
			return NoSuchPage(h, { key: "no-such-dashboard", props: { what: "dashboard" } })
		}
		const drawn = figuresOf(h.queries)
		const cycles = Option.getOrElse(stillOpen(h.queries.cycles), () => [])
		// an archived one is only read: the board refuses a change to it
		const archived = got?.dashboard.archived === true
		const looking = lookingOf(h)
		const reads = archived || looking
		const card = (chart: ChartAnswered, index: number) =>
			h.article
				.key(String(index))
				.attrs({ "aria-label": chart.title, ...sx(styles.card) })
				.children(
					h.div.attrs(sx(styles.cardHead)).children(
						h.h2.attrs({ title: chart.title, ...sx(styles.cardTitle) }).children(chart.title),
						!reads &&
							Button(h, { size: "sm", emphasis: "ghost" })
								.attrs({ "aria-label": `Change ${chart.title}` })
								.on("click", DashboardMessage.ClickedChart({ index }))
								.children("Change"),
						!reads &&
							Button(h, { size: "sm", emphasis: "ghost" })
								.attrs({ "aria-label": `Remove ${chart.title}` })
								.on("click", DashboardMessage.ClickedRemove({ index }))
								.children("Remove"),
					),
					chart.failed !== null
						? h.p.attrs(sx(styles.failed)).children(chart.failed)
						: drawn(h, `chart:${index}`, chart.title, chart.question, chart.answers),
				)
		const editing = model.editing
		const question = editing?.question
		const start = editing?.place._tag === "New" ? editing.place.example : null
		const saving = editing?.save._tag === "Saving"
		const settings = h.fieldset
			.attrs({ "aria-label": "Chart settings", ...sx(styles.editor) })
			.disabled(saving)
		const editor = Dialog(h, {
			key: "editor",
			open: editing !== null,
			onOpenChange: (open) => (open ? undefined : DashboardMessage.ClosedEditor()),
			title: editing?.place._tag === "New" ? "Add a chart" : "Change the chart",
			description: "Pick what it counts, how it splits, and how it draws.",
			size: "lg",
			children: DialogBody(
				h,
				question === undefined || editing === null
					? null
					: settings.children(
							start !== null &&
								FormField(h, { id: "chart-example", label: "Start from" }, (attrs) =>
									Select(h, { size: "sm" })
										.attrs(attrs)
										.on("change", ({ value }) => DashboardMessage.PickedExample({ value }))
										.children(
											EXAMPLES.flatMap((example, at) =>
												// a workspace that plans in no cycles isn't offered a chart of them
												example.question.group === "cycle" && cycles.length === 0
													? []
													: h.option
															.key(String(at))
															.attrs({
																value: String(at),
																selected: at === start ? "" : undefined,
															})
															.children(example.title),
											),
										),
								),
							FormField(h, { id: "chart-title", label: "Title" }, (attrs) =>
								Input(h, { size: "sm" })
									.attrs(attrs)
									.value(editing.title)
									.on("input", ({ value }) => DashboardMessage.TypedChartTitle({ title: value })),
							),
							h.div.attrs(sx(styles.pickers)).children(
								FormField(h, { id: "chart-view", label: "Counts" }, (attrs) =>
									Select(h, { size: "sm" })
										.attrs(attrs)
										.value(question.view)
										.on("change", ({ value }) => DashboardMessage.PickedView({ value }))
										.children(
											// one saved on a source that is gone says so, until another is picked
											!VIEWS.some(({ view }) => view === question.view) &&
												h.option
													.key("gone")
													.attrs({ value: question.view })
													.children("No longer available"),
											VIEWS.map((each) =>
												h.option.key(each.view).attrs({ value: each.view }).children(each.label),
											),
										),
								),
								FormField(h, { id: "chart-measure", label: "Measure" }, (attrs) =>
									Select(h, { size: "sm" })
										.attrs(attrs)
										.value(measureValue(question))
										.on("change", ({ value }) => DashboardMessage.PickedMeasure({ value }))
										.children(
											[
												{ value: "count", label: "How many" },
												...measuresOf(question.view).flatMap((column) => [
													{
														value: `sum:${column}`,
														label: `Sum of ${columnWords(column).toLowerCase()}`,
													},
													{
														value: `avg:${column}`,
														label: `Average ${columnWords(column).toLowerCase()}`,
													},
												]),
											].map((each) =>
												h.option.key(each.value).attrs({ value: each.value }).children(each.label),
											),
										),
								),
								FormField(h, { id: "chart-group", label: "Split by" }, (attrs) =>
									Select(h, { size: "sm" })
										.attrs(attrs)
										.value(question.group ?? "")
										.on("change", ({ value }) => DashboardMessage.PickedGroup({ value }))
										.children(
											[
												{ value: "", label: "Nothing" },
												...groupsOf(question.view).flatMap((column) =>
													column === "cycle" && cycles.length === 0 && question.group !== "cycle"
														? []
														: [{ value: column, label: columnWords(column, question.view) }],
												),
											].map((each) =>
												h.option.key(each.value).attrs({ value: each.value }).children(each.label),
											),
										),
								),
								FormField(h, { id: "chart-since", label: "Reaching back" }, (attrs) =>
									Select(h, { size: "sm" })
										.attrs(attrs)
										.value(sinceOf(question))
										.on("change", ({ value }) => DashboardMessage.PickedSince({ value }))
										.children(
											SINCE.map((each) =>
												h.option.key(each.value).attrs({ value: each.value }).children(each.label),
											),
										),
								),
							),
							FormField(h, { id: "chart-bucket", label: "Over time", group: true }, (field) =>
								SegmentedControl(h, {
									key: "bucket",
									label: "Over time",
									size: "sm",
									value: question.bucket ?? "",
									options: [
										{ value: "", label: "No" },
										{ value: "day", label: "By day" },
										{ value: "week", label: "By week" },
									],
									onChange: (value) => DashboardMessage.PickedBucket({ value }),
									field,
								}),
							),
							timesIn(question.view).length > 1 &&
								(question.bucket !== undefined || sinceOf(question) !== "") &&
								FormField(h, { id: "chart-when", label: "By the date it was" }, (attrs) =>
									Select(h, { size: "sm" })
										.attrs(attrs)
										.value(timeColumnOf(question) ?? "")
										.on("change", ({ value }) => DashboardMessage.PickedWhen({ value }))
										.children(
											timesIn(question.view).map((column) =>
												h.option.key(column).attrs({ value: column }).children(columnWords(column)),
											),
										),
								),
							FormField(h, { id: "chart-shape", label: "Draw as", group: true }, (field) =>
								SegmentedControl(h, {
									key: "shape",
									label: "Draw as",
									size: "sm",
									value: question.shape,
									options: SHAPES.map((each) => ({ value: each.value, label: each.label })),
									onChange: (value) => DashboardMessage.PickedShape({ value }),
									field,
								}),
							),
							h.div
								.attrs({ "aria-label": "Preview", ...sx(styles.preview) })
								.children(
									editing.save._tag === "Failed"
										? InlineNotice(h, { tone: "danger", text: editing.save.why })
										: editing.answers === null
											? h.p.attrs(sx(styles.failed)).children("Asking…")
											: drawn(h, "preview", editing.title, question, editing.answers),
								),
						),
			),
			footer: [
				Button(h, { size: "sm", emphasis: "ghost" })
					.disabled(saving)
					.on("click", DashboardMessage.ClosedEditor())
					.children("Cancel"),
				Button(h, { size: "sm" })
					.disabled(saving)
					.on("click", DashboardMessage.ClickedSave())
					.children(saving ? "Saving…" : "Save chart"),
			],
		})
		const failed = readFailed(h.queries.dashboard)
		const title = got?.dashboard.title ?? "Dashboard"
		return Page(
			h,
			{
				trail: [{ label: "Dashboards", href: dashboardsHref("dashboards") }, { label: title }],
				heading: false,
				// with no charts yet, the empty state holds the one Add chart
				actions: got !== undefined && [
					!reads &&
						got.charts.length > 0 &&
						Button(h, { size: "sm" })
							.on("click", DashboardMessage.ClickedAdd())
							.children("Add chart"),
					!looking &&
						Button(h, { size: "sm", emphasis: "ghost" })
							.on("click", DashboardMessage.ToggledArchived())
							.children(archived ? "Restore" : "Archive"),
				],
			},
			h.div.attrs(sx(styles.frame)).children(
				failed
					? NotLoaded(h, { key: "not-loaded", props: { what: "this dashboard" } })
					: got === undefined
						? null
						: h.div.attrs(sx(styles.head)).children(
								h.textarea
									.attrs({
										"aria-label": "Title",
										rows: "1",
										...(reads || model.title?.save._tag === "Saving" ? { readonly: "" } : {}),
										...sx(record.field, record.title),
									})
									.value(model.title?.words ?? got.dashboard.title)
									.on("input", ({ value }) => DashboardMessage.TypedTitle({ title: value }))
									.on("change", ({ value }) => DashboardMessage.ChangedTitle({ title: value })),
								model.title?.save._tag === "Failed" &&
									InlineNotice(h, {
										tone: "danger",
										text: `Your title wasn't saved. ${model.title.save.why} Clear the field to use “${title}”.`,
									}),
								model.error !== null &&
									InlineNotice(h, { tone: "danger", text: model.error, comesIntoView: true }),
								archived &&
									InlineNotice(h, {
										text: `This dashboard is archived: it is left out of the list.${looking ? "" : " Restore brings it back."}`,
									}),
								got.charts.length === 0
									? EmptyState(h, {
											title: "No charts yet",
											hint: `A chart counts issues, sessions, changes, automation runs or what models cost, split as you like.${reads ? "" : " Start from an example."}`,
											art: "statuses",
											density: "comfortable",
											placement: "page",
											actions:
												!reads &&
												Button(h, { size: "sm" })
													.on("click", DashboardMessage.ClickedAdd())
													.children("Add chart"),
										})
									: h.div.attrs(sx(styles.grid)).children(got.charts.map(card)),
							),
			),
			editor,
		)
	}),
})
