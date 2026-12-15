import type { Core, Read, StopSeen, Terminal } from "../src/Core.ts"
import { CoreError } from "../src/Core.ts"
import * as Effect from "effect/Effect"
import * as Queue from "effect/Queue"
import * as Stream from "effect/Stream"

/**
 * herdr-core held in memory: its terminals, and what was asked of it in order. A test that uses
 * it starts nothing on the machine it runs on, and runs where herdr-core is not installed.
 */
export const fakeCore = () => {
	const terminals = new Map<string, Terminal>()
	/** what each terminal shows, finished or not, until it is removed */
	const shows = new Map<string, string>()
	const asked: Array<string> = []
	const state: {
		stops: StopSeen
		killFails: string | null
		/** the kind of error a message is refused with */
		sendFails: string | null
		/** the kind of error a file is refused with */
		putFails: string | null
		/** how long the core holds a message back, as it does while its person types */
		typing: Effect.Effect<void>
		reads: Omit<Read, "text">
	} = {
		stops: "stopped",
		killFails: null,
		sendFails: null,
		putFails: null,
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
		list: Effect.sync(() => terminals.values().filter(isLive).toArray()),
		finished: Effect.sync(() =>
			terminals
				.values()
				.filter((terminal) => !isLive(terminal))
				.toArray(),
		),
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
		put: (address, name, data) =>
			Effect.flatMap(found(address), () => {
				asked.push(`put ${address} ${name} ${data}`)
				return state.putFails === null
					? Effect.succeed(`/put/${address}/${name}`)
					: Effect.fail(new CoreError({ kind: state.putFails, message: "Not put" }))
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
