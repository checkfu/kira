import type { RunListed } from "@kira/board/Automations"
import { filteredAt } from "@kira/board/Automations"
import { ENDED } from "./AutomationWords.ts"
import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Head, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { causeWords, money } from "./AutomationPage.ts"
import { ago } from "./Dates.ts"
import { LIST_ROW } from "./Density.ts"
import { AutomationRunsOf, NOT_LOADED, readFailed } from "./Kira.ts"
import { NotLoaded } from "./NotLoaded.ts"
import { nowOf, nowSource } from "./Now.ts"
import { automationRunHref } from "./routes.ts"
import { runWhyWords } from "./RunSteps.ts"
import { Page } from "./ui/uicontext/components/AppFrame.ts"
import type { Glyph } from "./ui/uicontext/components/domain/Glyph.ts"
import type { Item, Property } from "./ui/uicontext/components/domain/Record.ts"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { RecordList } from "./ui/uicontext/components/RecordList.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"

// Every automation's runs: those going first, the oldest first, then the newest ended. Each opens
// its own page, where its steps are read, and it is stopped, retried or run again.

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
			{ note: runWhyWords(run.why) }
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

/** Every automation's runs, going first. */
export const AutomationRunsPage = Html.component({
	name: "AutomationRunsPage",
	reads: { locale: localeSource, now: nowSource },
	props: Schema.Struct({}),
	model: Schema.Struct({}),
	message: UiSchema.TaggedEnum({ Noop: {} }),
	queries: { runs: { query: AutomationRunsOf, args: () => ({}) } },
}).make({
	init: () => ({}),
	update: ($) => $.model,
	head: () => [Head.title("Runs")],
	view: (h) => {
		const failed = readFailed(h.queries.runs)
		const now = nowOf(h)
		const runs = AsyncResult.getOrElse(h.queries.runs, () => [])
		return Page(
			h,
			{ trail: [{ label: "Runs" }] },
			h.div.attrs(sx(styles.list)).children(
				RecordList(h, {
					props: {
						pageKeys: true,
						rowHeight: LIST_ROW,
						label: "Runs",
						heads: "Run",
						records: runs.map((run) => itemOf(run, now)),
						loading: AsyncResult.isInitial(h.queries.runs),
						fields: fieldsFor(runs),
						columns: [{ key: "state" }, { key: "cause" }, { key: "spent" }, { key: "when" }],
						barFields: false,
						noPeekButton: true,
						selectable: false,
						noun: { one: "run", other: "runs" },
						empty: failed
							? { title: "Couldn't load the runs", hint: NOT_LOADED, art: "statuses" }
							: {
									title: "No runs yet",
									hint: "A run starts when an automation's trigger comes: a schedule, a webhook, a queue, or Run now on its page.",
									art: "statuses",
								},
					},
					slots: {
						empty: failed ? NotLoaded(h, { key: "not-loaded", props: { what: "the runs" } }) : null,
					},
				}),
			),
		)
	},
})
