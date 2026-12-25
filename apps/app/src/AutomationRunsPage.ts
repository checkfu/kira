import { ownKeysOf, ownKeysQuery } from "./OwnKeysHere.ts"
import type { RunListed } from "@kira/board/Automations"
import { keptDrawn } from "./Drawn.ts"
import { lifeOf, lifeWords } from "./AutomationWords.ts"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Head, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { filledColumns } from "./FilledColumns.ts"
import { runRing } from "./AutomationPage.ts"
import { causeWords, money } from "./AutomationPageWords.ts"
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
import type { Item, Property } from "./ui/uicontext/components/domain/Record.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { RecordList } from "./ui/uicontext/components/RecordList.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { stillOpen } from "./StillOpen.ts"

// Every automation's runs: those going first, the oldest first, then the newest ended. Each opens
// its own page, where its steps are read, and it is stopped, retried or run again. The address holds
// what the list is narrowed by.

const styles = stylex.create({
	list: { flex: 1, minHeight: 0, display: "flex", flexDirection: "column" },
})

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
			([words, run]) => ({ value: words, label: words, glyph: runRing(run, words) }),
		),
	},
	{ key: "cause", label: "Cause", kind: "text", readOnly: "What started it" },
	{ key: "spent", label: "Spent", kind: "text", readOnly: "What it spent of its budget" },
	{
		key: "when",
		label: "When",
		kind: "text",
		readOnly: "When it was started, or once it ended, when",
	},
]

/**
 * The time a run is listed by, which the board orders the list by too: a run still going, when it
 * was started; an ended one, when it ended. So the column reads in order down the list.
 */
export const listedAt = (run: Pick<RunListed, "state" | "createdAt" | "endedAt">): number =>
	run.state === "ended" ? (run.endedAt ?? run.createdAt) : run.createdAt

/** Where a run is, in words: queued, running, waiting at a step, or how it ended. */
const runState = (run: RunListed): string => lifeWords(lifeOf(run))

const itemOf = (run: RunListed, now: number | null): Item => ({
	id: run.id,
	// its number first. SEEN: after a long title it was cut off at 390, and every row of one
	// automation read alike
	title: `#${run.number} · ${run.title}`,
	// why a failed run failed, after its title, muted: the state stays a word and its mark
	...((life) => (life._tag === "Ended" && life.how === "filtered" ? { note: "Filtered out" } : {}))(
		lifeOf(run),
	),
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
		when: ago(listedAt(run), now),
	},
})

const RunsMessage = UiSchema.TaggedEnum({
	OpenedFilter: {},
	OpenedField: { field: RunField },
	ClosedFilter: {},
	TypedFilter: { query: Schema.String },
	PickedFilter: { value: Schema.String },
	RemovedField: { field: RunField },
	PickedDays: { started: Started },
	ClearedFilters: {},
	RequestedMore: {},
})

/** What each view of the list is called, and says with nothing in it. */
const VIEWS: Readonly<
	Record<RunsView, { readonly title: string; readonly none: string; readonly hint?: string }>
> = {
	all: { title: "Runs", none: "No runs match" },
	failed: { title: "Failed runs", none: "No run has failed" },
	waiting: {
		title: "Runs waiting on you",
		none: "No run waits on you",
		hint: "A run that asks for your yes waits here until you answer it.",
	},
}

/** The workspace's runs, going first, narrowed by what the address says. */
export const AutomationRunsPage = Html.component({
	name: "AutomationRunsPage",
	reads: { locale: localeSource, now: nowSource },
	props: Schema.Struct({ chosen: RunsChosen }),
	model: Schema.Struct({ menu: RunFilterMenu }),
	message: RunsMessage,
	queries: {
		preferences: ownKeysQuery,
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
					Command.asNoop,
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
				Option.getOrUndefined(stillOpen($.queries.runs))?.more._tag === "Available"
					? $.set($.model).loadMore("runs")
					: $.model,
		})
	},
	head: ({ props }) => [Head.title(VIEWS[runsViewOf(runSearchOf(props.chosen))].title)],
	view: keptDrawn((h, model) => {
		const { chosen } = h.props
		const failed = readFailed(h.queries.runs)
		const now = nowOf(h)
		const loaded = Option.getOrUndefined(stillOpen(h.queries.runs))
		const runs = loaded?.items ?? []
		const search = runSearchOf(chosen)
		const view = VIEWS[runsViewOf(search)]
		const narrowed = Object.keys(search).length > 0
		const automations = [h.queries.automations, h.queries.archived].flatMap((each) =>
			Option.getOrElse(stillOpen(each), () => []),
		)
		const records = runs.map((run) => itemOf(run, now))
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
						ownKeys: ownKeysOf(h),
						pageKeys: true,
						rowHeight: LIST_ROW,
						label: view.title,
						heads: "Run",
						records,
						more: loaded?.more._tag === "Available",
						loading: AsyncResult.isInitial(h.queries.runs),
						fields: fieldsFor(runs),
						columns: filledColumns(
							[{ key: "state" }, { key: "cause" }, { key: "spent" }, { key: "when" }],
							["spent"],
							records,
						),
						barFields: false,
						noPeekButton: true,
						selectable: false,
						noun: { one: "run", other: "runs" },
						empty: failed
							? { title: "Couldn't load the runs", hint: NOT_LOADED, art: "statuses" }
							: narrowed
								? {
										title: view.none,
										...(view.hint !== undefined && { hint: view.hint }),
										art: "statuses",
									}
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
	}),
})
