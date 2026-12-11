import { packView, readToMachine, unpackView } from "@kira/wire/Machine"
import type { FromMachine } from "@kira/wire/Machine"
import * as Effect from "effect/Effect"
import * as FiberMap from "effect/FiberMap"
import * as Semaphore from "effect/Semaphore"
import * as Stream from "effect/Stream"
import type { Core, CoreError } from "./Core.ts"

/**
 * The bridge: what the connector does between Kira and herdr-core.
 *
 * It starts a terminal for each session the board says is waiting on this
 * machine, and tells the board where it is. When a page asks to see a
 * session's terminal it attaches to it and passes bytes both ways.
 *
 * Two rules it keeps for itself, whatever Kira says:
 *
 * - It shows only terminals it started for a session. Each is marked with
 *   the session's id when it starts; a terminal without the mark is never
 *   attached, so nothing else on the machine can be reached through Kira.
 * - A view opened without `steer` only watches: the core is told so, and
 *   keys for it are dropped here too.
 */

/** The label a session's terminal carries: the session's id. */
export const SESSION_LABEL = "kira.session"

/** A session on this machine, as the board tells it. */
export interface MachineSession {
	readonly id: string
	readonly title: string
	readonly harness: string
	readonly terminal: string | null
	/** What to ask its coding agent first, if the person wrote it in Kira. */
	readonly prompt?: string | null
}

/** What the bridge asks of Kira. */
export interface Kira {
	readonly sessions: Effect.Effect<ReadonlyArray<MachineSession>, KiraError>
	readonly placed: (session: string, terminal: string) => Effect.Effect<void, KiraError>
}

export interface KiraError {
	readonly _tag: "KiraError"
	readonly message: string
}

/** The machine's line to Kira. */
export interface Line {
	readonly incoming: Stream.Stream<string | Uint8Array>
	readonly send: (message: string | Uint8Array) => Effect.Effect<void>
}

/** The program a session's coding agent is. It runs as the person, on their own sign-in. */
const COMMANDS: ReadonlyArray<readonly [string, ReadonlyArray<string>]> = [
	["claude-code", ["claude"]],
	["codex", ["codex"]],
]

export interface BridgeOptions {
	/** The folder new sessions start in. */
	readonly cwd: string
	/** The program for a harness, when it is not the usual one. */
	readonly commands?: Record<string, ReadonlyArray<string>>
	readonly log?: (line: string) => Effect.Effect<void>
}

interface View {
	readonly steer: boolean
	readonly type: (bytes: Uint8Array) => Effect.Effect<void>
	readonly resize: (cols: number, rows: number) => Effect.Effect<void>
}

export const makeBridge = (core: Core, kira: Kira, options: BridgeOptions) =>
	Effect.gen(function* () {
		const log = options.log ?? (() => Effect.void)
		const commands = new Map([...COMMANDS, ...Object.entries(options.commands ?? {})])
		const one = yield* Semaphore.make(1)

		/** Start a terminal for every session that waits for one. One at a time, so none starts twice. */
		const reconcile = one
			.withPermits(1)(
				Effect.gen(function* () {
					const sessions = yield* kira.sessions
					const marked = new Set(
						(yield* core.list).flatMap((terminal) => terminal.labels?.[SESSION_LABEL] ?? []),
					)
					for (const session of sessions) {
						const argv = commands.get(session.harness)
						// a session whose terminal started but whose word never reached the board is not started again
						if (session.terminal !== null || marked.has(session.id) || argv === undefined) {
							continue
						}
						const terminal = yield* core.run({
							// the agent starts on the person's first words, as if typed at its prompt
							argv: typeof session.prompt === "string" ? [...argv, session.prompt] : argv,
							cwd: options.cwd,
							labels: { [SESSION_LABEL]: session.id },
							keep: true,
						})
						yield* kira.placed(session.id, terminal.address)
						yield* log(`Started ${session.harness} for "${session.title}" in ${terminal.address}`)
					}
					// and the ones that started without the board hearing where
					for (const terminal of yield* core.list) {
						const id = terminal.labels?.[SESSION_LABEL]
						const session = sessions.find((each) => each.id === id)
						if (session !== undefined && session.terminal === null) {
							yield* kira.placed(session.id, terminal.address)
						}
					}
				}),
			)
			.pipe(
				Effect.catch((error: CoreError | KiraError) =>
					log(`Could not start sessions: ${error.message}`),
				),
			)

		/** Run the bridge over one line, until the line ends. */
		const over = (line: Line) =>
			Effect.gen(function* () {
				const fibers = yield* FiberMap.make<number>()
				const views = new Map<number, View>()
				const say = (words: FromMachine) => line.send(JSON.stringify(words))

				const show = (
					view: number,
					terminal: string,
					steer: boolean,
					size: { readonly cols: number; readonly rows: number },
				) =>
					Effect.gen(function* () {
						const found = (yield* core.list).find((each) => each.address === terminal)
						if (found?.labels?.[SESSION_LABEL] === undefined) {
							return yield* say({
								_tag: "closed",
								view,
								reason: "That terminal is not a Kira session's.",
							})
						}
						const attached = yield* core.attach(terminal, size, { observe: !steer })
						views.set(view, { steer, type: attached.type, resize: attached.resize })
						const { cols, rows } = attached.terminal
						if (cols !== undefined && rows !== undefined) {
							yield* say({ _tag: "sized", view, cols, rows })
						}
						yield* Stream.runForEach(attached.output, (bytes) => line.send(packView(view, bytes)))
						const reason = yield* attached.ended
						yield* say({ _tag: "closed", view, reason: reason ?? "The terminal ended." })
					}).pipe(
						Effect.catch((error: CoreError) =>
							say({ _tag: "closed", view, reason: error.message }),
						),
						Effect.ensuring(Effect.sync(() => views.delete(view))),
						Effect.scoped,
					)

				yield* Effect.forkScoped(reconcile)
				yield* Stream.runForEach(line.incoming, (message) => {
					if (typeof message !== "string") {
						const unpacked = unpackView(message)
						const view = unpacked === undefined ? undefined : views.get(unpacked.view)
						// keys reach a terminal only through a view that may steer
						return view?.steer === true && unpacked !== undefined
							? view.type(unpacked.bytes)
							: Effect.void
					}
					const words = readToMachine(message)
					if (words === undefined) {
						return Effect.void
					}
					switch (words._tag) {
						case "open": {
							return FiberMap.run(
								fibers,
								words.view,
								show(words.view, words.terminal, words.steer, words),
							)
						}
						case "resize": {
							const view = views.get(words.view)
							return view?.steer === true ? view.resize(words.cols, words.rows) : Effect.void
						}
						case "close": {
							return FiberMap.remove(fibers, words.view)
						}
						case "poke": {
							return Effect.forkScoped(reconcile)
						}
					}
				})
			}).pipe(Effect.scoped)

		return { reconcile, over }
	})
