import type { Core, Read, StopSeen, Terminal } from "../src/Core.ts"
import { CoreError } from "../src/Core.ts"
import * as Effect from "effect/Effect"
import * as Queue from "effect/Queue"
import * as Stream from "effect/Stream"

/** How the core answers, as a test sets it. */
interface Said {
	stops: StopSeen
	killFails: string | null
	/** why a terminal cannot be started */
	runFails: string | null
	/** the kind of error a message is refused with */
	sendFails: string | null
	/** how long the core holds a message back, as it does while its person types */
	typing: Effect.Effect<void>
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
	/** what each terminal was started with: its program, where, and what was set for it */
	const runs: Array<Parameters<Core["run"]>[0]> = []
	const state: Said = {
		stops: "stopped",
		killFails: null,
		runFails: null,
		sendFails: null,
		typing: Effect.void,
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
	const isLive = (terminal: Terminal) => terminal.state === "live"
	const core: Core = {
		call: () => Effect.die("The fake core answers no bare calls"),
		lost: Effect.never,
		list: Effect.sync(() => [...terminals.values()].filter(isLive)),
		finished: Effect.sync(() => [...terminals.values()].filter((terminal) => !isLive(terminal))),
		run: (input) =>
			Effect.suspend(() => {
				const { argv, cwd, labels, size } = input
				if (state.runFails !== null) {
					return Effect.fail(new CoreError({ kind: "spawn_failed", message: state.runFails }))
				}
				made += 1
				runs.push(input)
				const terminal: Terminal = {
					address: `t${made}`,
					pid: 100 + made,
					argv: [...argv],
					cwd,
					state: "live",
					...size,
					...(labels === undefined ? {} : { labels }),
				}
				terminals.set(terminal.address, terminal)
				shows.set(terminal.address, `started ${argv.join(" ")}`)
				asked.push(`run ${terminal.address}`)
				return Effect.succeed(terminal)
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
		send: (address, said, { onlyIdle }) =>
			Effect.flatMap(found(address), (terminal) => {
				asked.push(`send ${address}${onlyIdle ? " if idle" : ""}: ${said}`)
				if (state.sendFails !== null) {
					return Effect.fail(new CoreError({ kind: state.sendFails, message: "Not typed" }))
				}
				// its program takes it up
				terminals.set(address, { ...terminal, status: { state: "working" } })
				return state.typing
			}),
		label: (address, labels) =>
			Effect.map(found(address), (terminal) => {
				terminals.set(address, { ...terminal, labels: { ...terminal.labels, ...labels } })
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
		runs,
		state,
		shows,
		/** Every terminal held, finished ones too. */
		held: () => [...terminals.values()],
		/** A terminal's program ends, for the reason the core gives. */
		ends: (address: string, reason: string, code?: number) => {
			const terminal = terminals.get(address)
			if (terminal !== undefined) {
				terminals.set(address, {
					...terminal,
					state: "finished",
					reason,
					status: null,
					...(code === undefined ? {} : { exit_code: code }),
				})
			}
		},
		/** A terminal that was lost is back in place with another program, which has said nothing yet. */
		replaced: (address: string) => {
			const terminal = terminals.get(address)
			if (terminal !== undefined) {
				made += 1
				terminals.set(address, { ...terminal, pid: 100 + made, status: null })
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
