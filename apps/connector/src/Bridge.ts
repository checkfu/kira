import type { CodeEvent } from "@kira/board/CodeFeed"
import type {
	SessionState,
	SessionPlace,
	SessionWork,
	StartFailed,
	StandingDetail,
	SetupState,
} from "@kira/board/MachineWords"
import type {
	MachineArchiving,
	MachineFile,
	RunState,
	RunWanted,
	SetupWanted,
} from "@kira/wire/MachineApi"
import { oneLine } from "@kira/wire/MachineApi"
import {
	ACP_SESSIONS,
	ARRANGES,
	LANDS,
	LANDS_PULL,
	TAKES_FILES,
	readToMachine,
} from "@kira/wire/Machine"
import * as Console from "effect/Console"
import * as Effect from "effect/Effect"
import * as FiberMap from "effect/FiberMap"
import * as FileSystem from "effect/FileSystem"
import * as Queue from "effect/Queue"
import * as Schedule from "effect/Schedule"
import * as Schema from "effect/Schema"
import * as Semaphore from "effect/Semaphore"
import { ChildProcessSpawner } from "effect/process/ChildProcessSpawner"
import { ChildProcess } from "effect/process"
import * as Stream from "effect/Stream"
import { runAcpSession, SessionKept } from "./AcpSessions.ts"
import { makeAcp } from "./Acp.ts"
import type { Agreements } from "./Allowing.ts"
import type { Pictures } from "./Pictures.ts"
import { keptPath } from "./SignIn.ts"
import { join, dirname } from "node:path"
import * as Option from "effect/Option"
import { FromMachine } from "@kira/wire/Machine"
import type { ArchiveScripts } from "./ArchiveScripts.ts"
import type { Arranging } from "./Arranging.ts"
import type { Landing } from "./Landing.ts"
import type { TellCarried } from "./Carrying.ts"
import type { TellExtra } from "./Extras.ts"
import type { TellRun } from "./Running.ts"
import type { Places } from "./Places.ts"

/**
 * The bridge: what the connector does between Kira and the agents it runs.
 *
 * It runs an agent session that is not in a terminal for each session the
 * board says is waiting on this machine, and carries what the agent says to
 * Kira as feed events. The person's words and their answers go the other way,
 * on the same line.
 */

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
	/** Its owner asked in Kira for it to end: it is ended here. */
	readonly ending?: boolean
	/** Which of this machine's agents runs it, when it is not in a terminal. */
	readonly agent?: string | undefined
	/** What makes its worktree ready, until it is going. Left out by a Kira that knows of none. */
	readonly setup?: SetupWanted | undefined
	/** The run of its project's run script it is to have; left out by a Kira that knows of none. */
	readonly run?:
		| {
				readonly id: string
				readonly script: string | null
				readonly alone: boolean
				readonly stopping: boolean
				readonly state: RunState
		  }
		| undefined
}

export interface MachineProjects {
	readonly projects: (
		name: string,
	) => Effect.Effect<ReadonlyArray<{ readonly id: string; readonly title: string }>, KiraError>
}

export type { SessionState, StartFailed }

/** How often the sessions are read when nothing prompts it. */
const READ_EVERY = "20 seconds"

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

export interface Kira {
	readonly sessions: Effect.Effect<ReadonlyArray<MachineSession>, KiraError>
	/** The archived sessions whose worktrees are to be put away, as the last reading of `sessions` said. */
	readonly archived?: Effect.Effect<ReadonlyArray<string>>
	/** What projects say is done as their worktrees are put away, as that reading said. */
	readonly archiving?: Effect.Effect<ReadonlyArray<MachineArchiving>>
	/** The bytes of a file given to a session before it began. Left out, this machine takes none. */
	readonly file?: (session: string, file: string) => Effect.Effect<Uint8Array, KiraError>
	readonly placed: (session: string, terminal: string) => Effect.Effect<void, KiraError>
	/** How a session's coding agent stands now. */
	readonly told: (
		session: string,
		state: SessionState,
		/** with "ended" for a session that never got its terminal: why it could not start */
		why?: StartFailed,
		/** what the standing alone does not say: what it waits on, or how it came to rest */
		detail?: StandingDetail,
		/** another program runs there than the one Kira knew of, or nobody can say it is the same */
		restarted?: true,
	) => Effect.Effect<void, KiraError>
	/** Where on this machine a session works. A Kira built before it could be said answers 404. */
	readonly housed: (session: string, place: SessionPlace) => Effect.Effect<void, KiraError>
	/** What a session's work changed in its worktree. A Kira built before it could be said answers 404. */
	readonly worked: (session: string, work: SessionWork) => Effect.Effect<void, KiraError>
	/** What an agent that is not in a terminal said, as feed events. A Kira built before it answers 404. */
	readonly said?: (
		session: string,
		events: ReadonlyArray<CodeEvent>,
	) => Effect.Effect<void, KiraError>
	/** A reply being written, for the live page only. A Kira built before it answers 404. */
	readonly preview?: (session: string, id: string, text: string) => Effect.Effect<void, KiraError>
	readonly previewClear?: (session: string, id: string) => Effect.Effect<void, KiraError>
	/** How a session's run of its project's run script stands. */
	readonly ran: TellRun
	/** A purged session's leftovers go from this machine. A Kira built before it answers 404. */
	readonly forget?: (session: string) => Effect.Effect<void, KiraError>
	/** The end of what a session's terminal showed, as text. A Kira built before it could be sent answers 404. */
	readonly shown: (session: string, text: string) => Effect.Effect<void, KiraError>
	/** How far making a session's worktree ready is. Only of one Kira named the plan of. */
	readonly setup: (session: string, state: SetupState) => Effect.Effect<void, KiraError>
	/** Where a session's other terminal is and how it stands. Only of one Kira named. */
	readonly extra: TellExtra
	/** What came of carrying a session on. Only of one Kira named. */
	readonly carried: TellCarried
}

export interface BridgeOptions {
	/** The folder new sessions start in. */
	readonly cwd: string
	/** The folders this machine keeps, which its owner may read and change from Kira. Left
	 * out, every session starts in `cwd`. */
	readonly arranging?: Arranging
	/** Gives each session a worktree of its own where its folder is a repository. Left out, each works in its folder. */
	readonly places?: Places
	/** Pushes a session's branch, opens its pull request and merges it, at its owner's press. Left out, none is. */
	readonly landing?: Landing
	/** What this machine's owner agreed may make a worktree ready. Left out, nothing is agreed to. */
	readonly agreed?: Agreements
	/** Runs projects' archive scripts, the ones this machine's owner allowed. Left out, none is run. */
	readonly scripts?: ArchiveScripts
	/** Keeps the pictures sent to each session. Left out, a message with pictures is refused. */
	readonly pictures?: Pictures
	readonly log?: (line: string) => Effect.Effect<void>
}

const NO_WORKTREES = { _tag: "Refused", why: "no_worktree", said: "" } as const

export const makeBridge = (kira: Kira, options: BridgeOptions) =>
	Effect.gen(function* () {
		const log = options.log ?? (() => Effect.void)
		const files = yield* FileSystem.FileSystem
		const one = yield* Semaphore.make(1)

		/** The agent sessions running here, by the session's id. */
		const runners = new Map<
			string,
			{
				say(t: string): Effect.Effect<void>
				pick(a: string, o: string | null): Effect.Effect<void>
				stop(): Effect.Effect<void>
				end(): Effect.Effect<void>
			}
		>()
		const makeAcps = yield* makeAcp
		const agents = (yield* options.arranging?.agentsOf ?? Effect.succeed([])) ?? []

		const acpSessions = {
			has: (session: string) => runners.has(session),
			// the runner lives on its own: unsupervised, its scope for the session's life
			start: (session: MachineSession, cwd: string) =>
				Effect.forkChild(
					Effect.scoped(
						Effect.gen(function* () {
							const runner = yield* runAcpSession({
								session: session.id,
								title: session.title,
								// the command of the agent the session names, in this machine's
								// agents; none found, the first agent (the usual one) runs
								command: agents.find((each) => each.id === (session.agent ?? ""))?.command ?? null,
								agentName: session.agent ?? null,
								cwd,
								prompt: session.prompt ?? null,
								kept: yield* keptRead(cwd, session.id),
								said: (events) =>
									(kira.said?.(session.id, events) ?? Effect.void).pipe(Effect.ignore),
								preview: (text) =>
									(kira.preview?.(session.id, session.id, text) ?? Effect.void).pipe(Effect.ignore),
								previewClear: () =>
									(kira.previewClear?.(session.id, session.id) ?? Effect.void).pipe(Effect.ignore),
								told: (state) => kira.told(session.id, state).pipe(Effect.ignore),
								placed: (id) => kira.placed(id, "acp").pipe(Effect.ignore),
								keptRead: () => keptRead(cwd, session.id),
								keptWrite: (kept) => keptWrite(cwd, session.id, kept),
								log: (line) => Console.log(line),
								run: makeAcps,
							})
							runners.set(session.id, runner)
							yield* Effect.flatMap(runner.exited, () => {
								runners.delete(session.id)
								return kira.told(session.id, "ended").pipe(Effect.ignore)
							})
						}),
					).pipe(Effect.ignore),
				).pipe(Effect.asVoid),
			say: (session: string, text: string) => {
				const runner = runners.get(session)
				return runner === undefined ? Effect.void : runner.say(text).pipe(Effect.ignore)
			},
			pick: (session: string, ask: string, option: string | null) => {
				const runner = runners.get(session)
				return runner === undefined ? Effect.void : runner.pick(ask, option).pipe(Effect.ignore)
			},
			stop: (session: string) => {
				const runner = runners.get(session)
				return runner === undefined ? Effect.void : runner.stop().pipe(Effect.ignore)
			},
			end: (session: string) => {
				const runner = runners.get(session)
				return runner === undefined ? Effect.void : runner.end().pipe(Effect.ignore)
			},
		}

		/** The acp state of a session, in the connector's config dir, never in the worktree. */
		const keptRead = (cwd: string, session: string) =>
			Effect.gen(function* () {
				const text = yield* files
					.readFileString(keptPath(join(dirname(keptPath()), "sessions"), `${session}.json`))
					.pipe(Effect.option)
				return Option.isSome(text)
					? Schema.decodeUnknownSync(SessionKept)(JSON.parse(text.value))
					: null
			}).pipe(Effect.catch(() => Effect.succeed(null)))
		const keptWrite = (cwd: string, session: string, kept: SessionKept) =>
			Effect.gen(function* () {
				const dir = join(dirname(keptPath()), "sessions")
				yield* files.makeDirectory(dir, { recursive: true }).pipe(Effect.ignore)
				yield* files.writeFileString(join(dir, `${session}.json`), `${JSON.stringify(kept)}\n`)
			}).pipe(Effect.ignore)

		/** Run scripts: one child process a project, in the session's folder. */
		const runChildren = new Map<string, { id: string; kill(): Effect.Effect<void> }>()
		const tellRun = (session: string, id: string, state: RunState) =>
			kira.ran(session, id, state).pipe(Effect.catch(() => Effect.void))

		const runStart = (
			session: MachineSession,
			run: { id: string; script: string | null },
			cwd: string,
		) =>
			Effect.gen(function* () {
				if (run.script === null) {
					return yield* tellRun(session.id, run.id, {
						_tag: "Over",
						why: "no_script",
						code: null,
						output: "",
					})
				}
				const spawner = yield* ChildProcessSpawner
				const port = 39_400 + (runChildren.size % 20)
				const child = yield* spawner
					.spawn(
						// the run script runs in the session's folder, told which session and port
						// it serves, as the hosted ones are
						// biome-ignore lint: the script is Kira's own words
						ChildProcess.make("/bin/sh", ["-c", run.script], {
							cwd,
							env: {
								KIRA_SESSION: session.id,
								KIRA_PORT: String(port),
								KIRA_PROJECT: session.project?.id ?? "",
							},
							extendEnv: true,
							stdin: "ignore",
						}),
					)
					.pipe(Effect.orElseSucceed(() => null))
				if (child === null) {
					return yield* tellRun(session.id, run.id, {
						_tag: "Over",
						why: "not_started",
						code: null,
						output: "",
					})
				}
				runChildren.set(session.project?.id ?? session.id, {
					id: run.id,
					kill: () => child.kill({ killSignal: "SIGTERM" }).pipe(Effect.asVoid, Effect.ignore),
				})
				yield* tellRun(session.id, run.id, {
					_tag: "Going",
					terminal: `run_${run.id}`,
					port,
					address: null,
				})
				yield* Effect.forkScoped(
					Effect.flatMap(child.exitCode, (code) =>
						Effect.gen(function* () {
							runChildren.delete(session.project?.id ?? session.id)
							yield* tellRun(session.id, run.id, {
								_tag: "Over",
								why: code === 0 ? "exited" : "stopped",
								code: Number(code),
								output: "",
							})
						}).pipe(Effect.ignore),
					),
				)
			})

		const runStop = (session: MachineSession, run: { id: string }) =>
			Effect.gen(function* () {
				const held = runChildren.get(session.project?.id ?? session.id)
				if (held === undefined) {
					return
				}
				runChildren.delete(session.project?.id ?? session.id)
				yield* held.kill()
				yield* tellRun(session.id, run.id, {
					_tag: "Over",
					why: "stopped",
					code: null,
					output: "",
				})
			})

		const endAsked = (sessions: ReadonlyArray<MachineSession>) =>
			Effect.gen(function* () {
				for (const session of sessions) {
					if (session.ending !== true || session.state === "ended") {
						continue
					}
					if (
						session.run !== undefined &&
						session.run !== null &&
						session.run.state._tag === "Going"
					) {
						yield* runStop(session, session.run).pipe(Effect.ignore)
					}
					if (runners.has(session.id)) {
						yield* acpSessions.end(session.id).pipe(Effect.catch(() => Effect.void))
					}
					yield* kira.told(session.id, "ended").pipe(Effect.catch(() => Effect.void))
				}
			})

		/** Start an agent for every acp session that waits for one. One at a time, so none starts twice. */
		const reconcile = one.withPermits(1)(
			Effect.gen(function* () {
				const sessions = yield* kira.sessions
				// agents are read at each look: one added in Kira runs without a restart
				const agents = yield* options.arranging?.agentsOf ?? Effect.succeed([])
				yield* endAsked(sessions)
				for (const session of sessions) {
					// herdr terminals are gone: only agent sessions that are not in a terminal run.
					// An old terminal-era row decodes, and ends here with why, so its page says so.
					if (session.harness !== "acp") {
						if (session.terminal === null && session.state !== "ended") {
							yield* kira.told(session.id, "ended", "other").pipe(Effect.catch(() => Effect.void))
						}
						continue
					}
					if (session.state === "ended" || runners.has(session.id)) {
						continue
					}
					// a project with a folder of its own starts there
					const kept =
						session.project === null ||
						session.project === undefined ||
						options.arranging === undefined
							? undefined
							: yield* options.arranging.folderOf(session.project.id)
					const folder = kept ?? options.cwd
					const housed =
						places === undefined
							? { place: { _tag: "Folder", path: folder } as const, cwd: folder }
							: yield* places.house(session.id, folder, session.start)
					yield* acpSessions
						.start(session, housed.cwd)
						.pipe(
							Effect.catch((error: unknown) =>
								Effect.as(
									log(
										`Could not run the agent of "${session.title}": ${
											typeof error === "object" && error !== null && "message" in error
												? String((error as { message: string }).message)
												: "it did not start"
										}`,
									),
									undefined,
								),
							),
						)
					// its project's run script goes with it
					if (session.run !== undefined && session.run !== null) {
						yield* runStart(session, session.run, housed.cwd).pipe(Effect.ignore)
					}
				}
				// runs that Kira stopped or that its person took back
				for (const session of sessions) {
					if (session.run === undefined || session.run === null) {
						continue
					}
					if (session.run.stopping || session.run.state._tag === "Over") {
						yield* runStop(session, session.run).pipe(Effect.ignore)
					}
				}
			}),
		)

		/** Run the bridge over one line, until the line ends. */
		const over = (line: Line) =>
			Effect.gen(function* () {
				const say = (words: FromMachine) => line.send(JSON.stringify(words))
				// what this machine can do: run agents not in a terminal, arrange its folders,
				// land a session's branch, take files given before a session begins
				yield* say({
					_tag: "hello",
					can: [
						ACP_SESSIONS,
						...(options.arranging === undefined ? [] : [ARRANGES]),
						...(options.landing === undefined ? [] : [LANDS, LANDS_PULL]),
						...(options.pictures === undefined || kira.file === undefined ? [] : [TAKES_FILES]),
					],
				})
				yield* Effect.forkScoped(Effect.repeat(reconcile, Schedule.spaced(READ_EVERY)))
				// one more read of the sessions takes in every poke that came before it
				const pokes = yield* Queue.sliding<void>(1)
				yield* Effect.forkScoped(Effect.forever(Effect.andThen(Queue.take(pokes), reconcile)))
				yield* Stream.runForEach(line.incoming, (message) => {
					if (typeof message !== "string") {
						return Effect.void
					}
					const words = readToMachine(message)
					if (words === undefined) {
						return Effect.void
					}
					switch (words._tag) {
						case "poke": {
							return Queue.offer(pokes, undefined).pipe(Effect.asVoid)
						}
						case "forget": {
							// a purged session's leftovers go: the agent stops, the worktree is put away
							return Effect.forkScoped(
								Effect.gen(function* () {
									yield* acpSessions.end(words.session).pipe(Effect.catch(() => Effect.void))
									yield* (
										options.places?.settle(words.session).pipe(
											Effect.catch(() => Effect.void),
											Effect.ignore,
										) ?? Effect.void
									)
									yield* say({ _tag: "stopped", ask: words.ask, outcome: { _tag: "Ok" } as const })
								}),
							)
						}
						case "say": {
							// an agent that is not in a terminal: the words are asked for, or the pick
							// answers the ask, on the runner that carries this session
							if (acpSessions.has(words.session) === true) {
								return Effect.forkScoped(
									(words.pick !== undefined
										? acpSessions.pick(words.session, words.pick.ask, words.pick.option)
										: acpSessions.say(words.session, words.text)
									).pipe(
										Effect.catch(() => Effect.void),
										Effect.flatMap(() =>
											say({ _tag: "said", ask: words.ask, outcome: { _tag: "sent" } as const }),
										),
									),
								)
							}
							// an old terminal-era session: there is no agent to say it to
							return Effect.forkScoped(
								say({ _tag: "said", ask: words.ask, outcome: { _tag: "no_terminal" } as const }),
							)
						}
						case "stop": {
							// an agent that is not in a terminal: the turn is cancelled, the agent stays
							if (acpSessions.has(words.session) === true) {
								return Effect.forkScoped(
									acpSessions.stop(words.session).pipe(
										Effect.catch(() => Effect.void),
										Effect.flatMap(() =>
											say({ _tag: "stopped", ask: words.ask, outcome: { _tag: "Ok" } as const }),
										),
									),
								)
							}
							return Effect.forkScoped(
								say({ _tag: "stopped", ask: words.ask, outcome: { _tag: "Ok" } as const }),
							)
						}
						case "push": {
							return Effect.forkScoped(
								Effect.flatMap(
									options.landing?.push(words.session, words.fixes) ?? Effect.succeed(NO_WORKTREES),
									(outcome) => say({ _tag: "pushed", ask: words.ask, outcome }),
								),
							)
						}
						case "pushTo": {
							return Effect.forkScoped(
								Effect.flatMap(
									options.landing?.pushTo(words.session, words.number, words.branch) ??
										Effect.succeed(NO_WORKTREES),
									(outcome) => say({ _tag: "pushedTo", ask: words.ask, outcome }),
								),
							)
						}
						case "merge": {
							return Effect.forkScoped(
								Effect.flatMap(
									options.landing?.merge(words.session, words.number) ??
										Effect.succeed(NO_WORKTREES),
									(outcome) => say({ _tag: "merged", ask: words.ask, outcome }),
								),
							)
						}
						case "arrange": {
							// read apart from the line, so a slow git never holds up words
							return Effect.forkScoped(
								Effect.flatMap(
									(
										options.arranging?.arrange(words.change, words.title) ??
										Effect.succeed({ _tag: "Refused", why: "not_kept" } as const)
									).pipe(Effect.provideService(FileSystem.FileSystem, files)),
									(arranged) => say({ _tag: "arranged", ask: words.ask, arranged }),
								),
							)
						}
						case "patch": {
							// read apart from the line, so a slow git never holds up words
							return Effect.forkScoped(
								Effect.flatMap(
									places?.patch(words.session, words.path) ??
										Effect.succeed({
											_tag: "Failed",
											why: "This machine keeps no worktrees.",
										} as const),
									(patch) => say({ _tag: "patched", ask: words.ask, patch }),
								),
							)
						}
					}
				})
			}).pipe(Effect.scoped)

		return { reconcile, over }
	})
