import { isSamePlan, NAMED_MOST } from "@kira/wire/MachineApi"
import type { Copied, SetupPlan, SetupState } from "@kira/wire/MachineApi"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import type { KiraError, MachineSession } from "./Bridge.ts"
import type { Core, CoreError, Terminal } from "./Core.ts"
import type { Places } from "./Places.ts"
import { nextStep, NONE_COPIED, outputOf, portOf, RUN_LABEL, SETUP_LABEL } from "./Setup.ts"

// Takes the steps Setup.ts names for a session whose agent has not started: asks, copies, runs the
// script in a terminal of its own, and says when the agent may start.

/** What this machine's owner agreed to before, as this machine keeps it. */
export interface Agreements {
	readonly is: (project: string, plan: SetupPlan) => Effect.Effect<boolean>
	readonly keep: (
		project: string,
		plan: SetupPlan,
	) => Effect.Effect<void, { readonly message: string }>
}

/** Whether a session's agent may start now. */
export type Readied = "now" | "not_yet"

/** How many lines of what a script wrote are read: more than is sent. */
const OUTPUT_LINES = 5000
/** As wide as a terminal may be drawn without folding lines: a secret folded in two looks like none. */
const WIDE = { cols: 500, rows: 50 }

const copiedOf = (paths: ReadonlyArray<string>): Copied => ({
	names: paths.filter((path) => path.length <= 1024).slice(0, NAMED_MOST),
	count: paths.length,
})

export const makeReadying = (
	core: Pick<Core, "run" | "read" | "kill" | "remove">,
	tell: (session: string, state: SetupState) => Effect.Effect<void, KiraError>,
	places: Pick<Places, "made">,
	agreed: Agreements | undefined,
	log: (line: string) => Effect.Effect<void>,
) => {
	/** When each session's owner was first asked, and of which plan. */
	const askedAt = new Map<string, { readonly plan: SetupPlan; readonly at: number }>()
	const waitedOf = (session: string, plan: SetupPlan, now: number): number => {
		const before = askedAt.get(session)
		if (before !== undefined && isSamePlan(before.plan, plan)) {
			return now - before.at
		}
		askedAt.set(session, { plan, at: now })
		return 0
	}
	const wrote = (terminal: string): Effect.Effect<string> =>
		core.read(terminal, OUTPUT_LINES).pipe(
			Effect.map(({ text }) => outputOf(text)),
			Effect.orElseSucceed(() => "[What it wrote could not be read.]"),
		)
	const forget = (terminal: string) => Effect.ignore(core.remove(terminal))

	/** Ends a script whose session is to end. */
	const stop = (session: MachineSession, terminal: Terminal | undefined) =>
		Effect.gen(function* () {
			const state = session.setup?.state ?? null
			if (terminal?.state === "live") {
				yield* Effect.ignore(core.kill(terminal.address))
			}
			if (terminal !== undefined) {
				yield* forget(terminal.address)
			}
			if (state?._tag === "Running") {
				yield* tell(session.id, { ...state, _tag: "Failed", code: null })
			}
			return "not_yet" as const
		})

	return (
		session: MachineSession,
		/** where its agent is to start */
		cwd: string,
		/** every terminal here, ended ones too */
		terminals: ReadonlyArray<Terminal>,
	): Effect.Effect<Readied, CoreError | KiraError> =>
		Effect.gen(function* () {
			const place = yield* places.made(session.id)
			const terminal = terminals.find((each) => each.labels?.[SETUP_LABEL] === session.id)
			if (
				session.ending === true &&
				(terminal !== undefined || session.setup?.state?._tag === "Running")
			) {
				return yield* stop(session, terminal)
			}
			// in the person's own folder nothing is copied or run, and a Kira from before this names nothing
			if (place === undefined) {
				return "now"
			}
			const { setup } = session
			if (setup === undefined) {
				yield* place.copy(null)
				return "now"
			}
			const { plan, state } = setup
			const project = session.project?.id ?? ""
			const isKept = yield* agreed?.is(project, plan) ?? Effect.succeed(false)
			const asking = terminal === undefined && !isKept && (plan.script ?? plan.copy) !== null
			const step = nextStep({
				wanted: setup,
				terminal,
				agreed: isKept,
				waited: asking ? waitedOf(session.id, plan, yield* Clock.currentTimeMillis) : 0,
			})
			const copied = state !== null && "copied" in state ? state.copied : NONE_COPIED
			const output = state !== null && "output" in state ? state.output : ""
			/** The yes it goes by is kept here, so the same text is not asked about again. */
			const keepYes =
				isKept || agreed === undefined
					? Effect.void
					: agreed.keep(project, plan).pipe(Effect.catch((error) => log(error.message)))
			switch (step._tag) {
				case "Wait": {
					if (step.tell !== null && step.tell._tag !== state?._tag) {
						yield* tell(session.id, step.tell)
						if (step.tell._tag === "Asks") {
							yield* log(
								`"${session.title}" waits for your yes in Kira: its project has files to copy or a script to run here first`,
							)
						}
					}
					return "not_yet"
				}
				case "Goes": {
					if (terminal !== undefined) {
						const now = yield* wrote(terminal.address)
						if (state?._tag !== "Running" || state.run !== step.run || state.output !== now) {
							yield* tell(session.id, { _tag: "Running", run: step.run, copied, output: now })
						}
					}
					return "not_yet"
				}
				case "Over": {
					const last = terminal === undefined ? output : yield* wrote(terminal.address)
					if (step.code !== 0) {
						yield* tell(session.id, {
							_tag: "Failed",
							run: step.run,
							code: step.code,
							copied,
							output: last,
						})
					} else {
						// said before its terminal is forgotten: an agent that can't start now starts later
						yield* tell(session.id, { _tag: "Ready", script: "passed", copied, output: last })
					}
					if (terminal !== undefined) {
						yield* forget(terminal.address)
					}
					return step.code === 0 ? "now" : "not_yet"
				}
				case "Run": {
					yield* keepYes
					// agreed to with the script: it may need what is copied
					const before = state?._tag === "Failed" ? copied : copiedOf(yield* place.copy(plan.copy))
					const started = yield* Effect.result(
						core.run({
							argv: ["/bin/sh", "-c", plan.script ?? ""],
							cwd,
							labels: { [SETUP_LABEL]: session.id, [RUN_LABEL]: String(step.run) },
							env: {
								KIRA_SESSION: session.id,
								KIRA_WORKTREE: place.path,
								KIRA_ROOT: place.root,
								KIRA_BRANCH: place.branch,
								KIRA_BASE: place.base,
								KIRA_PORT: String(portOf(session.id)),
							},
							size: WIDE,
						}),
					)
					yield* tell(
						session.id,
						started._tag === "Success"
							? { _tag: "Running", run: step.run, copied: before, output: "" }
							: {
									_tag: "Failed",
									run: step.run,
									code: null,
									copied: before,
									output: "The script could not be started.",
								},
					)
					return "not_yet"
				}
				case "Start": {
					askedAt.delete(session.id)
					if (step.copies === "plan") {
						yield* keepYes
					}
					const now =
						step.copies === "done"
							? copied
							: copiedOf(yield* place.copy(step.copies === "plan" ? plan.copy : null))
					if (state?._tag !== "Ready" && (step.script !== "none" || now.count > 0)) {
						yield* tell(session.id, { _tag: "Ready", script: step.script, copied: now, output })
					}
					return "now"
				}
			}
		})
}
