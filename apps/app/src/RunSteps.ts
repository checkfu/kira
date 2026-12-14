import type { TraceStep } from "@kira/board/Automations"
import * as stylex from "@stylexjs/stylex"
import { Cause, Option, Schema, Stream } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Subscription, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Refused } from "@kira/board/Refused"
import { AutomationRunStepsOf, readFailed, RefreshRunSteps } from "./Kira.ts"
import { text } from "./text.stylex.ts"
import { formatElapsed } from "./ui/uicontext/components/domain/Time.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { ToolCallRow } from "./ui/uicontext/components/ToolCall.ts"
import type { ToolCall } from "./ui/uicontext/components/ToolCall.ts"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"

// A run's steps, read through Kira: what started it, then each step with what it is, what went
// wrong there and what it gave back, with credentials hidden and long values cut. Each opens to
// read. What a step is shows as its version wrote it: Checkfu keeps no step's filled-in input, so
// the page says "as written" and never a value it would have to guess. Steps the run never came
// to are listed too, saying so.

const styles = stylex.create({
	root: {
		gridColumn: "1 / -1",
		display: "flex",
		flexDirection: "column",
		gap: 6,
		paddingBlock: 6,
		minWidth: 0,
	},
	steps: {
		display: "flex",
		flexDirection: "column",
		gap: 6,
		margin: 0,
		padding: 0,
		listStyle: "none",
		minWidth: 0,
	},
	failed: { margin: 0, fontSize: text.base, color: color.danger, overflowWrap: "anywhere" },
	muted: { margin: 0, fontSize: text.base, color: color.muted },
	came: { display: "flex", flexDirection: "column", gap: 2 },
	said: {
		margin: 0,
		fontSize: text.base,
		color: color.fg,
		whiteSpace: "pre-wrap",
		overflowWrap: "anywhere",
	},
})

/** How often open steps of a run going read the host again. */
const FOLLOW_EVERY = "4 seconds"

/** A value a step gave back or a run started with, as text: a cut one is already text. */
const shownText = (value: TraceStep["output"]) =>
	typeof value === "string" ? value : JSON.stringify(value, null, 2)

/**
 * What a bot step said, when that is what its output is: a bot step gives back `{text}`. SEEN: a
 * first try's reply read as `{ "text": "Hello there." }`.
 */
const saidBy = (step: TraceStep): string | null => {
	const output = step.output
	return step.kind === "agent" &&
		typeof output === "object" &&
		output !== null &&
		!Array.isArray(output) &&
		Object.keys(output).length === 1 &&
		"text" in output &&
		typeof output.text === "string"
		? output.text
		: null
}

/**
 * What a run that ended came to, for a person who asked to see it: what its last bot step said.
 * Null for a run still going, or whose last step to give anything back was not a bot's.
 */
export const endedWith = (
	steps: ReadonlyArray<TraceStep>,
	going: boolean,
): { readonly step: string; readonly said: string } | null => {
	const last = going ? undefined : steps.findLast((step) => step.reached && step.output !== null)
	const said = last === undefined ? null : saidBy(last)
	return last === undefined || said === null ? null : { step: last.step, said }
}

/** What each kind of step does, in a few words. */
const KINDS = new Map<string, string>(
	Object.entries({
		agent: "Bot session",
		tool: "App action",
		web: "Web request",
		code: "Code",
		if: "Paths by rule",
		decide: "Paths by judgment",
		transform: "Reshape",
		loop: "For each",
		wait: "Wait",
		approve: "Waits for approval",
		sub: "Another automation",
		parallel: "Branches at once",
		end: "End",
	}),
)
/** The mark a kind of step takes among the tool-call marks. */
const MARKS = new Map<string, string>(Object.entries({ web: "web", code: "code", agent: "read" }))

/** The step a run failed at, and why, as the run's own line says it; undefined when none failed. */
export const failedAt = (steps: ReadonlyArray<TraceStep>): string | undefined => {
	const at = steps.findLast((step) => step.failed !== null)
	return at === undefined ? undefined : `Failed at ${at.step}: ${at.failed}`
}

/**
 * A bot step's time is not said. Checkfu's time for it is not the bot's work: seen on a real try, a
 * bot that answered after eight seconds was timed at a tenth of a second, whether the run handed
 * the step over or waited for its answer. A wrong time beside "Bot session" is worse than none.
 * Every other kind of step is timed as it ran.
 */
export const untimed = (step: TraceStep): boolean => step.kind === "agent"

/**
 * A run's steps as rows that open: what started it first, then each step it came to, then the
 * version's steps it never came to. `going` says the run has not ended, so a step not reached may
 * still be.
 */
export const stepRows = (
	steps: ReadonlyArray<TraceStep>,
	started: TraceStep["output"],
	going: boolean,
): ReadonlyArray<ToolCall> => [
	...(started === null
		? []
		: [
				{
					id: "started",
					title: "What started it",
					status: "succeeded" as const,
					tool: "data",
					result: shownText(started),
					resultLabel: "It started with",
				},
			]),
	...steps.map((step, at): ToolCall => {
		const kind = step.kind === null ? undefined : (KINDS.get(step.kind) ?? step.kind)
		const notes = [
			kind,
			step.reached ? undefined : going ? "Not reached yet" : "Didn't run",
			step.tookMs === null || untimed(step) ? undefined : formatElapsed(step.tookMs),
			step.tokens === null ? undefined : `${step.tokens.toLocaleString("en")} tokens in`,
		].filter((note) => note !== undefined)
		const mark = step.kind === null ? undefined : MARKS.get(step.kind)
		return {
			id: `${at}:${step.step}`,
			title: step.step,
			status: !step.reached ? "skipped" : step.failed !== null ? "failed" : "succeeded",
			...(mark === undefined ? {} : { tool: mark }),
			...(notes.length === 0 ? {} : { summary: notes.join(" · ") }),
			...(step.written === null ? {} : { input: step.written, inputLabel: "As written" }),
			...(step.output === null
				? {}
				: { result: saidBy(step) ?? shownText(step.output), resultLabel: "It gave back" }),
			...(step.failed === null ? {} : { error: `Failed: ${step.failed}` }),
		}
	}),
]

const RunStepsMessage = UiSchema.TaggedEnum({ Ticked: { run: Schema.String }, Refreshed: {} })

export const RunSteps = Html.component({
	name: "RunSteps",
	props: Schema.Struct({
		run: Schema.String,
		/** queued, running or waiting: its steps are read again while it goes */
		going: Schema.Boolean,
	}),
	model: Schema.Struct({}),
	message: RunStepsMessage,
	queries: {
		trace: { query: AutomationRunStepsOf, args: ({ props }) => ({ run: props.run }) },
	},
}).make({
	init: () => ({}),
	// a run that ended is read once more when the workspace says it moved, and then left alone
	subscriptions: ($) =>
		$.props.going
			? [
					Subscription.make("follow-steps", $.props.run, (run) =>
						Stream.tick(FOLLOW_EVERY).pipe(
							Stream.drop(1),
							Stream.map(() => RunStepsMessage.Ticked({ run })),
						),
					),
				]
			: [],
	update: ($, message) =>
		RunStepsMessage.match(message, {
			Ticked: ({ run }) =>
				$.set($.model).run(
					RefreshRunSteps.make({ run }).pipe(Command.as(RunStepsMessage.Refreshed())),
				),
			Refreshed: () => $.model,
		}),
	view: (h) => {
		const trace = h.queries.trace
		const read = Option.getOrUndefined(AsyncResult.value(trace))
		const steps = read?.steps
		const failedLine = steps === undefined ? undefined : failedAt(steps)
		const came = steps === undefined ? null : endedWith(steps, h.props.going)
		// refused, it says why: not started yet, or Checkfu not read just now
		const failure = AsyncResult.isFailure(trace)
			? Option.match(Cause.findErrorOption(trace.cause), {
					onNone: () => null,
					onSome: (error) => (Schema.is(Refused)(error) ? error.message : null),
				})
			: null
		return h.div.attrs({ role: "region", "aria-label": "Steps", ...sx(styles.root) }).children(
			steps === undefined
				? h.p
						.attrs(sx(styles.muted))
						.children(
							readFailed(trace) ? (failure ?? "Its steps couldn't be read.") : "Reading its steps…",
						)
				: steps.length === 0
					? h.p.attrs(sx(styles.muted)).children("No step has run yet.")
					: [
							failedLine !== undefined && h.p.attrs(sx(styles.failed)).children(failedLine),
							// what it came to, without opening a step to find it
							came !== null &&
								h.div
									.attrs({
										role: "group",
										"aria-label": `What ${came.step} said`,
										...sx(styles.came),
									})
									.children(
										h.span.attrs(sx(styles.muted)).children(`${came.step} said`),
										h.p.attrs(sx(styles.said)).children(came.said),
									),
							!steps.some((step) => step.reached) &&
								h.p.attrs(sx(styles.muted)).children("No step has run yet."),
							h.ol
								.attrs({ "aria-label": "Steps run", ...sx(styles.steps) })
								.children(
									stepRows(steps, read?.started ?? null, h.props.going).map((row) =>
										h.li.key(row.id).children(ToolCallRow(h, row, { key: `run:${h.props.run}` })),
									),
								),
						],
		)
	},
})
