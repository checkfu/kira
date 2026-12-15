import { PORTS_EACH } from "@kira/wire/MachineApi"
import * as Effect from "effect/Effect"
import { createHash } from "node:crypto"
import { connect } from "node:net"
import type { Terminal } from "./Core.ts"

// The ports a session's setup and run scripts are given as KIRA_PORT: ten in a row, the same ten each
// time where they can be, and free when they are given. Nothing holds them after that: another
// program here may still take one before the script does.

/** The first of the ports a run was given, on its terminal. */
export const PORT_LABEL = "kira.port"

const FIRST = 20_000
const BLOCKS = 1000
/** How many blocks are looked at before it is said that none is free. */
const TRIES = 50

const numberOf = (session: string): number =>
	createHash("sha256").update(session).digest().readUInt32BE(0) % BLOCKS

/** The first port of the ones a session is given when they are free. */
export const portOf = (session: string): number => FIRST + numberOf(session) * PORTS_EACH

/** Whether something answers at a port here, on either of this computer's own addresses. */
const answers = (port: number, host: "127.0.0.1" | "::1") =>
	Effect.callback<boolean>((resume) => {
		const socket = connect({ port, host })
		socket.setTimeout(500)
		const say = (is: boolean) => () => {
			socket.destroy()
			resume(Effect.succeed(is))
		}
		socket.once("connect", say(true))
		// something that takes no one just now still has the port
		socket.once("timeout", say(true))
		socket.once("error", say(false))
		return Effect.sync(() => socket.destroy())
	})

const isFree = (first: number) =>
	Effect.gen(function* () {
		for (let port = first; port < first + PORTS_EACH; port += 1) {
			if ((yield* answers(port, "127.0.0.1")) || (yield* answers(port, "::1"))) {
				return false
			}
		}
		return true
	})

/**
 * The first of ten free ports for a session: its own ten, or the next ten free after them. Ports given
 * to a run that still goes are not free, whether its app answers yet or not. Nothing when none is.
 */
export const portFor = (session: string, terminals: ReadonlyArray<Terminal>) =>
	Effect.gen(function* () {
		const given = new Set(
			terminals.flatMap(({ state, labels }) =>
				state === "finished" ? [] : (labels?.[PORT_LABEL] ?? []),
			),
		)
		const start = numberOf(session)
		for (let tried = 0; tried < TRIES; tried += 1) {
			const first = FIRST + ((start + tried) % BLOCKS) * PORTS_EACH
			if (!given.has(String(first)) && (yield* isFree(first))) {
				return first
			}
		}
		return undefined
	})
