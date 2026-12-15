import { isSamePlan, OUTPUT_MOST } from "@kira/wire/MachineApi"
import type { Copied, SetupState, SetupWanted } from "@kira/wire/MachineApi"
import { createHash } from "node:crypto"
import type { Terminal } from "./Core.ts"
import { withoutSecrets } from "./Standing.ts"

// Making a new worktree ready before its agent starts: the files its project names are copied in and
// its project's script is run. Both come from Kira, where anyone in the workspace may write them, and
// this is one person's computer. So neither is used until this machine's owner said yes to that very
// text: their answer holds it whole, and it is read here against the text that would run.
//
// What to do next is worked out anew at each reading, from what Kira holds and which terminals are
// here, so nothing is lost when this program starts again.

/** The session whose setup script runs in a terminal. Never the session's own label: it is no agent. */
export const SETUP_LABEL = "kira.setup"
/** Which run of it. */
export const RUN_LABEL = "kira.run"

/** How long its owner is waited for before the agent starts without it. */
export const ANSWER_WAITS = 10 * 60 * 1000

export const NONE_COPIED: Copied = { names: [], count: 0 }

/** What an agent is started after: what came of the script, and what was copied already. */
type Started = Extract<SetupState, { readonly _tag: "Ready" }>["script"]

/** The next thing to do for a session that has not started. */
export type Step =
	/** tell Kira, if it has not heard, and look again later */
	| { readonly _tag: "Wait"; readonly tell: SetupState | null }
	/** copy what the plan names and run its script */
	| { readonly _tag: "Run"; readonly run: number }
	/** the script ended: read what it wrote, then go on */
	| { readonly _tag: "Over"; readonly run: number; readonly code: number | null }
	/** the script runs: tell what it wrote so far */
	| { readonly _tag: "Goes"; readonly run: number }
	/** start the agent; `copies` says which files go in first, if any still do */
	| {
			readonly _tag: "Start"
			readonly script: Started
			readonly copies: "plan" | "default" | "done"
	  }

export interface Looked {
	readonly wanted: SetupWanted
	/** the terminal its script runs in, or ran in; none once it is forgotten */
	readonly terminal: Terminal | undefined
	/** whether this machine's owner agreed to this text before, as this machine kept it */
	readonly agreed: boolean
	/** how long its owner has been waited for, in milliseconds */
	readonly waited: number
}

const runOf = (terminal: Terminal): number => Number(terminal.labels?.[RUN_LABEL] ?? "1")

export const nextStep = ({ wanted, terminal, agreed, waited }: Looked): Step => {
	const { plan, answer, state } = wanted
	if (terminal !== undefined) {
		const run = runOf(terminal)
		return terminal.state === "finished"
			? {
					_tag: "Over",
					run,
					code: terminal.reason === "exited" ? (terminal.exit_code ?? null) : null,
				}
			: { _tag: "Goes", run }
	}
	if (state?._tag === "Running") {
		// its terminal is gone and nobody saw how it ended: the machine started again, say
		return {
			_tag: "Wait",
			tell: {
				_tag: "Failed",
				run: state.run,
				code: null,
				copied: state.copied,
				output: state.output,
			},
		}
	}
	if (state?._tag === "Failed") {
		const isFor = (tag: "RunAgain" | "StartAnyway") =>
			answer?._tag === tag && answer.run === state.run
		if (isFor("StartAnyway")) {
			return { _tag: "Start", script: "failed", copies: "done" }
		}
		if (!isFor("RunAgain")) {
			return { _tag: "Wait", tell: null }
		}
	}
	if (state?._tag === "Ready") {
		// it was ready, and its agent could not be started: that alone is tried again
		return { _tag: "Start", script: state.script, copies: "done" }
	}
	if (plan.script === null && plan.copy === null) {
		return { _tag: "Start", script: "none", copies: "default" }
	}
	if (agreed || (answer?._tag === "Yes" && isSamePlan(answer.plan, plan))) {
		const before = answer !== null && "run" in answer ? answer.run : 0
		return plan.script === null
			? { _tag: "Start", script: "none", copies: "plan" }
			: { _tag: "Run", run: Math.max(before, state?._tag === "Failed" ? state.run : 0) + 1 }
	}
	if (answer?._tag === "No" && isSamePlan(answer.plan, plan)) {
		return { _tag: "Start", script: "refused", copies: "default" }
	}
	if (waited >= ANSWER_WAITS) {
		return { _tag: "Start", script: "unanswered", copies: "default" }
	}
	return { _tag: "Wait", tell: { _tag: "Asks" } }
}

/**
 * The end of what a script wrote, as it leaves this machine: with what looks like a secret taken out
 * first, then cut, so a cut never leaves half of one behind a name that gave it away.
 */
export const outputOf = (text: string): string => {
	// far more than is sent, from a whole line: enough to read through at once
	const far = text.slice(-OUTPUT_MOST * 5)
	const whole = far.length < text.length ? far.slice(far.indexOf("\n") + 1) : far
	const clean = withoutSecrets(whole).trimEnd()
	if (clean.length <= OUTPUT_MOST) {
		return clean
	}
	const end = clean.slice(-OUTPUT_MOST)
	const line = end.indexOf("\n")
	return line === -1 ? end : end.slice(line + 1)
}

/** The first of ten ports for what a session runs, the same each time. Nobody checks that they are free. */
export const portOf = (session: string): number =>
	20_000 + (createHash("sha256").update(session).digest().readUInt32BE(0) % 1000) * 10
