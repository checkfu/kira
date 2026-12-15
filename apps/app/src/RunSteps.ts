import type { Definition, TraceStep } from "@kira/board/Automations"
import * as stylex from "@stylexjs/stylex"
import { Cause, Option, Schema, Stream } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Subscription, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { Refused } from "@kira/board/Refused"
import { stepTitle } from "./AutomationSteps.ts"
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
	failure: { display: "flex", flexDirection: "column", gap: 2, minWidth: 0 },
	details: {
		width: "fit-content",
		color: { default: color.muted, ":hover": color.fg },
		cursor: "pointer",
	},
	raw: { margin: 0, fontSize: text.base, color: color.muted, overflowWrap: "anywhere" },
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
	return last === undefined || said === null
		? null
		: { step: stepTitle(last.step, last.kind), said }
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

/**
 * Checkfu's words when a bot's call to this workspace's MCP door came back 5xx: the workspace was
 * down or not reached. Neither a run nor its steps carry a field that says so, only this line, so
 * it is matched as narrowly as it reads. SEEN: "The MCP server request failed: MCP HTTP status 502".
 */
const UNREACHED = /The MCP server request failed: MCP HTTP status 5\d\d\b/u

/** What a run whose bot could not reach this workspace says, in place of Checkfu's words. */
export const COULD_NOT_REACH =
	"The bot could not reach this workspace. Try the run again; if it keeps failing, check Bots › Connected apps."

/** What any other failure says, in place of Checkfu's words, which are kept under Details. */
export const STEP_FAILED = "This step failed."

/** What went wrong, in plain words: why, when that is known from the raw line, else null. */
const plainWhy = (raw: string): string | null => (UNREACHED.test(raw) ? COULD_NOT_REACH : null)

/** A failure in plain words, the raw lines it came from kept behind one Details. */
const FailureWords = <M>(h: Html.H<M>, raw: ReadonlyArray<string>, words: string) =>
	h.div.attrs(sx(styles.failure)).children(
		h.p.attrs(sx(styles.failed)).children(words),
		h.details.children(
			h.summary.attrs(sx(styles.muted, styles.details)).children("Details"),
			raw.map((line) => h.p.attrs(sx(styles.raw)).children(line)),
		),
	)

/**
 * How Kira's own reasons for a failed run begin, as apps/server's AutomationRunner writes them:
 * plain words already, so shown as they are. Any other reason is the agent host's line.
 */
const KIRA_SAYS = [
	"It can't run: ",
	"The agent service refused it: ",
	"The agent service would not start it: ",
	"The agent service no longer has this run.",
]

/**
 * What a failed run says when its line names no step of it. It claims nothing of its steps: one may
 * have failed all the same, and its steps, opened, name it.
 */
export const NO_STEP_FAILED = "The run failed."

/** The step a host's line opens with: "write_summary: …", as the runner writes a step's failure. */
const STEP_OPENING = /^([a-z][a-z0-9_]*): /u

/**
 * A failed run's line in plain words: the step it failed at, by its title, when the line opens with
 * a step of the version it ran, and why, when the line says.
 */
export const runFailedWords = (raw: string, steps: Definition["steps"] | undefined): string => {
	const named = STEP_OPENING.exec(raw)?.[1]
	const step = named === undefined ? undefined : steps?.[named]
	const why = plainWhy(raw)
	return named === undefined || step === undefined
		? (why ?? NO_STEP_FAILED)
		: `Failed at ${stepTitle(named, step.kind)}.${why === null ? "" : ` ${why}`}`
}

/** What a failed run says, once: its words, and the raw lines behind Details (none: Kira's own). */
export const RunFailed = Schema.Struct({
	words: Schema.String,
	raw: Schema.Array(Schema.String),
})
export type RunFailed = typeof RunFailed.Type

/**
 * Why a run failed in a few plain words: Kira's own reason as it is, else what a person can do
 * about it; never the agent host's own line. The runs list says this after a failed run's title
 */
export const runWhyWords = (raw: string): string =>
	KIRA_SAYS.some((opening) => raw.startsWith(opening)) ? raw : runFailedWords(raw, undefined)

/**
 * What a failed run says from its own line: Kira's own reason as it is, or else plain words with
 * the agent host's line behind Details. `steps` are the version it ran's, to name the step it
 * failed at.
 */
export const runFailed = (raw: string, steps: Definition["steps"] | undefined): RunFailed =>
	KIRA_SAYS.some((opening) => raw.startsWith(opening))
		? { words: raw, raw: [] }
		: { words: runFailedWords(raw, steps), raw: [raw] }

/**
 * What a failed run says once its steps are read: the step they failed at, with that step's line
 * and the run's own behind one Details; else what its own line says. SEEN: a run whose line named
 * no step said "The run failed before a step finished." over its steps' "Failed at Ask a bot."
 */
export const runFailedWithSteps = (
	failed: RunFailed | null,
	steps: ReadonlyArray<TraceStep> | undefined,
): RunFailed | null => {
	const at = steps === undefined ? undefined : failedAt(steps)
	return at === undefined
		? failed
		: { words: at.words, raw: [...new Set([at.raw, ...(failed?.raw ?? [])])] }
}

/** A failed run, said once. */
export const RunFailure = <M>(h: Html.H<M>, failed: RunFailed) =>
	failed.raw.length === 0
		? h.p.attrs(sx(styles.failed)).children(failed.words)
		: FailureWords(h, failed.raw, failed.words)

/** The step a run failed at, and the raw line it failed with; undefined when none failed. */
export const failedAt = (
	steps: ReadonlyArray<TraceStep>,
): { readonly words: string; readonly raw: string } | undefined => {
	const at = steps.findLast((step) => step.failed !== null)
	if (at === undefined || at.failed === null) {
		return undefined
	}
	const why = plainWhy(at.failed)
	return {
		words: `Failed at ${stepTitle(at.step, at.kind)}.${why === null ? "" : ` ${why}`}`,
		raw: at.failed,
	}
}

/**
 * A going run's step that failed, in words: it is being tried again, and the run is not over.
 * Undefined when none failed.
 */
export const tryingAgain = (steps: ReadonlyArray<TraceStep>): string | undefined => {
	const at = steps.findLast((step) => step.failed !== null)
	return at === undefined ? undefined : `${stepTitle(at.step, at.kind)} failed. Trying again…`
}

/** When a run going began, as the reader's clock reads: "10:42 AM". */
export const beganAt = (at: number) =>
	new Date(at).toLocaleTimeString(undefined, { timeStyle: "short" })

/**
 * A bot step's time is not said. Checkfu's time for it is not the bot's work: seen on a real try, a
 * bot that answered after eight seconds was timed at a tenth of a second, whether the run handed
 * the step over or waited for its answer. A wrong time beside "Bot session" is worse than none.
 * Every other kind of step is timed as it ran.
 */
export const untimed = (step: TraceStep): boolean => step.kind === "agent"

/** What a step cost: most cost under a cent, which "$0.00" would say cost nothing. */
export const stepCost = (micros: number): string =>
	micros < 10_000 ? "under $0.01" : `$${(micros / 1_000_000).toFixed(2)}`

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
			step.tokens === null ? undefined : `${step.tokens.toLocaleString("en")} tokens`,
			step.micros === null ? undefined : stepCost(step.micros),
		].filter((note) => note !== undefined)
		const mark = step.kind === null ? undefined : MARKS.get(step.kind)
		return {
			id: `${at}:${step.step}`,
			title: stepTitle(step.step, step.kind),
			status: !step.reached ? "skipped" : step.failed !== null ? "failed" : "succeeded",
			...(mark === undefined ? {} : { tool: mark }),
			...(notes.length === 0 ? {} : { summary: notes.join(" · ") }),
			...(step.written === null ? {} : { input: step.written, inputLabel: "As written" }),
			// what it gave back, or else the raw line it failed with: plain words say why, below
			...(step.output !== null
				? { result: saidBy(step) ?? shownText(step.output), resultLabel: "It gave back" }
				: step.failed === null
					? {}
					: { result: step.failed, resultLabel: "Details" }),
			...(step.failed === null
				? {}
				: {
						error:
							step.output === null
								? (plainWhy(step.failed) ?? STEP_FAILED)
								: `${plainWhy(step.failed) ?? STEP_FAILED} ${step.failed}`,
					}),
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
		/** when it started, said while it is going and no step has run yet */
		began: Schema.Int,
		/** what it failed with, by its own line: said here once, with the step its steps failed at */
		failed: Schema.NullOr(RunFailed),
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
		// "Failed at …" only once the run has failed: while it goes, a failed step is tried again. Once
		// it has, one line says it: the step its steps failed at, else what its own line says
		const failedLine = h.props.going ? null : runFailedWithSteps(h.props.failed, steps)
		const retrying = steps === undefined || !h.props.going ? undefined : tryingAgain(steps)
		// SEEN: for about 30 seconds a new run said only "No step has run yet."
		const none = h.props.going ? `Starting… It began at ${beganAt(h.props.began)}.` : "No step ran."
		const came = steps === undefined ? null : endedWith(steps, h.props.going)
		// refused, it says why: not started yet, or Checkfu not read just now
		const failure = AsyncResult.isFailure(trace)
			? Option.match(Cause.findErrorOption(trace.cause), {
					onNone: () => null,
					onSome: (error) => (Schema.is(Refused)(error) ? error.message : null),
				})
			: null
		return h.div.attrs({ role: "region", "aria-label": "Steps", ...sx(styles.root) }).children(
			failedLine !== null && RunFailure(h, failedLine),
			steps === undefined
				? h.p
						.attrs(sx(styles.muted))
						.children(
							readFailed(trace) ? (failure ?? "Its steps couldn't be read.") : "Reading its steps…",
						)
				: steps.length === 0
					? h.p.attrs(sx(styles.muted)).children(none)
					: [
							retrying !== undefined && h.p.attrs(sx(styles.muted)).children(retrying),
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
							!steps.some((step) => step.reached) && h.p.attrs(sx(styles.muted)).children(none),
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
