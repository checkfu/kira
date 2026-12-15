import type { Core, Read, StopSeen, Terminal } from "../src/Core.ts"
import { CoreError } from "../src/Core.ts"
import * as Effect from "effect/Effect"
import * as Queue from "effect/Queue"
import * as Stream from "effect/Stream"

const isLive = (terminal: Terminal) => terminal.state === "live"

/** How the fake answers, for a test to change. */
interface FakeState {
	stops: StopSeen
	killFails: string | null
	reads: Omit<Read, "text">
}

/**
 * herdr-core held in memory: its terminals, and what was asked of it in order. A test that uses
 * it starts nothing on the machine it runs on, and runs where herdr-core is not installed.
 */
export const fakeCore = () => {
	const terminals = new Map<string, Terminal>()
	/** what each terminal shows, finished or not, until it is removed */
	const shows = new Map<string, string>()
	const asked: Array<string> = []
	const state: FakeState = {
		stops: "stopped",
		killFails: null,
		reads: { complete: true, why: null },
	}
	const changes = Effect.runSync(Queue.unbounded<{ readonly seq: number; readonly type: string }>())
	let made = 0
	const found = (address: string) =>
		Effect.suspend(() => {
			const terminal = terminals.get(address)
			return terminal === undefined
				? Effect.fail(new CoreError({ kind: "not_found", message: `No terminal ${address}` }))
				: Effect.succeed(terminal)
		})
	const core: Core = {
		call: () => Effect.die("The fake core answers no bare calls"),
		list: Effect.sync(() => [...terminals.values()].filter(isLive)),
		finished: Effect.sync(() => [...terminals.values()].filter((terminal) => !isLive(terminal))),
		run: ({ argv, cwd, labels, size }) =>
			Effect.sync(() => {
				made += 1
				const terminal: Terminal = {
					address: `t${made}`,
					argv: [...argv],
					cwd,
					state: "live",
					...size,
					...(labels === undefined ? {} : { labels }),
				}
				terminals.set(terminal.address, terminal)
				shows.set(terminal.address, `started ${argv.join(" ")}`)
				asked.push(`run ${terminal.address}`)
				return terminal
			}),
		read: (address) =>
			Effect.map(found(address), () => {
				asked.push(`read ${address}`)
				return { text: shows.get(address) ?? "", ...state.reads }
			}),
		interrupt: (address) =>
			Effect.map(found(address), () => {
				asked.push(`interrupt ${address}`)
				return state.stops
			}),
		kill: (address) =>
			Effect.flatMap(found(address), (terminal) => {
				asked.push(`kill ${address}`)
				if (state.killFails !== null) {
					return Effect.fail(new CoreError({ kind: "unavailable", message: state.killFails }))
				}
				terminals.set(address, { ...terminal, state: "finished", reason: "killed", status: null })
				return Effect.void
			}),
		remove: (address) =>
			Effect.map(found(address), () => {
				asked.push(`rm ${address}`)
				terminals.delete(address)
				shows.delete(address)
			}),
		attach: (address, size, options) =>
			Effect.map(found(address), (terminal) => {
				asked.push(
					`attach ${address} ${size.cols}x${size.rows} history ${options?.history ?? 0}${options?.observe === true ? " observe" : ""}`,
				)
				return {
					terminal,
					output: Stream.empty,
					type: () => Effect.void,
					resize: () => Effect.void,
					ended: Effect.succeed(null),
				}
			}),
		watch: Effect.succeed({ terminals: [], changes: Stream.fromQueue(changes) }),
	}
	return {
		core,
		asked,
		state,
		shows,
		/** Every terminal held, finished ones too. */
		held: () => [...terminals.values()],
		/** A terminal's program ends, for the reason the core gives. */
		ends: (address: string, reason: string) => {
			const terminal = terminals.get(address)
			if (terminal !== undefined) {
				terminals.set(address, { ...terminal, state: "finished", reason, status: null })
			}
		},
		/** The program in a terminal says how it stands. */
		says: (address: string, status: Terminal["status"]) => {
			const terminal = terminals.get(address)
			if (terminal !== undefined) {
				terminals.set(address, { ...terminal, ...(status === undefined ? {} : { status }) })
			}
		},
	}
}
