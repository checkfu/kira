import type { RunListed } from "@kira/board/Automations"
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
import { automationHref } from "./routes.ts"
import { Page } from "./ui/uicontext/components/AppFrame.ts"
import type { Glyph } from "./ui/uicontext/components/domain/Glyph.ts"
import type { Item, Property } from "./ui/uicontext/components/domain/Record.ts"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { RecordList } from "./ui/uicontext/components/RecordList.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"

// Every automation's runs: those going first, the oldest first, then the newest ended. Each opens
// its automation, where it is stopped or retried and its steps are read.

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
const stateWords = (run: RunListed) =>
	`${run.only !== null ? `Test to ${run.only} · ` : run.dry ? "Try · " : ""}${runState(run)}`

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
		? `${run.endedHow === null ? "Ended" : ENDED[run.endedHow]}${run.endedHow === "failed" && run.why !== null ? `: ${run.why}` : ""}`
		: run.state === "waiting"
			? run.waitingOn === null
				? "Waiting"
				: `Waiting at ${run.waitingOn}`
			: run.state === "running"
				? "Running"
				: "Queued"

const itemOf = (run: RunListed, now: number | null): Item => ({
	id: run.id,
	// its number first. SEEN: after a long title it was cut off at 390, and every row of one
	// automation read alike
	title: `#${run.number} · ${run.title}`,
	href: automationHref(run.automation),
	values: {
		// a test says where it stopped, as its own page does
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
