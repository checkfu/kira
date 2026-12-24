import type { Schema } from "effect"
import { traceShown } from "./AutomationTrace.ts"
import type { AutomationRun, Definition, TraceStep } from "./Automations.ts"
import type { Board } from "./Board.ts"
import type { DoorCall } from "./DoorSchemas.ts"
import { carriesOutside } from "./DoorSchemas.ts"
import type { RunInFull, RunLine, RunStepLine } from "./DoorSchemasReads.ts"
import { isRefused, refusal } from "./Refused.ts"

// An automation's runs as an agent connected over MCP reads them: how one went, and what became of
// each of its steps. The same reads the run's page has, cut to what an agent needs to put it right.

/** The most of one step's output, and of what a run started with, that get answers. */
export const RUN_WORDS_MOST = 2000
/** How many of an automation's newest runs get lists. */
const RUNS_LISTED = 10

/**
 * The steps whose words are kira's own, or a choice among the version's own answers. Any other kind
 * asks a model, a tool, a page, a script or another automation, which may have read anything.
 */
const OWN_WORDS: ReadonlySet<string> = new Set<Definition["steps"][string]["kind"]>([
	"act",
	"approve",
	"decide",
	"end",
	"if",
	"loop",
	"parallel",
	"transform",
	"wait",
])

/** How the agent service answered for a run's steps: them, or why it couldn't be read. */
export type StepsRead = ReadonlyArray<TraceStep> | { readonly unread: string }

const inWords = (value: Schema.Json): string => {
	const words = typeof value === "string" ? value : JSON.stringify(value)
	return words.length > RUN_WORDS_MOST ? `${words.slice(0, RUN_WORDS_MOST)}…` : words
}

const day = (at: number | null) => (at === null ? null : new Date(at).toISOString())

const lineOf = (run: AutomationRun, call: DoorCall): RunLine => {
	const life = run.life
	return {
		id: run.id,
		number: run.number,
		version: run.version,
		url: call.link(`/automation/${run.automation}/run/${run.number}`),
		startedBy: run.cause.kind,
		state: life?._tag === "Stopping" ? "stopping" : run.state,
		...(life?._tag === "Waiting" && life.on !== null ? { waitingAt: life.on } : {}),
		...(life?._tag === "Ended" ? { ended: life.how } : {}),
		...(life?._tag === "Ended" && life.how === "filtered" ? { stoppedAt: life.step } : {}),
		...(run.why === null ? {} : { why: run.why }),
		...(run.dry ? { dry: true } : {}),
		created: new Date(run.createdAt).toISOString(),
		started: day(run.startedAt),
		finished: day(run.endedAt),
		spent: run.spent,
		budget: run.budget,
		// the agent service's words for why may hold what a page or a tool answered
		...(run.outside || (!run.inKira && run.why !== null) ? { outside: true } : {}),
	}
}

const outcomeOf = (step: TraceStep, run: AutomationRun): RunStepLine["outcome"] => {
	if (!step.reached) {
		return "not reached"
	}
	if (step.failed !== null) {
		return "failed"
	}
	if (run.life?._tag === "Waiting" && run.life.on === step.step) {
		return "waiting"
	}
	return run.state !== "ended" && step.tookMs === null && step.output === null ? "going" : "done"
}

const stepOf = (step: TraceStep, run: AutomationRun): RunStepLine => ({
	step: step.step,
	...(step.kind === null ? {} : { kind: step.kind }),
	outcome: outcomeOf(step, run),
	...(step.failed === null ? {} : { failed: inWords(step.failed) }),
	...(step.output === null ? {} : { output: inWords(step.output) }),
	...(step.went === null ? {} : { went: step.went }),
	...(step.within === null ? {} : { within: step.within }),
	...(step.item === null ? {} : { item: step.item }),
	...(step.tookMs === null ? {} : { tookMs: step.tookMs }),
})

const saysOutside = (step: TraceStep): boolean =>
	step.reached &&
	(step.output !== null || step.failed !== null) &&
	((step.kind !== null && !OWN_WORDS.has(step.kind)) || carriesOutside(step.output))

export const makeDoorRuns = (board: Board) => {
	/** What a run's steps did, or why they can't be said: it has none yet, or its host can't be read. */
	const stepsOf = (run: AutomationRun, read: StepsRead | undefined) => {
		try {
			const traced = board.automations.traced(run.id)
			const ran = traced.ran ?? read ?? { unread: "This workspace has no agent service." }
			if ("unread" in ran) {
				return { steps: [], stepsUnread: ran.unread }
			}
			const { steps, started } = traceShown(traced, ran)
			return {
				...(started === null ? {} : { startedWith: inWords(started) }),
				steps: steps.map((step) => stepOf(step, run)),
				// with no version to read them by, nothing says whose words they are
				...(traced.definition === null || steps.some(saysOutside) ? { outside: true } : {}),
			}
		} catch (error) {
			if (isRefused(error)) {
				return { steps: [], stepsUnread: error.message }
			}
			throw error
		}
	}

	return {
		/** An automation's newest runs, without their steps. */
		newest: (automation: string, call: DoorCall): ReadonlyArray<RunLine> =>
			board.automations.runs(automation, RUNS_LISTED).map((run) => lineOf(run, call)),

		/** One run, whatever its age. `read`: its steps from the agent service, for one that ran there. */
		inFull: (id: string, call: DoorCall, read: StepsRead | undefined): RunInFull => {
			const run = board.automations.run(id)
			if (run === undefined) {
				throw refusal(
					"NotFound",
					"There is no run with that id. get with automation and runs: true lists its newest.",
				)
			}
			return {
				automation: run.automation,
				title: board.automations.get(run.automation)?.title ?? "",
				...lineOf(run, call),
				...stepsOf(run, read),
			}
		},
	}
}
