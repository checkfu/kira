import type { Definition, TraceStep } from "@kira/board/Automations"
import * as stylex from "@stylexjs/stylex"
import { AT_ITEM } from "@kira/board/AutomationBotLoop"
import { Cause, Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Html } from "effect/ui/html"
import { Refused } from "@kira/board/Refused"
import { stepTitle } from "./AutomationSteps.ts"
import { AutomationRunStepsOf, readFailed } from "./Kira.ts"
import { formatElapsed } from "./ui/uicontext/components/domain/Time.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { ToolCallRow } from "./ui/uicontext/components/ToolCall.ts"
import type { ToolCall } from "./ui/uicontext/components/ToolCall.ts"
import { color, font } from "./ui/uicontext/components/tokens.stylex.ts"
import { clockTime } from "./Dates.ts"
import { stillOpen } from "./StillOpen.ts"

// A run's steps, read through kira: each with what it is, what it was given, what went wrong there
// and what it gave back, with credentials hidden and long values cut. Each opens to read. Checkfu
// keeps no step's filled-in input: what a step was given is its text as kira fills it in, and says
// so; where nothing was filled, it is the text as its version wrote it. Steps the run never came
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
	// a step inside a loop or a branch, set in under the one that holds it
	in1: { paddingInlineStart: 20 },
	in2: { paddingInlineStart: 40 },
	in3: { paddingInlineStart: 60 },
	failed: { margin: 0, fontSize: font.base, color: color.danger, overflowWrap: "anywhere" },
	muted: { margin: 0, fontSize: font.base, color: color.muted },
	failure: { display: "flex", flexDirection: "column", gap: 2, minWidth: 0 },
	details: {
		width: "fit-content",
		color: { default: color.muted, ":hover": color.fg },
		cursor: "pointer",
	},
	raw: { margin: 0, fontSize: font.base, color: color.muted, overflowWrap: "anywhere" },
	came: { display: "flex", flexDirection: "column", gap: 2 },
	said: {
		margin: 0,
		fontSize: font.base,
		color: color.fg,
		whiteSpace: "pre-wrap",
		overflowWrap: "anywhere",
	},
})

const DEPTH = [undefined, styles.in1, styles.in2, styles.in3]

/** How far in each step stands: one for each loop or at-once step around it. */
export const depthsOf = (steps: ReadonlyArray<TraceStep>): ReadonlyArray<number> => {
	const around = new Map(steps.map((step) => [step.step, step.within]))
	return steps.map((step) => {
		const held = new Set<string>()
		for (
			let at = step.within;
			at !== null && !held.has(at) && around.has(at);
			at = around.get(at) ?? null
		) {
			held.add(at)
		}
		return held.size
	})
}

/** A value a step gave back, as text: a cut one is already text. */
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
		act: "Action in kira",
		web: "Web request",
		code: "Code",
		if: "Paths by rule",
		decide: "Paths by judgment",
		transform: "Format",
		loop: "For each",
		wait: "Wait",
		approve: "Approval",
		sub: "Another automation",
		parallel: "Branches at once",
		end: "End",
	}),
)
/** Whether a step is a question nobody has answered, in a run that still goes. One that took a time is over. */
const waitsForYes = (step: TraceStep, going: boolean): boolean =>
	going &&
	step.kind === "approve" &&
	step.reached &&
	step.output === null &&
	step.failed === null &&
	step.tookMs === null
/** What a person answered, by the way out it is kept as. */
const ANSWERS = new Map<string, string>([
	["approved", "Approved"],
	["declined", "Denied"],
])
/**
 * What a person answered an approval, in the words of its buttons: kira keeps it in what the step
 * gave back, the agent service as its way out. Undefined with none, and for a try, which asks nobody.
 */
const answeredBy = (step: TraceStep): string | undefined => {
	const kept =
		step.kind === "approve" &&
		typeof step.output === "object" &&
		step.output !== null &&
		!("dry" in step.output) &&
		"answer" in step.output
			? step.output.answer
			: step.went
	return typeof kept === "string" ? ANSWERS.get(kept) : undefined
}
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
	"The bot could not reach this workspace. Try the run again; if it keeps failing, check Settings › Connect an AI app."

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
 * How kira's own reasons for a failed run begin, as apps/server's AutomationRunner writes them:
 * plain words already, so shown as they are. Any other reason is the agent host's line.
 */
const KIRA_SAYS = [
	"It can't run: ",
	"It can't go on from where it failed: ",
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
	const item = AT_ITEM.exec(raw)
	return named === undefined || step === undefined
		? (why ?? NO_STEP_FAILED)
		: `Failed at ${stepTitle(named, step.kind)}${item === null ? "" : `, item ${item[1]} of ${item[2]}`}.${why === null ? "" : ` ${why}`}`
}

/** What a failed run says, once: its words, and the raw lines behind Details (none: kira's own). */
export const RunFailed = Schema.Struct({
	words: Schema.String,
	raw: Schema.Array(Schema.String),
})
export type RunFailed = typeof RunFailed.Type

/**
 * Why a run kira ran itself failed: plain words already, so all of it is shown, with the step it
 * opens with by its title. SEEN: "Failed at Set it." with "That isn't here" behind Details.
 */
const inKiraWords = (raw: string, steps: Definition["steps"] | undefined): string => {
	const opening = STEP_OPENING.exec(raw)
	const named = opening?.[1]
	if (opening === null || named === undefined) {
		return raw
	}
	const step = steps?.[named]
	return steps !== undefined && step === undefined
		? raw
		: `Failed at ${stepTitle(named, step?.kind ?? null)}. ${raw.slice(opening[0].length)}`
}

/** A failed run's line, and whether kira ran it itself. */
type FailedLine = { readonly why: string; readonly inKira: boolean }

/**
 * Why a run failed in a few plain words: kira's own reason as it is, else what a person can do
 * about it; never the agent host's own line. The runs list says this after a failed run's title
 */
export const runWhyWords = ({ why, inKira }: FailedLine): string =>
	inKira
		? inKiraWords(why, undefined)
		: KIRA_SAYS.some((opening) => why.startsWith(opening))
			? why
			: runFailedWords(why, undefined)

/**
 * What a failed run says from its own line: kira's own reason as it is, or else plain words with
 * the agent host's line behind Details. `steps` are the version it ran's, to name the step it
 * failed at.
 */
export const runFailed = (
	{ why, inKira }: FailedLine,
	steps: Definition["steps"] | undefined,
): RunFailed =>
	inKira
		? { words: inKiraWords(why, steps), raw: [] }
		: KIRA_SAYS.some((opening) => why.startsWith(opening))
			? { words: why, raw: [] }
			: { words: runFailedWords(why, steps), raw: [why] }

/**
 * What a failed run says once its steps are read: the step they failed at, with that step's line
 * and the run's own behind one Details; else what its own line says. SEEN: a run whose line named
 * no step said "The run failed before a step finished." over its steps' "Failed at Ask a bot."
 * kira's own reason, which has no raw line, stands as it is.
 */
const runFailedWithSteps = (
	failed: RunFailed | null,
	steps: ReadonlyArray<TraceStep> | undefined,
): RunFailed | null => {
	const at = steps === undefined ? undefined : failedAt(steps)
	return at === undefined || failed?.raw.length === 0
		? failed
		: {
				words: at.words,
				// the run's line is often the step's own after the step's name: said once
				raw: [at.raw, ...(failed?.raw ?? []).filter((line) => !line.endsWith(at.raw))],
			}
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
		words: `Failed at ${stepTitle(at.step, at.kind)}${at.item === null ? "" : `, item ${at.item.at} of ${at.item.of}`}.${why === null ? "" : ` ${why}`}`,
		raw: at.failed,
	}
}

/**
 * A going run's step that failed, in words: it is being tried again, and the run is not over.
 * Undefined when none failed.
 */
export const tryingAgain = (steps: ReadonlyArray<TraceStep>): string | undefined => {
	const at = steps.findLast((step) => step.failed !== null)
	return at === undefined
		? undefined
		: `${stepTitle(at.step, at.kind)} failed${at.item === null ? "" : ` at item ${at.item.at} of ${at.item.of}`}. Trying again…`
}

/** When a run going began, as the reader's clock reads: "10:42 AM". */
export const beganAt = clockTime

/**
 * A bot step's time is not said. Checkfu's time for it is not the bot's work: seen on a real try, a
 * bot that answered after eight seconds was timed at a tenth of a second, whether the run handed
 * the step over or waited for its answer. A wrong time beside "Bot session" is worse than none.
 * Every other kind of step is timed as it ran.
 */
const untimed = (step: TraceStep): boolean => step.kind === "agent"

/** What a step cost: most cost under a cent, which "$0.00" would say cost nothing. */
const stepCost = (micros: number): string =>
	micros < 10_000 ? "under $0.01" : `$${(micros / 1_000_000).toFixed(2)}`

/**
 * A run's steps as rows that open: each step it came to, then the
 * version's steps it never came to. `going` says the run has not ended, so a step not reached may
 * still be. The agent service lists a step only once it is over, so one at work reads the same as
 * one not begun: "Not done yet" is true of both. `inKira` says kira ran them itself: a step's
 * failure is then in plain words already.
 */
export const stepRows = (
	steps: ReadonlyArray<TraceStep>,
	going: boolean,
	inKira = false,
): ReadonlyArray<ToolCall> =>
	steps.map((step, at): ToolCall => {
		const answered = answeredBy(step)
		const kind = waitsForYes(step, going)
			? "Waits for approval"
			: (answered ?? (step.kind === null ? undefined : (KINDS.get(step.kind) ?? step.kind)))
		const notes = [
			kind,
			step.reached ? undefined : going ? "Not done yet" : "Didn't run",
			step.item === null ? undefined : `${step.item.at} of ${step.item.of}`,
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
			// what it was given, filled in from what kira holds; else its words as the version wrote them
			...(step.filled !== null
				? { input: step.filled, inputLabel: "As kira reads it" }
				: step.written === null
					? {}
					: { input: step.written, inputLabel: "As written" }),
			// what it gave back, or else the raw line it failed with: plain words say why, below
			...(step.output !== null && answered === undefined
				? { result: saidBy(step) ?? shownText(step.output), resultLabel: "It gave back" }
				: step.failed === null || inKira
					? {}
					: { result: step.failed, resultLabel: "Details" }),
			...(step.failed === null
				? {}
				: {
						error: inKira
							? step.failed
							: step.output === null
								? (plainWhy(step.failed) ?? STEP_FAILED)
								: `${plainWhy(step.failed) ?? STEP_FAILED} ${step.failed}`,
					}),
		}
	})

export const RunSteps = Html.component({
	name: "RunSteps",
	props: Schema.Struct({
		run: Schema.String,
		/** queued, running or waiting: its steps are read again while it goes */
		going: Schema.Boolean,
		/** it ended well: a step that failed was seen to by its own path, and only its row says so */
		done: Schema.Boolean,
		/** when it started, said while it is going and no step has run yet */
		began: Schema.Int,
		/** what it failed with, by its own line: said here once, with the step its steps failed at */
		failed: Schema.NullOr(RunFailed),
		/** kira ran it itself: its steps' failures are in plain words already */
		inKira: Schema.Boolean,
	}),
	model: Schema.Struct({}),
	message: Schema.Never,
	queries: {
		trace: {
			query: AutomationRunStepsOf,
			args: ({ props }) => ({ run: props.run, going: props.going }),
		},
	},
	reads: { locale: localeSource },
}).make({
	init: () => ({}),
	update: ($) => $.model,
	view: (h) => {
		const trace = h.queries.trace
		const read = Option.getOrUndefined(stillOpen(trace))
		const steps = read?.steps
		const depths = depthsOf(steps ?? [])
		// "Failed at …" only once the run has failed: while it goes, a failed step is tried again. Once
		// it has, one line says it: the step its steps failed at, else what its own line says
		const failedLine =
			h.props.going || h.props.done ? null : runFailedWithSteps(h.props.failed, steps)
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
							h.ol.attrs({ "aria-label": "Steps run", ...sx(styles.steps) }).children(
								stepRows(steps, h.props.going, h.props.inKira).map((row, at) =>
									h.li
										.key(row.id)
										.attrs(sx(DEPTH[Math.min(depths[at] ?? 0, DEPTH.length - 1)]))
										.children(ToolCallRow(h, row, { key: `run:${h.props.run}` })),
								),
							),
						],
		)
	},
})
