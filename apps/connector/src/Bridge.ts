import type { CodeEvent } from "@kira/board/CodeFeed"
import type {
	SessionState,
	SessionPlace,
	SessionWork,
	StartFailed,
	StandingDetail,
} from "@kira/board/MachineWords"
import type { MachineArchiving, MachineSession, RunState, RunWanted } from "@kira/wire/MachineApi"
import { oneLine, scriptWords, stayWords } from "@kira/wire/MachineApi"
import {
	ACP_SESSIONS,
	ARRANGES,
	LANDS,
	LANDS_PULL,
	TAKES_FILES,
	readToMachine,
} from "@kira/wire/Machine"
import * as Clock from "effect/Clock"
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
import type { Stays } from "./Archiving.ts"
import { worktreesPath } from "./Places.ts"
import type { Places } from "./Places.ts"

/**
 * The bridge: what the connector does between kira and the agents it runs.
 *
 * It runs an agent session that is not in a terminal for each session the
 * board says is waiting on this machine, and carries what the agent says to
 * kira as feed events. The person's words and their answers go the other way,
 * on the same line.
 */

/** A session on this machine, as the board tells it: the very shape the wire declares. */
export type { MachineSession }

export interface MachineProjects {
	readonly projects: (
		name: string,
	) => Effect.Effect<ReadonlyArray<{ readonly id: string; readonly title: string }>, KiraError>
}

export type { SessionState, StartFailed }

/** How often a going session's worktree is read for what its work changed. */
const WORK_EVERY = 30_000
/** How long a worktree that could not be put away or brought back is left before it is tried again. */
const STAYS_FOR = 10 * 60 * 1000

/** How often the sessions are read when nothing prompts it. */
const READ_EVERY = "20 seconds"

export interface KiraError {
	readonly _tag: "KiraError"
	readonly message: string
	/** The HTTP status kira answered with, when it answered. */
	readonly status?: number
}

/** The machine's line to kira. */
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
		/** another program runs there than the one kira knew of, or nobody can say it is the same */
		restarted?: true,
	) => Effect.Effect<void, KiraError>
	/** Where on this machine a session works. A kira built before it could be said answers 404. */
	readonly housed: (session: string, place: SessionPlace) => Effect.Effect<void, KiraError>
	/** What a session's work changed in its worktree. A kira built before it could be said answers 404. */
	readonly worked: (session: string, work: SessionWork) => Effect.Effect<void, KiraError>
	/** What an agent that is not in a terminal said, as feed events. A kira built before it answers 404. */
	readonly said?: (
		session: string,
		events: ReadonlyArray<CodeEvent>,
	) => Effect.Effect<void, KiraError>
	/** A reply being written, for the live page only. A kira built before it answers 404. */
	readonly preview?: (session: string, id: string, text: string) => Effect.Effect<void, KiraError>
	readonly previewClear?: (session: string, id: string) => Effect.Effect<void, KiraError>
	/** How a session's run of its project's run script stands. */
	readonly ran: (session: string, id: string, state: RunState) => Effect.Effect<void, KiraError>
}

export interface BridgeOptions {
	/** The folder new sessions start in. */
	readonly cwd: string
	/** The folders this machine keeps, which its owner may read and change from kira. Left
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

/** The address the board is told for a session that is not in a terminal. */
const ACP_TERMINAL = "acp"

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
		const { places, pictures } = options
		/**
		 * Says a session's place to kira. A place kira will never take (it was built before
		 * places, or no longer has the session) is not said again; one it could not be
		 * reached for is said at the next reading.
		 */
		const house = (session: string, place: SessionPlace) =>
			kira.housed(session, place).pipe(
				Effect.matchEffect({
					onSuccess: () => places?.said(session, place) ?? Effect.void,
					onFailure: (error) =>
						error.status === 404 || error.status === 400
							? (places?.said(session, place) ?? Effect.void)
							: Effect.void,
				}),
			)

		/**
		 * Whether kira takes what a session's work changed. One built before it could be said
		 * answers 404, and is not asked again while this program runs.
		 */
		let takesWork: "yes" | "no" = "yes"
		/** When each going session's worktree was last read. */
		const workReadAt = new Map<string, number>()
		/**
		 * Says what a session's work changed. What kira will never take as it is (the session is
		 * gone, or the reading is refused) is not said again; when it could not be reached it is
		 * said at the next reading.
		 */
		const tellWork = (session: string, work: SessionWork) =>
			kira.worked(session, work).pipe(
				Effect.matchEffect({
					onSuccess: () => places?.worked(session, work) ?? Effect.void,
					onFailure: (error) => {
						if (error.status === 404) {
							takesWork = "no"
							return Effect.void
						}
						return error.status === 400 || error.status === 403
							? (places?.worked(session, work) ?? Effect.void)
							: Effect.void
					},
				}),
			)

		/** When a worktree that could not be put away or brought back was last tried, and why it could not. */
		const stayed = new Map<string, { readonly at: number; readonly why: string }>()
		/** One that stays is not read through again at every look, and why is said once. */
		const tried = <A extends { readonly _tag: string }>(
			what: string,
			work: Effect.Effect<A | Stays | undefined>,
			saysSo: (why: string) => string,
		) =>
			Effect.gen(function* () {
				const now = yield* Clock.currentTimeMillis
				const before = stayed.get(what)
				if (before !== undefined && now - before.at < STAYS_FOR) {
					return undefined
				}
				const came = yield* work
				if (came?._tag !== "Stays") {
					stayed.delete(what)
					return came
				}
				const why = "why" in came ? came.why : ""
				stayed.set(what, { at: now, why })
				if (before?.why !== why) {
					yield* log(saysSo(stayWords(why)))
				}
				return undefined
			})

		/** Takes an archived session's script as far as it goes now: its worktree waits while it runs. */
		const scripted = (session: string, { project, script }: MachineArchiving) =>
			Effect.gen(function* () {
				if (places === undefined || script === null) {
					return "done" as const
				}
				const came = yield* options.scripts?.came(session) ?? Effect.undefined
				if (came === "going") {
					return "not_yet" as const
				}
				if (came !== undefined) {
					yield* places.scripted(session, came)
					yield* log(`${scriptWords(came)} (${session})`)
					return "done" as const
				}
				const run = yield* places.scripting(session)
				if (run === undefined) {
					return "done" as const
				}
				if (!(yield* options.scripts?.allows(project.id, script) ?? Effect.succeed(false))) {
					yield* places.scripted(session, "not_allowed")
					yield* log(
						`${scriptWords("not_allowed")} To read it and allow it for the next time, run on this machine: bun connector setup (${session})`,
					)
					return "done" as const
				}
				// cut off with this program, it counts as failed and is not run twice
				yield* places.scripted(session, "failed")
				yield* log(`Running the archive script of ${oneLine(project.title)} (${session})`)
				yield* options.scripts?.start(session, { ...run, script }) ?? Effect.void
				return "not_yet" as const
			})

		/** Puts away the worktrees of archived sessions, once nothing of theirs runs here. */
		const putAway = (archived: ReadonlyArray<string>) =>
			Effect.gen(function* () {
				yield* options.scripts?.stopBut(archived) ?? Effect.void
				if (places === undefined || archived.length === 0) {
					return
				}
				const said = yield* kira.archiving ?? Effect.succeed([])
				for (const session of archived) {
					if (runners.has(session) || runningOf(session)) {
						continue
					}
					const how = said.find(({ sessions }) => sessions.includes(session))
					if (how !== undefined && (yield* scripted(session, how)) === "not_yet") {
						continue
					}
					const place = yield* tried(
						session,
						places.putAway(session, how?.deleteBranch === true),
						(why) => `An archived session's worktree stays where it is: ${why}. (${session})`,
					)
					if (place !== undefined) {
						yield* log(
							`Saved the work of an archived session and removed its worktree (${session})`,
						)
					}
				}
			})

		/** Brings back the worktrees of sessions that are archived no more. */
		const bringBack = (live: ReadonlySet<string>) =>
			Effect.gen(function* () {
				if (places === undefined) {
					return
				}
				for (const session of yield* places.away) {
					if (!live.has(session)) {
						continue
					}
					const back = yield* tried(
						`back ${session}`,
						places.restore(session),
						(why) => `A restored session's worktree could not be made again: ${why}. (${session})`,
					)
					if (back !== undefined && "whole" in back) {
						yield* log(
							back.whole
								? `Brought back the worktree of a restored session (${session})`
								: `Brought back the worktree of a restored session, but not all of it. The rest is still saved, in its repository under refs/kira/saved/${session} and in ${worktreesPath()}/${session}.saved`,
						)
					}
				}
			})
		const makeAcps = yield* makeAcp

		const acpSessions = {
			has: (session: string) => runners.has(session),
			// the runner lives on its own: unsupervised, its scope for the session's life
			start: (
				session: MachineSession,
				cwd: string,
				agents: ReadonlyArray<{ readonly id: string; readonly command: string }>,
			) =>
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
								kept: yield* keptRead(session.id),
								said: (events) =>
									(kira.said?.(session.id, events) ?? Effect.void).pipe(Effect.ignore),
								preview: (text) =>
									(kira.preview?.(session.id, session.id, text) ?? Effect.void).pipe(Effect.ignore),
								previewClear: () =>
									(kira.previewClear?.(session.id, session.id) ?? Effect.void).pipe(Effect.ignore),
								told: (state) => kira.told(session.id, state).pipe(Effect.ignore),
								keptRead: () => keptRead(session.id),
								keptWrite: (kept) => keptWrite(session.id, kept),
								log: (line) => Console.log(line),
								run: makeAcps,
							})
							runners.set(session.id, runner)
							// the board learns the session is started here, so it is not offered again
							yield* kira.placed(session.id, ACP_TERMINAL).pipe(Effect.ignore)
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
		const keptRead = (session: string) =>
			Effect.gen(function* () {
				const text = yield* files
					.readFileString(join(dirname(keptPath()), "sessions", `${session}.json`))
					.pipe(Effect.option)
				return Option.isSome(text)
					? Schema.decodeUnknownSync(SessionKept)(JSON.parse(text.value))
					: null
			}).pipe(Effect.catch(() => Effect.succeed(null)))
		const keptWrite = (session: string, kept: SessionKept) =>
			Effect.gen(function* () {
				const dir = join(dirname(keptPath()), "sessions")
				yield* files.makeDirectory(dir, { recursive: true }).pipe(Effect.ignore)
				yield* files.writeFileString(join(dir, `${session}.json`), `${JSON.stringify(kept)}\n`)
			}).pipe(Effect.ignore)

		/** Run scripts: one child process a project, in the session's folder. */
		const runChildren = new Map<
			string,
			{ id: string; session: string; kill(): Effect.Effect<void> }
		>()
		/** Whether a script of this session's project still goes. */
		const runningOf = (session: string) =>
			[...runChildren.values()].some((each) => each.session === session)
		const tellRun = (session: string, id: string, state: RunState) =>
			kira.ran(session, id, state).pipe(Effect.catch(() => Effect.void))

		const runStart = (session: MachineSession, run: RunWanted, cwd: string) =>
			Effect.gen(function* () {
				if (run.script === null) {
					return yield* tellRun(session.id, run.id, {
						_tag: "Over",
						why: "no_script",
						code: null,
						output: "",
					})
				}
				// the script comes from kira, where anyone in the workspace may write it: it runs
				// only once this machine's owner allowed that very text here (bun connector setup)
				const project = session.project?.id ?? ""
				if (
					!(yield* (
						options.agreed?.is(project, { _tag: "Run", script: run.script }) ??
						Effect.succeed(false)
					))
				) {
					if (run.state._tag !== "Asks") {
						yield* tellRun(session.id, run.id, { _tag: "Asks" })
						yield* log(
							`"${oneLine(session.title)}" waits: its project has a run script. To read it and allow it, run on this machine: bun connector setup`,
						)
					}
					return
				}
				// a project has one run at a time on a machine: starting this one stops its other
				const key = session.project?.id ?? session.id
				const other = runChildren.get(key)
				if (other !== undefined && other.id !== run.id) {
					if (!run.alone) {
						return
					}
					runChildren.delete(key)
					yield* other.kill()
					yield* tellRun(other.session, other.id, {
						_tag: "Over",
						why: "replaced",
						code: null,
						output: "",
					})
				}
				const spawner = yield* ChildProcessSpawner
				const port = 39_400 + (runChildren.size % 20)
				const place = yield* places?.made(session.id) ?? Effect.undefined
				const child = yield* spawner
					.spawn(
						// the run script runs in the session's folder, told which session and port
						// it serves, as the hosted ones are
						// biome-ignore lint: the script is kira's own words
						ChildProcess.make("/bin/sh", ["-c", run.script], {
							cwd,
							env: {
								KIRA_SESSION: session.id,
								KIRA_PORT: String(port),
								KIRA_PROJECT: session.project?.id ?? "",
								...(place === undefined
									? {}
									: {
											KIRA_WORKTREE: place.path,
											KIRA_ROOT: place.root,
											KIRA_BRANCH: place.branch,
											KIRA_BASE: place.base,
										}),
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
					session: session.id,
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
							// stopped or replaced on purpose, it was said then
							if (runChildren.get(key)?.id !== run.id) {
								return
							}
							runChildren.delete(key)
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

		const runStop = (session: MachineSession) =>
			Effect.gen(function* () {
				const key = session.project?.id ?? session.id
				const held = runChildren.get(key)
				if (held === undefined) {
					return
				}
				runChildren.delete(key)
				yield* held.kill()
				yield* tellRun(session.id, held.id, {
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
					yield* runStop(session).pipe(Effect.ignore)
					if (runners.has(session.id)) {
						yield* acpSessions.end(session.id).pipe(Effect.catch(() => Effect.void))
					}
					yield* kira.told(session.id, "ended").pipe(Effect.catch(() => Effect.void))
				}
			})

		/** Where each session's agent was started on this machine: its run script goes there too. */
		const cwds = new Map<string, string>()

		/** Makes each session's run what kira wants of it, and says how it stands where kira has not heard. */
		const runs = (sessions: ReadonlyArray<MachineSession>) =>
			Effect.gen(function* () {
				for (const session of sessions) {
					const { run } = session
					if (run === undefined || run === null) {
						continue
					}
					const held = runChildren.get(session.project?.id ?? session.id)
					if (
						session.state === "ended" ||
						session.ending === true ||
						run.stopping ||
						run.state._tag === "Over"
					) {
						if (held?.id === run.id) {
							yield* runStop(session).pipe(Effect.ignore)
						}
						continue
					}
					if (held?.id === run.id) {
						continue
					}
					if (run.state._tag === "Going") {
						// nothing here holds it: this program started again since, and nobody saw how it ended
						yield* tellRun(session.id, run.id, {
							_tag: "Over",
							why: "exited",
							code: null,
							output: "",
						})
						continue
					}
					const cwd = cwds.get(session.id)
					if (cwd !== undefined) {
						yield* runStart(session, run, cwd).pipe(Effect.ignore)
					}
				}
			})

		/** Start an agent for every acp session that waits for one. One at a time, so none starts twice. */
		const reconcile = one.withPermits(1)(
			Effect.gen(function* () {
				const sessions = yield* kira.sessions
				const archived = yield* kira.archived ?? Effect.succeed([])
				const live = new Set(sessions.map(({ id }) => id))
				// agents are read at each look: one added in kira runs without a restart
				const agents = yield* options.arranging?.agentsOf ?? Effect.succeed([])
				yield* bringBack(live)
				// an archived session is not among them: the pictures sent to it go
				yield* pictures?.clearBut(live) ?? Effect.void
				yield* endAsked(sessions)
				for (const session of sessions) {
					// terminals are gone: only agent sessions that are not in a terminal run.
					// An old terminal-era row decodes, and ends here with why, so its page says so.
					if (session.harness !== "acp") {
						if (session.state !== "ended") {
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
					// in a worktree and on a branch of its own, where the folder is a repository
					const housed =
						places === undefined
							? { place: { _tag: "Folder", path: folder } as const, cwd: folder }
							: yield* places.house(session.id, folder, session.start)
					cwds.set(session.id, housed.cwd)
					yield* acpSessions
						.start(session, housed.cwd, agents)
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
					yield* house(session.id, housed.place)
					if ("note" in housed && housed.note !== undefined) {
						yield* log(`"${session.title}": ${housed.note}`)
					}
				}
				yield* runs(sessions)
				// a worktree whose agent is over is removed if nothing was left in it, and kept
				// otherwise; then kira is told every place it has not taken
				if (places !== undefined) {
					const waiting = new Set(
						sessions.flatMap(({ id, harness, state }) =>
							harness === "acp" && state !== "ended" && !runners.has(id) ? [id] : [],
						),
					)
					for (const session of yield* places.open) {
						if (!runners.has(session) && !waiting.has(session) && !runningOf(session)) {
							const place = yield* places.settle(session)
							if (place?._tag === "Worktree") {
								yield* log(
									`Kept the work of a session that ended, in ${place.path} on ${place.branch}`,
								)
							}
						}
					}
					yield* putAway(archived)
					yield* places.measure
					// what each one's work changed: read now and then while it goes, and once more
					// as it was left when it ended
					if (takesWork === "yes") {
						const now = yield* Clock.currentTimeMillis
						const due = (session: string) =>
							live.has(session) &&
							!waiting.has(session) &&
							(!runners.has(session) || now - (workReadAt.get(session) ?? 0) >= WORK_EVERY)
						for (const { session, work } of yield* places.unworked(due)) {
							if (takesWork === "yes") {
								yield* tellWork(session, work)
							}
						}
						for (const session of runners.keys()) {
							if (due(session)) {
								workReadAt.set(session, now)
							}
						}
					}
					for (const { session, place } of yield* places.unsaid) {
						if (live.has(session) || archived.includes(session)) {
							yield* house(session, place)
						}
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
									yield* say({ _tag: "stopped", ask: words.ask, outcome: "stopped" as const })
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
											say({ _tag: "said", ask: words.ask, outcome: "sent" as const }),
										),
									),
								)
							}
							// an old terminal-era session: there is no agent to say it to
							return Effect.forkScoped(
								say({ _tag: "said", ask: words.ask, outcome: "no_terminal" as const }),
							)
						}
						case "stop": {
							// an agent that is not in a terminal: the turn is cancelled, the agent stays
							if (acpSessions.has(words.session) === true) {
								return Effect.forkScoped(
									acpSessions.stop(words.session).pipe(
										Effect.catch(() => Effect.void),
										Effect.flatMap(() =>
											say({ _tag: "stopped", ask: words.ask, outcome: "stopped" as const }),
										),
									),
								)
							}
							return Effect.forkScoped(
								say({ _tag: "stopped", ask: words.ask, outcome: "no_terminal" as const }),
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
									options.landing?.merge(words.session, words.pull) ?? Effect.succeed(NO_WORKTREES),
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
						case "open": {
							// there are no terminals here to show
							return say({
								_tag: "closed",
								view: words.view,
								reason: "A session here is not in a terminal.",
							})
						}
						case "resize":
						case "close":
						case "turns": {
							// a terminal's size and a terminal's turns: this machine keeps none, and
							// never said it does, so kira does not ask
							return Effect.void
						}
					}
				})
			}).pipe(Effect.scoped)

		return { reconcile, over }
	})
