import * as Effect from "effect/Effect"
import { CheckfuError } from "../src/Checkfu.ts"
import type { HostTurn } from "../src/Checkfu.ts"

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
			runs.has(run) ? Effect.sync(() => void heard.push({ run, text })) : Effect.fail(gone(run)),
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
		// what a story tells it, and reads of it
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
		/** Forgets a run, as the host does one it no longer has. */
		forgets: (run: string) => void runs.delete(run),
		heard,
		ended,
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
