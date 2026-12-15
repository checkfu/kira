import * as Effect from "effect/Effect"
import { CheckfuError } from "../src/Checkfu.ts"
import type { HostTurn } from "../src/Checkfu.ts"
import type { TurnCost } from "@kira/board/Costs"

const gone = (run: string) => new CheckfuError({ status: 404, message: `no run ${run}` })

/**
 * The agents' host, scripted: it makes a run for each start it is asked for, and says of a run
 * what the test last told it to. It keeps what it was asked, so a story can read both sides.
 * A run it was never asked for, or that was ended, is gone (404), as on the host.
 */
export const scriptedHost = () => {
	const runs = new Map<string, { turn: HostTurn; readonly asked: StartAsked }>()
	const heard: Array<{ readonly run: string; readonly text: string }> = []
	const ended: Array<string> = []
	const looked: Array<string> = []
	const interrupted: Array<string> = []
	const wants = new Map<string, string>()
	/** what the host's events say of a turn that ended at `retries_exhausted`, by run */
	const caps = new Map<string, { readonly capped: boolean; readonly carried: number }>()
	/** the carry-on messages the host took, one per run and turn: it takes a key once */
	const carriedOn: Array<{ readonly run: string; readonly turn: number }> = []
	/** the calls of the plan tool a run's agent made that nothing has answered yet, by run */
	const plans = new Map<string, number>()
	/** each time the plan calls of a run were answered, with how many */
	const answeredPlans: Array<{ readonly run: string; readonly calls: number }> = []
	/** what each run's turns cost, as the host would say it now */
	const costs = new Map<string, ReadonlyArray<TurnCost>>()
	/** each reading of a run's costs: from which turn on */
	const costsRead: Array<{ readonly run: string; readonly from: number | null }> = []
	let deaf = false
	let down = false
	return {
		// what the server's pieces ask of the host
		models: () => Effect.succeed(["first"]),
		environments: () => Effect.succeed([]),
		vaults: () => Effect.succeed([]),
		start: (options: StartAsked) =>
			Effect.sync(() => {
				// one run per attempt, however often it is asked
				const run = `run_${options.attempt}`
				if (!runs.has(run)) {
					runs.set(run, {
						turn: { turn: "working", said: null, asks: false },
						asked: options,
					})
				}
				return run
			}),
		message: (run: string, text: string) =>
			runs.has(run)
				? Effect.sync(() => {
						heard.push({ run, text })
						return "asked" as const
					})
				: Effect.fail(gone(run)),
		latest: (run: string) =>
			Effect.suspend(() => {
				if (down) {
					return Effect.fail(new CheckfuError({ status: 503, message: "down" }))
				}
				looked.push(run)
				const found = runs.get(run)
				return found === undefined ? Effect.fail(gone(run)) : Effect.succeed(found.turn)
			}),
		end: (run: string) =>
			runs.delete(run) ? Effect.sync(() => void ended.push(run)) : Effect.fail(gone(run)),
		/** The tool a run's agent last called, when the story said one. */
		wanted: (run: string) =>
			Effect.suspend(() =>
				runs.has(run) ? Effect.succeed(wants.get(run) ?? null) : Effect.fail(gone(run)),
			),
		/** Stops a run's turn, as a person's Stop does: it rests, and no longer asks for a yes. */
		interrupt: (run: string) =>
			Effect.suspend(() => {
				const found = runs.get(run)
				if (found === undefined) {
					return Effect.fail(gone(run))
				}
				if (deaf) {
					return Effect.fail(new CheckfuError({ status: 503, message: "no stop" }))
				}
				interrupted.push(run)
				found.turn = { ...found.turn, turn: "ready", asks: false }
				return Effect.void
			}),
		turnCosts: (run: string, from: number | null) =>
			Effect.suspend(() => {
				costsRead.push({ run, from })
				return runs.has(run)
					? Effect.succeed(
							(costs.get(run) ?? []).filter((each) => from === null || each.turn >= from),
						)
					: Effect.fail(gone(run))
			}),
		// what a story tells it, and reads of it
		/** What a run's turns cost from now on. */
		costs: (run: string, turns: ReadonlyArray<TurnCost>) => void costs.set(run, turns),
		costsRead,
		/** How a run stands from now on, as its agent moved. */
		moves: (run: string, turn: HostTurn) => {
			const found = runs.get(run)
			if (found === undefined) {
				throw new Error(`no run ${run}`)
			}
			found.turn = turn
		},
		/** What each run was started with. */
		asked: () => [...runs].map(([run, { asked }]) => ({ run, ...asked })),
		/** The host cannot be reached from now on, or can again. */
		goes: (to: "down" | "up") => {
			down = to === "down"
		},
		/** What a turn that ended `retries_exhausted` was: at the host's cap or not, and how many carried on. */
		capRead: (run: string) =>
			runs.has(run)
				? Effect.succeed(caps.get(run) ?? { capped: false, carried: 0 })
				: Effect.fail(gone(run)),
		/** Carries a run on after a capped turn: once for each turn, as the host takes a key once. */
		carryOn: (run: string, turn: number) =>
			runs.has(run)
				? Effect.sync(() => {
						if (!carriedOn.some((each) => each.run === run && each.turn === turn)) {
							carriedOn.push({ run, turn })
						}
					})
				: Effect.fail(gone(run)),
		/** Answers the plan calls waiting on a run with an empty success: how many it answered. */
		answerPlans: (run: string) =>
			runs.has(run)
				? Effect.sync(() => {
						const calls = plans.get(run) ?? 0
						plans.delete(run)
						if (calls > 0) {
							answeredPlans.push({ run, calls })
						}
						return { answered: calls, plan: calls > 0 ? { done: 1, all: 3 } : null }
					})
				: Effect.fail(gone(run)),
		/** The plan calls a run's agent has made that wait on an answer, from now on. */
		planned: (run: string, calls: number) => void plans.set(run, calls),
		answeredPlans,
		/** What `capRead` says of a run from now on. */
		capped: (run: string, read: { readonly capped: boolean; readonly carried: number }) =>
			void caps.set(run, read),
		/** The tool a run's agent called last, as `wanted` says it from now on. */
		called: (run: string, tool: string) => void wants.set(run, tool),
		/** The host takes no stop from now on, or does again. */
		stops: (to: "refused" | "taken") => {
			deaf = to === "refused"
		},
		/** Forgets a run, as the host does one it no longer has. */
		forgets: (run: string) => void runs.delete(run),
		heard,
		carriedOn,
		ended,
		/** Each run whose turn was stopped, in the order asked. */
		interrupted,
		/** Each run it was asked how it stands, in the order asked. */
		looked,
	}
}

interface StartAsked {
	readonly kiraId: string
	readonly attempt: string
	readonly model: string
	readonly title: string
	readonly text: string
	readonly repo?: string | undefined
	readonly environment?: string | undefined
	readonly vaults?: ReadonlyArray<string> | undefined
}
