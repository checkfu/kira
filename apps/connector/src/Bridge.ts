import { packView, readToMachine, unpackView } from "@kira/wire/Machine"
import type { FromMachine } from "@kira/wire/Machine"
import * as Effect from "effect/Effect"
import * as FiberMap from "effect/FiberMap"
import * as FileSystem from "effect/FileSystem"
import * as Result from "effect/Result"
import * as Schedule from "effect/Schedule"
import * as Semaphore from "effect/Semaphore"
import * as Stream from "effect/Stream"
import type { Core, CoreError, Terminal } from "./Core.ts"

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
	/** How the board last heard it stands. */
	readonly state?: string | null
	/** What to ask its coding agent first, if the person wrote it in Kira. */
	readonly prompt?: string | null
	/** The project it is filed under, if any: this machine may keep a folder for it. */
	readonly project?: { readonly id: string; readonly title: string } | null
}

/** What the bridge asks of Kira. */
export interface Kira {
	readonly sessions: Effect.Effect<ReadonlyArray<MachineSession>, KiraError>
	readonly placed: (session: string, terminal: string) => Effect.Effect<void, KiraError>
	/** How a session's coding agent stands now. */
	readonly told: (
		session: string,
		state: SessionState,
		/** with "ended" for a session that never got its terminal: why it could not start */
		why?: StartFailed,
	) => Effect.Effect<void, KiraError>
}

/** What the `folder` command asks of Kira: the live projects with a name, each by its id. */
export interface MachineProjects {
	readonly projects: (
		name: string,
	) => Effect.Effect<ReadonlyArray<{ readonly id: string; readonly title: string }>, KiraError>
}

/** How a session's coding agent stands in its terminal. */
export type SessionState = "working" | "waiting" | "idle" | "ended"

/** Why a session could not start here, in the one word Kira keeps of it. */
export type StartFailed = "tool_missing" | "folder_missing" | "other"

/**
 * A terminal's standing in the board's words. The program says of itself
 * whether it works or is blocked on its person; a terminal that finished,
 * or is gone, has ended; anything else sits at its prompt.
 */
export const stateOf = (terminal: Terminal | undefined): SessionState => {
	if (terminal === undefined || (terminal.state !== undefined && terminal.state !== "live")) {
		return "ended"
	}
	switch (terminal.status?.state) {
		case "working": {
			return "working"
		}
		case "blocked": {
			return "waiting"
		}
		default: {
			return "idle"
		}
	}
}

/** How often the standing of the sessions is read when nothing prompts it. */
const READ_EVERY = "20 seconds"
/** How long changes are let settle before the standing is read. */
const SETTLE = "1 second"

export interface KiraError {
	readonly _tag: "KiraError"
	readonly message: string
	/** The HTTP status Kira answered with, when it answered. */
	readonly status?: number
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
	/** The folder this machine keeps for a project, if it keeps one. */
	readonly folderOf?: (project: string) => Effect.Effect<string | undefined>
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
		const files = yield* FileSystem.FileSystem
		/** Whether a folder is there. One that cannot be looked at is not. */
		const there = (path: string) => Effect.orElseSucceed(files.exists(path), () => false)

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
						if (
							session.terminal !== null ||
							session.state === "ended" ||
							marked.has(session.id) ||
							argv === undefined
						) {
							continue
						}
						// a project with a folder of its own starts there, and nowhere else if that folder is gone
						const kept =
							session.project === null ||
							session.project === undefined ||
							options.folderOf === undefined
								? undefined
								: yield* options.folderOf(session.project.id)
						const folder = kept ?? options.cwd
						const started = yield* Effect.result(
							core.run({
								// the agent starts on the person's first words, as if typed at its prompt
								argv: typeof session.prompt === "string" ? [...argv, session.prompt] : argv,
								cwd: folder,
								labels: { [SESSION_LABEL]: session.id },
								keep: true,
							}),
						)
						if (Result.isFailure(started)) {
							// one that cannot start here ends, so its page says so and the rest still start
							yield* log(
								`Could not start ${session.harness} for "${session.title}" in ${folder}: ${started.failure.message}`,
							)
							// one word for the page; what the core said stays in this output
							const why: StartFailed = !(yield* there(folder))
								? "folder_missing"
								: started.failure.kind === "spawn_failed"
									? "tool_missing"
									: "other"
							yield* kira.told(session.id, "ended", why)
							continue
						}
						const terminal = started.success
						yield* kira.placed(session.id, terminal.address)
						yield* log(
							`Started ${session.harness} for "${session.title}" in ${terminal.address}, in ${folder}${
								kept === undefined ? "" : ` (kept for ${session.project?.title ?? "its project"})`
							}`,
						)
					}
					// and the ones that started without the board hearing where
					const terminals = yield* core.list
					for (const terminal of terminals) {
						const id = terminal.labels?.[SESSION_LABEL]
						const session = sessions.find((each) => each.id === id)
						if (session !== undefined && session.terminal === null) {
							yield* kira.placed(session.id, terminal.address)
						}
					}
					// how each stands, where the board has not heard it
					for (const session of sessions) {
						const terminal = terminals.find((each) => each.labels?.[SESSION_LABEL] === session.id)
						// one that waits for its terminal has no standing yet
						if (
							(session.terminal === null && terminal === undefined) ||
							session.state === "ended"
						) {
							continue
						}
						const state = stateOf(terminal)
						if (state !== session.state) {
							yield* kira.told(session.id, state)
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

				// the sessions' standing is read again when a terminal changes, and now and then
				yield* Effect.forkScoped(
					Effect.gen(function* () {
						const { changes } = yield* core.watch
						yield* Stream.runForEach(Stream.debounce(changes, SETTLE), () => reconcile)
					}).pipe(
						Effect.catch((error: CoreError) => log(`Could not watch terminals: ${error.message}`)),
					),
				)
				yield* Effect.forkScoped(Effect.repeat(reconcile, Schedule.spaced(READ_EVERY)))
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
