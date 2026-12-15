import type { RunListed } from "@kira/board/Automations"
import { filteredAt } from "@kira/board/Automations"
import { ENDED } from "./AutomationWords.ts"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Head, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { causeWords, money } from "./AutomationPage.ts"
import { ago } from "./Dates.ts"
import { LIST_ROW } from "./Density.ts"
import { AutomationRunsOf, AutomationsOf, NOT_LOADED, readFailed } from "./Kira.ts"
import { NotLoaded } from "./NotLoaded.ts"
import { nowOf, nowSource } from "./Now.ts"
import { AppRoute, automationRunHref } from "./routes.ts"
import {
	RunField,
	RunFilterButton,
	RunFilterChips,
	RunFilterMenu,
	runFilterOf,
	runPicked,
	RunsChosen,
	runsChosenOf,
	runSearchOf,
	runsViewOf,
	Started,
	withoutField,
} from "./RunFilterBar.ts"
import type { RunsView } from "./RunFilterBar.ts"
import { runWhyWords } from "./RunSteps.ts"
import { Page } from "./ui/uicontext/components/AppFrame.ts"
import type { Glyph } from "./ui/uicontext/components/domain/Glyph.ts"
import type { Item, Property } from "./ui/uicontext/components/domain/Record.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { RecordList } from "./ui/uicontext/components/RecordList.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"

// Every automation's runs: those going first, the oldest first, then the newest ended. Each opens
// its own page, where its steps are read, and it is stopped, retried or run again. The address holds
// what the list is narrowed by.

const styles = stylex.create({
	list: { flex: 1, minHeight: 0, display: "flex", flexDirection: "column" },
})

/**
 * Where a run is as a mark, as an issue's status is: a full ring with a check when done, a cross
 * when it failed, half a ring while it runs, a quarter while it waits, an empty dashed ring while
 * queued, a slash when it was stopped or ran out of budget.
 */
export const runMark = (run: RunListed, label: string): Glyph => {
	if (run.state !== "ended") {
		return run.state === "running"
			? { _tag: "Ring", color: color.accent, progress: 0.5, label }
			: run.state === "waiting"
				? { _tag: "Ring", color: color.warning, progress: 0.25, label }
				: { _tag: "Ring", color: color.faint, progress: 0, dashed: true, label }
	}
	switch (run.endedHow) {
		case "done":
			return { _tag: "Ring", color: color.success, progress: 1, mark: "check", label }
		case "failed":
			return { _tag: "Ring", color: color.danger, progress: 1, mark: "cross", label }
		case "over_budget":
			return { _tag: "Ring", color: color.danger, progress: 1, mark: "slash", label }
		default:
			return { _tag: "Ring", color: color.faint, progress: 1, mark: "slash", label }
	}
}

/** What a run's state says, with a test's or a try's own word before it. */
// SEEN in the bug bash: the column said a step by its id ("Test to draft_reply") and a failure in
// the engine's own words ("Failed: The MCP server request failed: MCP HTTP status 502"). It says
// how the run went in a word or two; its page, one click away, says which step and why
const stateWords = (run: RunListed) =>
	`${run.only !== null ? "Test · " : run.dry ? "Try · " : ""}${runState(run)}`

/**
 * The list's fields. SEEN by the owner: each run's state was words alone, so a failed run read as
 * the one before it. The state is a select whose choices carry the run's mark
 */
const fieldsFor = (runs: ReadonlyArray<RunListed>): ReadonlyArray<Property> => [
	{
		key: "state",
		label: "State",
		kind: "select",
		readOnly: "Where it is, or how it ended",
		options: [...new Map(runs.map((run) => [stateWords(run), run])).entries()].map(
			([words, run]) => ({ value: words, label: words, glyph: runMark(run, words) }),
		),
	},
	{ key: "cause", label: "Cause", kind: "text", readOnly: "What started it" },
	{ key: "spent", label: "Spent", kind: "text", readOnly: "What it spent of its budget" },
	{ key: "when", label: "When", kind: "text", readOnly: "When it was started" },
]

/** Where a run is, in words: queued, running, waiting at a step, or how it ended. */
export const runState = (run: RunListed): string =>
	run.state === "ended"
		? run.endedHow === null
			? "Ended"
			: ENDED[run.endedHow]
		: run.state === "waiting"
			? "Waiting"
			: run.state === "running"
				? "Running"
				: "Queued"

const itemOf = (run: RunListed, now: number | null): Item => ({
	id: run.id,
	// its number first. SEEN: after a long title it was cut off at 390, and every row of one
	// automation read alike
	title: `#${run.number} · ${run.title}`,
	// why a failed run failed, after its title, muted: the state stays a word and its mark
	...(run.state === "ended" && run.endedHow === "done" && filteredAt(run.why) !== null
		? { note: "Filtered out" }
		: {}),
	...(run.state === "ended" && run.endedHow === "failed" && run.why !== null
		? // SEEN: the engine's own lines here (raw JSON, "Recovery strike budget exhausted"); the
			// run's page keeps them behind Details and says what this says
			{ note: runWhyWords({ why: run.why, inKira: run.inKira }) }
		: {}),
	href: automationRunHref(run.automation, run.number),
	values: {
		// a test or a try says so first; which step and why are on its own page
		state: stateWords(run),
		cause: causeWords(run.cause),
		spent: run.spent > 0 ? `${money(run.spent)} of ${money(run.budget)}` : "",
		when: ago(run.createdAt, now),
	},
})

export const RunsMessage = UiSchema.TaggedEnum({
	OpenedFilter: {},
	OpenedField: { field: RunField },
	ClosedFilter: {},
	TypedFilter: { query: Schema.String },
	PickedFilter: { value: Schema.String },
	RemovedField: { field: RunField },
	PickedDays: { started: Started },
	ClearedFilters: {},
	RequestedMore: {},
	Went: {},
})

/** What each view of the list is called, and says with nothing in it. */
const VIEWS: Readonly<Record<RunsView, { readonly title: string; readonly none: string }>> = {
	all: { title: "Runs", none: "No runs match" },
	failed: { title: "Failed runs", none: "No run has failed" },
	waiting: { title: "Runs waiting on you", none: "No run waits on you" },
}

/** The workspace's runs, going first, narrowed by what the address says. */
export const AutomationRunsPage = Html.component({
	name: "AutomationRunsPage",
	reads: { locale: localeSource, now: nowSource },
	props: Schema.Struct({ chosen: RunsChosen }),
	model: Schema.Struct({ menu: RunFilterMenu }),
	message: RunsMessage,
	queries: {
		runs: {
			query: AutomationRunsOf,
			args: ({ props }) => ({ filter: runFilterOf(props.chosen) }),
		},
		automations: { query: AutomationsOf, args: () => ({ archived: false }) },
		// an archived one's runs are still listed, so it can still be picked
		archived: { query: AutomationsOf, args: () => ({ archived: true }) },
	},
}).make({
	init: () => ({ menu: RunFilterMenu.Closed() }),
	update: ($, message) => {
		/** The address for what is chosen, in place of the one there: filters leave one step behind. */
		const chose = (chosen: RunsChosen, menu: RunFilterMenu) =>
			$.evolve({ menu }).run(
				Router.replace(AppRoute, AppRoute.AutomationRuns({ search: runSearchOf(chosen) })).pipe(
					Command.as(RunsMessage.Went()),
				),
			)
		return RunsMessage.match(message, {
			OpenedFilter: () => $.evolve({ menu: RunFilterMenu.Fields({ query: "" }) }),
			OpenedField: ({ field }) => $.evolve({ menu: RunFilterMenu.Values({ field, query: "" }) }),
			ClosedFilter: () => $.evolve({ menu: RunFilterMenu.Closed() }),
			TypedFilter: ({ query }) =>
				$.evolve({
					menu: (menu) =>
						RunFilterMenu.match(menu, {
							Closed: () => menu,
							Fields: () => RunFilterMenu.Fields({ query }),
							Values: ({ field }) => RunFilterMenu.Values({ field, query }),
						}),
				}),
			PickedFilter: ({ value }) => {
				const next = runPicked($.model.menu, $.props.chosen, value)
				return next.chosen === $.props.chosen
					? $.evolve({ menu: next.menu })
					: chose(next.chosen, next.menu)
			},
			RemovedField: ({ field }) =>
				chose(withoutField($.props.chosen, field), RunFilterMenu.Closed()),
			PickedDays: ({ started }) => chose({ ...$.props.chosen, started }, RunFilterMenu.Closed()),
			ClearedFilters: () => chose(runsChosenOf({}), RunFilterMenu.Closed()),
			RequestedMore: () =>
				Option.getOrUndefined(AsyncResult.value($.queries.runs))?.more._tag === "Available"
					? $.set($.model).loadMore("runs")
					: $.model,
			Went: () => $.model,
		})
	},
	head: ({ props }) => [Head.title(VIEWS[runsViewOf(runSearchOf(props.chosen))].title)],
	view: (h, model) => {
		const { chosen } = h.props
		const failed = readFailed(h.queries.runs)
		const now = nowOf(h)
		const loaded = Option.getOrUndefined(AsyncResult.value(h.queries.runs))
		const runs = loaded?.items ?? []
		const search = runSearchOf(chosen)
		const view = VIEWS[runsViewOf(search)]
		const narrowed = Object.keys(search).length > 0
		const automations = [h.queries.automations, h.queries.archived].flatMap((each) =>
			AsyncResult.getOrElse(each, () => []),
		)
		return Page(
			h,
			{
				trail: [{ label: view.title }],
				actions: RunFilterButton(h, {
					menu: model.menu,
					chosen,
					automations,
					messages: {
						opened: RunsMessage.OpenedFilter(),
						closed: RunsMessage.ClosedFilter(),
						typed: (query) => RunsMessage.TypedFilter({ query }),
						picked: (value) => RunsMessage.PickedFilter({ value }),
					},
				}),
			},
			RunFilterChips(h, {
				chosen,
				automations,
				removed: (field) => RunsMessage.RemovedField({ field }),
				reopened: (field) => RunsMessage.OpenedField({ field }),
				added: RunsMessage.OpenedFilter(),
				cleared: RunsMessage.ClearedFilters(),
				between: (started) => RunsMessage.PickedDays({ started }),
			}),
			h.div.attrs(sx(styles.list)).children(
				RecordList(h, {
					props: {
						pageKeys: true,
						rowHeight: LIST_ROW,
						label: view.title,
						heads: "Run",
						records: runs.map((run) => itemOf(run, now)),
						more: loaded?.more._tag === "Available",
						loading: AsyncResult.isInitial(h.queries.runs),
						fields: fieldsFor(runs),
						columns: [{ key: "state" }, { key: "cause" }, { key: "spent" }, { key: "when" }],
						barFields: false,
						noPeekButton: true,
						selectable: false,
						noun: { one: "run", other: "runs" },
						empty: failed
							? { title: "Couldn't load the runs", hint: NOT_LOADED, art: "statuses" }
							: narrowed
								? { title: view.none, art: "statuses" }
								: {
										title: "No runs yet",
										hint: "A run starts when an automation's trigger comes: a schedule, a webhook, a queue, or Run now on its page.",
										art: "statuses",
									},
					},
					onEmit: only({ RequestedMore: () => RunsMessage.RequestedMore() }),
					slots: {
						empty: failed ? NotLoaded(h, { key: "not-loaded", props: { what: "the runs" } }) : null,
					},
				}),
			),
		)
	},
})
