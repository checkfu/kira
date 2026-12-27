import type { KeptAgent } from "./Agents.ts"
import { makeDeliveries } from "./Deliveries.ts"
import type { Attempt, Came, Deliveries } from "./Deliveries.ts"
import type {
	AgentOptions,
	Arrangement,
	CodeEvent,
	FolderFault,
	MachineArchiving,
	MachineOwnProgram,
	MachineProjectServers,
	MachineRepo,
	MachineServer,
	OwnProgram,
	ServerTried,
	MachineSession,
	NoTurn,
	RunState,
	RunWanted,
	SessionState,
	SessionPlace,
	SetupState,
	SessionWork,
	StartFailed,
	StandingDetail,
	TurnTold,
	FilesTold,
	FilesWant,
	TurnWant,
} from "@kira/wire/MachineApi"
import {
	goesOnNote,
	isSamePlan,
	NAMED_MOST,
	oneLine,
	scriptWords,
	stayWords,
} from "@kira/wire/MachineApi"
import {
	ACP_SESSIONS,
	ATTACHES,
	ARRANGES,
	GOES_ON,
	LANDS,
	LANDS_PULL,
	LISTS_BRANCHES,
	LISTS_CONVERSATIONS,
	REVIEWS,
	FOLLOW_UP_PICTURES,
	NAMES,
	NAMES_FOLDER,
	COMMITS,
	COMMITS_AT_REST,
	TAKES_SERVERS,
	RUNS_BOTS,
	LANDS_EACH,
	ACTS_IN_FOLDERS,
	RUNS_PROGRAMS,
	PULL_WORDS,
	KEEPS_TURNS,
	READS_FILES,
	PICKS_ELEMENTS,
	RUN_LOGS,
	WRITES_FILES,
	SETS_MODE,
	SETS_OPTIONS,
	SHELLS,
	TAKES_FILES,
	readToMachine,
	unpackView,
} from "@kira/wire/Machine"
import type { FromMachine, LeftBehind, ModeOutcome, ToMachine } from "@kira/wire/Machine"
import { DATA_LINE } from "@kira/wire/DataLine"
import * as Clock from "effect/Clock"
import * as Console from "effect/Console"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as FiberHandle from "effect/FiberHandle"
import * as FiberMap from "effect/FiberMap"
import * as FileSystem from "effect/FileSystem"
import * as Option from "effect/Option"
import * as Queue from "effect/Queue"
import * as Ref from "effect/Ref"
import * as Result from "effect/Result"
import * as Schedule from "effect/Schedule"
import * as Semaphore from "effect/Semaphore"
import * as Stream from "effect/Stream"
import type { ChildProcessSpawner } from "effect/process/ChildProcessSpawner"
import { Scope } from "effect/Scope"
import type { WebSocketConstructor } from "effect/socket/Socket"
import { join } from "node:path"
import { botFoldersPath } from "./Folders.ts"
import type { ArchiveScripts } from "./ArchiveScripts.ts"
import { BrowserError } from "./BrowserPipe.ts"
import type { Browsers } from "./Browsers.ts"
import type { Arranging } from "./Arranging.ts"
import { botServer, makeAcp, SESSION_SERVER } from "./Acp.ts"
import type { AcpError, KiraKey } from "./Acp.ts"
import type { Programs } from "./Programs.ts"
import { serversFor, withOneMore } from "./ToolServers.ts"
import type { Variables } from "./ToolServers.ts"
import { forgetKept, setWaitsAside, readKept, runAcpSession, writeKept } from "./AcpSessions.ts"
import type { AcpRunner } from "./AcpSessions.ts"
import type { Agreements } from "./Allowing.ts"
import { Broken, serveChannels } from "./DataLine.ts"
import type { Landing } from "./Landing.ts"
import { deliverToAgent } from "./Pictures.ts"
import type { Pictures } from "./Pictures.ts"
import type { FolderActs } from "./FolderActs.ts"
import { makePickServer } from "./PickServer.ts"
import { reaching } from "./Reach.ts"
import { makeRunScripts } from "./RunScripts.ts"
import { makeSetupScripts, setupFailedWords } from "./SetupScripts.ts"
import { makeShells } from "./Shells.ts"
import type { Shells, ShellsNeed } from "./Shells.ts"
import { worktreesPath } from "./Places.ts"
import type { RepoStart, SessionPlaces } from "./SessionPlaces.ts"
import { forkedNote } from "./TurnNotes.ts"
import type { Stays } from "./Archiving.ts"

const noFiles = (why: string): FilesTold => ({ _tag: "Not", why })
const noTurn = (why: NoTurn): TurnTold => ({ _tag: "Not", why })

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
	readonly local?: boolean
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
	/** The projects with tool servers, as that reading said. */
	readonly servers?: Effect.Effect<ReadonlyArray<MachineProjectServers>>
	/** The programs this machine's owner gave their bots, as that reading said. */
	readonly programs?: Effect.Effect<ReadonlyArray<MachineOwnProgram>>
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
	/** What a session's agent lets its person choose. A kira built before it could be said answers 404. */
	readonly offers?: (session: string, options: AgentOptions) => Effect.Effect<void, KiraError>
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
	/** How far making a session's worktree ready is. Left out, no setup is run here. */
	readonly setup?: (session: string, state: SetupState) => Effect.Effect<void, KiraError>
	/** kira's door for a session its person gave kira's tools, with a key made now. Left out, none is given them. */
	readonly tools?: (session: string) => Effect.Effect<KiraKey, KiraError>
}

export interface BridgeOptions {
	readonly deliveries?: Deliveries
	/** The folder new sessions start in. */
	readonly cwd: string
	/** The folders this machine keeps, which its owner may read and change from kira. Left
	 * out, every session starts in `cwd`. */
	readonly arranging?: Arranging
	/** Gives each session a worktree of its own where its folder is a repository. Left out, each works in its folder. */
	readonly places?: SessionPlaces
	/** Pushes a session's branch, opens its pull request and merges it, at its owner's press. Left out, none is. */
	readonly landing?: Landing
	/** What this machine's owner agreed may make a worktree ready. Left out, nothing is agreed to. */
	readonly agreed?: Agreements
	/** This machine's environment, for the tool servers whose secrets it holds. Left out, none is set. */
	readonly variables?: Variables
	/** Runs the programs this machine's owner gave their bots. Left out, none is. */
	readonly programs?: Programs
	/** The browser a session's agent may be given. Left out, none is. */
	readonly browsers?: Pick<Browsers, "server" | "show">
	/** Tries a tool server its owner allowed. Left out, none can be tried here. */
	readonly tryServer?: (server: MachineServer) => Effect.Effect<ServerTried>
	/** Runs projects' archive scripts, the ones this machine's owner allowed. Left out, none is run. */
	readonly scripts?: ArchiveScripts
	/** The kira this is the bridge to, said with what is kept of each session. */
	readonly door?: string
	/** Keeps the pictures sent to each session. Left out, a message with pictures is refused. */
	readonly pictures?: Pictures
	/** Opens shells for this machine's owner, where they allow them. Left out, there are none here. */
	readonly shells?: ShellsNeed
	/** Dials this machine's data line, and opens a WebSocket here. Left out, kira is passed nothing of
	 * what runs here. */
	readonly data?: {
		readonly dial: Effect.Effect<{ readonly line: Line }, { readonly message: string }, Scope>
		readonly connect: WebSocketConstructor["Service"]
	}
	/** Does what a bot of this machine's owner does in the folders they gave it here. Left out, none does. */
	readonly folderActs?: FolderActs
	readonly log?: (line: string) => Effect.Effect<void>
}

/** The address the board is told for a session that is not in a terminal. */
const ACP_TERMINAL = "acp"

/** Whether a session's agent may start now: or why it does not, in the words its session says. */
type Readied =
	| { readonly _tag: "Now" }
	| { readonly _tag: "NotYet" }
	| { readonly _tag: "Failed"; readonly words: string }

const NOW: Readied = { _tag: "Now" }
const NOT_YET: Readied = { _tag: "NotYet" }

/** What kira answers to something it will never take as it is: the session is gone, say. Not said again. */
const REFUSES_FOR_GOOD: ReadonlySet<number> = new Set([400, 403, 404, 409])

const failed = (
	{ project }: MachineSession,
	{ code, output }: { readonly code: number | null; readonly output: string },
): Readied => ({ _tag: "Failed", words: setupFailedWords(project?.title ?? "", code, output) })

const NO_WORKTREES = { _tag: "Refused", why: "no_worktree", said: "" } as const

/** When kira is asked again for what it did not take: soon, then each half minute at most, and not
 * all machines at once. */
const ASK_AGAIN = Schedule.min([
	Schedule.exponential("1 second"),
	Schedule.spaced("30 seconds"),
]).pipe(Schedule.jittered)

const unanswered = (error: KiraError): boolean =>
	error.local !== true &&
	(error.status === undefined || error.status >= 500 || error.status === 429)

/** Says it to kira until kira answers: a session whose place or standing is lost stays as it was. */
const tell = (words: Effect.Effect<void, KiraError>) =>
	words.pipe(Effect.retry({ while: unanswered, schedule: ASK_AGAIN }), Effect.ignore({ log: true }))

/** Says to kira how a session's run of its project's run script stands. A kira that could not be told is
 * said in the log, never dropped without a trace. */
const toldRun = (kira: Kira, session: string, id: string, state: RunState): Effect.Effect<void> =>
	kira.ran(session, id, state).pipe(Effect.ignore({ log: true }))

/** Whether kira may be asked again: it could not be reached or could not answer, not refused in words. */
/**
 * What a person is told when a project made from a repository has no folder on this machine: the
 * folder is theirs to give (`bun connector folder`), and the session is started again after.
 */
const noFolderWords = (title: string, repo: string): string => {
	const name = repo.replace(/^https:\/\/github\.com\//u, "")
	return `No folder for ${name} on this machine yet. Keep one for it here with: bun connector folder "${title}" <its folder>. Then start a new session.`
}

/** What a person is told where one of a session's several repositories has no folder here. */
const noRepoFolderWords = (repo: string): string =>
	`No folder for ${repo.replace(/^https:\/\/github\.com\//u, "")} on this machine yet. Choose one on this machine's page, then start a new session.`

/** What a person is told where one of them could not be given a folder in the session's. */
const noneOfItWords = (name: string): string =>
	`git could not make a folder of ${name} for this session, so none was kept of its other repositories either. Check that repository's folder on this machine, then start a new session.`

/** What a person is told where the session would have had to work in their own checkout. */
const NOT_HOUSED =
	"git could not give this session a folder of its own on this machine, so its agent was not started: it would have changed the files of your own checkout. The machine may have been too busy, or the folder this session had was removed. Check the repository there, then start a new session."

/** What a person is told where this machine's own list of folders can't be read. */
const FOLDERS_UNREAD =
	"This machine could not read its project folder settings. Check the connector log for repair instructions."

/** What a person is told where a session made from a turn of another has nothing to begin from. */
const NO_FORK =
	"This session could not begin from that turn: this machine no longer has the files as they were then, or git could not put them in a folder of their own. The earlier session is as it was. Fork a later turn of it."

/** What a person is told where a session that goes on from another can't have that one's folder. */
const NO_FOLDER =
	"This session could not go on in the folder of the earlier one: that folder is not on this machine any more, or could not be taken over, so its files would be missing. Look for it in the earlier session."

/** What a person is told when the folder kept for their project on this machine will not do. */
const keptFolderWords = (repo: string, fault: FolderFault): string => {
	const name = repo.replace(/^https:\/\/github\.com\//u, "")
	const of = `The folder kept for ${name} on this machine`
	const then = "Change it on this machine's page, then start a new session."
	switch (fault) {
		case "missing":
			return `${of} is not there any more. ${then}`
		case "no_repository":
			return `${of} is not a git repository. ${then}`
		case "other_repo":
			return `${of} is for another repo. ${then}`
		default:
			return `${of} will not do. ${then}`
	}
}

/**
 * What stayed of a deleted session on this machine, in words for its own log: what it is, and
 * what to do so it goes when kira asks again.
 */
const leftWords = (each: LeftBehind): string => {
	switch (each._tag) {
		case "Folder":
			return `its folder ${each.path} is still there, as something holds it: close what has it open`
		case "Branch":
			return `its branch ${each.name} is still there, checked out at ${each.at}: switch that checkout to another branch`
		case "Saved":
			return `what was saved of it is still under ${each.name}`
	}
}

export const makeBridge = (
	kira: Kira,
	options: BridgeOptions,
): Effect.Effect<Bridge, never, Scope | FileSystem.FileSystem | ChildProcessSpawner> =>
	Effect.gen(function* () {
		const deliver = options.deliveries ?? (yield* makeDeliveries)
		const log = options.log ?? (() => Effect.void)
		const files = yield* FileSystem.FileSystem
		const one = yield* Semaphore.make(1)
		const publishing = yield* Semaphore.make(1)
		/** Two saves of a file never both find what they began from. */
		const saving = yield* Semaphore.make(1)
		const publish = <A, E, R>(work: Effect.Effect<A, E, R>) =>
			Effect.forkScoped(publishing.withPermits(1)(work))

		/**
		 * The agent sessions running here, the fiber of each by its session's id. One that ends, however
		 * it ended, leaves the map; and when the bridge goes they all go, each taking its agent with it.
		 */
		const running = yield* FiberMap.make<string>()
		/** by agent, what is used of the plan it runs on, as its sessions here last read it */
		const plans = yield* Ref.make<Arrangement["plans"]>({})
		/**
		 * Each running session's runner once its agent has started, which is where the person's words, an
		 * answer to an ask, a stop and an end go. A session whose agent never starts fails whoever waits.
		 */
		const runners = yield* Ref.make<ReadonlyMap<string, Deferred.Deferred<AcpRunner, AcpError>>>(
			new Map(),
		)
		/** The sessions here that are a bot's, each with the bot as kira last said it. */
		const bots = new Map<string, NonNullable<MachineSession["bot"]>>()
		/** The sessions whose agent runs here now, as of this reading. */
		const runningNow = () => Ref.get(runners).pipe(Effect.map((all) => new Set(all.keys())))
		/** The runner of a session, once its agent has started; none for a session that is not running here. */
		const runnerOf = (session: string) =>
			Ref.get(runners).pipe(
				Effect.flatMap((all) => {
					const ready = all.get(session)
					return ready === undefined
						? Effect.succeed(Option.none<AcpRunner>())
						: Effect.asSome(Deferred.await(ready))
				}),
			)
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
		const putAway = (archived: ReadonlyArray<string>, running: ReadonlySet<string>) =>
			Effect.gen(function* () {
				yield* options.scripts?.stopBut(archived) ?? Effect.void
				if (places === undefined || archived.length === 0) {
					return
				}
				const said = yield* kira.archiving ?? Effect.succeed([])
				for (const session of archived) {
					if (running.has(session) || runScripts.isGoing(session)) {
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
								: `Brought back the worktree of a restored session, but not all of it. The rest is still saved, in its repository under refs/kira/saved/${session} and beside its folder in ${worktreesPath()}`,
						)
					}
				}
			})
		const makeAcps = yield* makeAcp

		const variables = options.variables ?? (() => undefined)
		const browsers: Pick<Browsers, "server" | "show"> = options.browsers ?? {
			server: () =>
				Effect.fail(new BrowserError({ message: "this machine's connector gives none." })),
			show: () => Effect.fail(new Broken({ message: "This machine's connector shows no browser" })),
		}
		/** Whether this machine's owner said yes to this very server for a project. */
		const allowsServer = (project: string | null, server: MachineServer) =>
			project === null
				? Effect.succeed(false)
				: (options.agreed?.is(project, { _tag: "Server", server }) ?? Effect.succeed(false))

		const triedServer = (project: string, server: MachineServer) =>
			Effect.gen(function* () {
				const result: ServerTried = !(yield* allowsServer(project, server))
					? { _tag: "NotAllowed" }
					: options.tryServer === undefined
						? { _tag: "Failed", detail: "This connector can't try a server." }
						: yield* options.tryServer(server)
				return { _tag: "Tried", result } as const
			})

		const triedProgram = (program: OwnProgram) =>
			(
				options.programs?.attempt(program) ??
				Effect.succeed({ _tag: "NotAllowed" } satisfies ServerTried)
			).pipe(Effect.map((result) => ({ _tag: "Tried", result }) as const))

		/** Does something to a session's files between two turns; none while one goes. */
		const betweenTurns = <A>(session: string, work: Effect.Effect<A>) =>
			Effect.flatMap(runnerOf(session), (ready) =>
				// with no agent running here there is no turn to wait for
				Option.isNone(ready) ? Effect.asSome(work) : ready.value.atRest(work),
			)

		const acpSessions = {
			has: (session: string) => FiberMap.has(running, session),
			/** Runs a session's agent on a fiber of its own, for the session's life. Words sent before the
			 * agent runs wait for it. */
			start: (
				session: MachineSession,
				cwd: string,
				agents: ReadonlyArray<KeptAgent>,
				/** why it may not start here: said in its chat, and it ends */
				refusal: string | null = null,
				/** what its agent is told ahead of its first words, of the session it was made from */
				before?: string,
			) =>
				Effect.gen(function* () {
					if (yield* FiberMap.has(running, session.id)) {
						return
					}
					const ready = yield* Deferred.make<AcpRunner, AcpError>()
					yield* Ref.update(runners, (all) => new Map(all).set(session.id, ready))
					yield* FiberMap.run(
						running,
						session.id,
					)(
						Effect.scoped(
							Effect.gen(function* () {
								// kira takes how a session stands only once it has its place
								const placed = yield* Deferred.make<void>()
								const life = yield* Effect.scope
								// the agent the session names, of this machine's
								const runs = agents.find((each) => each.id === (session.agent ?? ""))
								const runner = yield* runAcpSession({
									session: session.id,
									title: session.title,
									// an agent that is not among this machine's runs none, and the session says so
									command: runs?.command ?? null,
									env: runs?.env,
									agentName: runs?.name ?? session.agent ?? null,
									refusal,
									cwd,
									conversation: session.conversation,
									prompt: session.prompt ?? null,
									attached: session.attached,
									before,
									about: session.bot?.about,
									held: () => bots.get(session.id)?.held,
									lastSeq: session.lastSeq,
									wasAtWork: session.state === "working" || session.state === "waiting",
									kept: yield* readKept(session.id).pipe(
										Effect.provideService(FileSystem.FileSystem, files),
									),
									begins: session.begins,
									tools:
										session.tools === true && kira.tools !== undefined
											? kira.tools(session.id).pipe(
													Effect.map((given) => ({
														...given,
														name:
															session.bot === undefined
																? SESSION_SERVER
																: botServer(session.bot.id),
													})),
													// a key kira would not make leaves the session without its tools, said here
													Effect.catch((error) =>
														Console.log(
															`"${session.title}": kira made no key to its tools: ${error.message}`,
														).pipe(Effect.as(null)),
													),
												)
											: undefined,
									servers: (http) =>
										Effect.gen(function* () {
											if (session.bot !== undefined) {
												return yield* (
													options.programs?.given(session.bot.programs ?? []) ??
													Effect.succeed({ given: [], left: [] })
												)
											}
											const { given, left } = yield* serversFor({
												servers: session.servers ?? [],
												allowed: (server) => allowsServer(session.project?.id ?? null, server),
												variables,
												http,
											})
											if (session.browser !== true) {
												return { given, left }
											}
											// open for as long as its agent runs here
											const browser = yield* Effect.result(
												Effect.provideService(browsers.server(session.id), Scope, life),
											)
											return Result.isSuccess(browser)
												? { given: withOneMore(given, browser.success), left }
												: { given, left: [...left, `browser: ${browser.failure.message}`] }
										}),
									said: (events) =>
										(kira.said?.(session.id, events) ?? Effect.void).pipe(
											Effect.retry({ while: unanswered, schedule: ASK_AGAIN }),
										),
									preview: (text) =>
										(kira.preview?.(session.id, session.id, text) ?? Effect.void).pipe(
											Effect.ignore({ log: true }),
										),
									previewClear: () =>
										(kira.previewClear?.(session.id, session.id) ?? Effect.void).pipe(
											Effect.ignore({ log: true }),
										),
									told: (state) =>
										// kira stopped naming it, so it knows: said now, it could end one named again since
										state === "ended" && session.bot !== undefined && !bots.has(session.id)
											? Effect.void
											: Effect.andThen(
													// one that never started has no place: it says only that it is over
													state === "ended" ? Effect.void : Deferred.await(placed),
													tell(kira.told(session.id, state)),
												),
									offers: (choices) =>
										Effect.andThen(
											Deferred.await(placed),
											tell(kira.offers?.(session.id, choices) ?? Effect.void),
										),
									limits: (limits) =>
										session.agent === undefined || session.agent === null
											? Effect.void
											: Ref.update(plans, (known) => ({ ...known, [session.agent ?? ""]: limits })),
									// one kept nowhere is a turn that can't be taken back, and never one that can't begin
									turnBegins: (said) => places?.turnBegins(session.id, said) ?? Effect.succeed([]),
									keptWrite: (kept) =>
										writeKept(session.id, {
											...kept,
											...(options.door === undefined ? {} : { door: options.door }),
										}).pipe(
											Effect.provideService(FileSystem.FileSystem, files),
											Effect.tapError((error) =>
												log(`Could not keep how a session stands. ${error.message}`),
											),
										),
									log: (line) => Console.log(line),
									run: makeAcps,
								})
								yield* Deferred.succeed(ready, runner)
								// the board learns the session is started here, so it is not offered again
								yield* tell(kira.placed(session.id, ACP_TERMINAL))
								yield* tell(kira.offers?.(session.id, yield* runner.options) ?? Effect.void)
								yield* Deferred.succeed(placed, undefined)
								yield* runner.exited
							}),
						).pipe(
							// a runner that never started is said with its why, and nobody waits for it
							Effect.onError((cause) => Deferred.failCause(ready, cause)),
							Effect.ignore({ log: true }),
							// a session that is not running here is not one words wait for, nor has it a shell
							Effect.ensuring(
								Effect.andThen(
									Ref.update(runners, (all) => {
										const rest = new Map(all)
										rest.delete(session.id)
										return rest
									}),
									shells?.endOf(session.id) ?? Effect.void,
								),
							),
						),
					)
				}).pipe(Effect.asVoid),
			say: (words: Extract<ToMachine, { _tag: "say" }>, attempt?: Attempt): Effect.Effect<Came> =>
				Effect.gen(function* () {
					const ready = yield* runnerOf(words.session)
					if (Option.isNone(ready)) {
						return "no_terminal" as const
					}
					if (words.pick !== undefined) {
						// one it no longer asks was answered, taken back, or cut off with this program
						return (yield* ready.value.pick(words.pick.ask, words.pick.option))
							? ("sent" as const)
							: ("failed" as const)
					}
					const hand = deliverToAgent(ready.value, words, pictures, attempt)
					if (attempt === undefined) {
						return yield* hand
					}
					return yield* Effect.raceFirst(
						hand,
						ready.value.exited.pipe(Effect.andThen(attempt.ended), Effect.andThen(attempt.answer)),
					)
				}).pipe(Effect.orElseSucceed(() => "failed" as const)),
			stop: (session: string) =>
				runnerOf(session).pipe(
					Effect.flatMap((ready) => (Option.isNone(ready) ? Effect.void : ready.value.stop)),
				),
			/**
			 * Puts its files back between two turns of its agent, and not beside a landing or a commit of
			 * them. One with no agent running here has no turn to wait for.
			 */
			turns: (session: string, want: TurnWant): Effect.Effect<TurnTold> =>
				Effect.gen(function* () {
					if (places === undefined) {
						return noTurn("no_worktree")
					}
					const asked = places.turns(session, want)
					if (want._tag !== "PutBack") {
						return yield* asked
					}
					return Option.getOrElse(yield* betweenTurns(session, one.withPermits(1)(asked)), () =>
						noTurn("working"),
					)
				}).pipe(Effect.orElseSucceed(() => noTurn("failed"))),
			/** Reads its files at any time, and writes one only between two turns of its agent. */
			files: (session: string, want: FilesWant): Effect.Effect<FilesTold> =>
				Effect.gen(function* () {
					if (places === undefined) {
						return noFiles("This machine keeps no worktrees.")
					}
					const asked = places.files(session, want)
					if (want._tag !== "Write") {
						return yield* asked
					}
					return Option.getOrElse(yield* betweenTurns(session, saving.withPermits(1)(asked)), () =>
						noFiles("Its agent is at work. Wait for it to finish, or stop it, then save."),
					)
				}).pipe(Effect.orElseSucceed(() => noFiles("Its machine could not do that."))),
			/** Has its agent changed while it goes; one that is not running here is said to be so. */
			setting: (
				session: string,
				change: (runner: AcpRunner) => Effect.Effect<ModeOutcome>,
			): Effect.Effect<ModeOutcome> =>
				runnerOf(session).pipe(
					Effect.flatMap((ready) =>
						Option.isNone(ready) ? Effect.succeed("not_running" as const) : change(ready.value),
					),
					Effect.orElseSucceed(() => "not_running" as const),
				),
			/** True when a started agent published its own end. A booting agent has no runner to ask. */
			end: (session: string) =>
				Effect.gen(function* () {
					const ready = (yield* Ref.get(runners)).get(session)
					const ended =
						ready !== undefined &&
						(yield* Deferred.isDone(ready)) &&
						(yield* Deferred.await(ready).pipe(
							Effect.flatMap((runner) => Effect.andThen(runner.end, runner.exited)),
							Effect.as(true),
							Effect.timeoutOrElse({ duration: "5 seconds", orElse: () => Effect.succeed(false) }),
							Effect.orElseSucceed(() => false),
						))
					yield* FiberMap.remove(running, session)
					return ended
				}),
		}

		/** What a program run in a session's folder is told of it, in its environment. */
		const toldOf = (session: string, project: string) =>
			Effect.map(places?.made(session) ?? Effect.undefined, (place) => ({
				KIRA_SESSION: session,
				KIRA_PROJECT: project,
				...place?.env,
			}))

		const runScripts = yield* makeRunScripts((session, run, state) =>
			toldRun(kira, session, run, state),
		)
		const picks = yield* makePickServer(runScripts.listens)

		const runStart = (session: MachineSession, run: RunWanted, cwd: string) =>
			Effect.gen(function* () {
				if (run.script === null) {
					return yield* toldRun(kira, session.id, run.id, {
						_tag: "Over",
						why: "no_script",
						code: null,
						output: "",
					})
				}
				// the script comes from kira, where anyone in the workspace may write it: it runs
				// only once this machine's owner allowed that very text here (bun connector setup)
				const project = session.project?.id ?? null
				if (
					project === null ||
					!(yield* (
						options.agreed?.is(project, { _tag: "Run", script: run.script }) ??
						Effect.succeed(false)
					))
				) {
					if (run.state._tag !== "Asks") {
						yield* toldRun(kira, session.id, run.id, { _tag: "Asks" })
						yield* log(
							`"${oneLine(session.title)}" waits: its project has a run script. To read it and allow it, run on this machine: bun connector setup`,
						)
					}
					return
				}
				if (run.alone) {
					for (const other of runScripts.goingOf(project)) {
						const replaced = runScripts.of(other)
						if (other !== session.id && replaced !== undefined) {
							yield* runScripts.stop(other, "replaced")
							yield* toldRun(kira, other, replaced.id, {
								_tag: "Over",
								why: "replaced",
								code: null,
								output: "",
							})
						}
					}
				}
				// one this session still has here is of a run kira no longer knows
				yield* runScripts.stop(session.id)
				const state = yield* runScripts.start(session.id, {
					id: run.id,
					project,
					script: run.script,
					cwd,
					env: yield* toldOf(session.id, project),
				})
				yield* toldRun(kira, session.id, run.id, state)
			})

		/** Where each session's agent was started on this machine: its run script and shells go there too. */
		const cwds = new Map<string, { readonly cwd: string; readonly project: string }>()

		const shells: Shells | undefined =
			options.shells === undefined
				? undefined
				: yield* makeShells(
						options.shells,
						(session) =>
							Effect.gen(function* () {
								const at = cwds.get(session)
								return at === undefined || !(yield* acpSessions.has(session))
									? undefined
									: { cwd: at.cwd, env: yield* toldOf(session, at.project) }
							}),
						log,
					)

		/** Makes each session's run what kira wants of it, and says how it stands where kira has not heard. */
		const runs = (sessions: ReadonlyArray<MachineSession>) =>
			Effect.gen(function* () {
				const wanted = new Set(
					sessions.flatMap(({ id, run }) => (run === undefined || run === null ? [] : [id])),
				)
				for (const session of runScripts.sessions()) {
					if (!wanted.has(session)) {
						yield* runScripts.stop(session)
						runScripts.forget(session)
					}
				}
				for (const session of sessions) {
					const { run } = session
					if (run === undefined || run === null) {
						continue
					}
					if (session.state === "ended" || session.ending === true || run.stopping) {
						yield* runScripts.stop(session.id)
						if (run.state._tag !== "Over") {
							yield* toldRun(kira, session.id, run.id, {
								_tag: "Over",
								why: "stopped",
								code: null,
								output: "",
							})
						}
						continue
					}
					if (run.state._tag === "Over") {
						continue
					}
					const held = runScripts.of(session.id)
					if (held?.id === run.id) {
						// kira did not hear it, or heard two words of it in the wrong order
						if (held.state._tag !== run.state._tag) {
							yield* toldRun(kira, session.id, run.id, held.state)
						}
						continue
					}
					if (run.state._tag === "Going") {
						// nothing here holds it: this program started again since, and nobody saw how it ended
						yield* toldRun(kira, session.id, run.id, {
							_tag: "Over",
							why: "exited",
							code: null,
							output: "",
						})
						continue
					}
					const at = cwds.get(session.id)
					if (at !== undefined) {
						yield* runStart(session, run, at.cwd)
					}
				}
			})

		const setups = yield* makeSetupScripts()
		/**
		 * Makes a session's worktree ready by its project's setup, as far as it goes now: whether its
		 * agent may start. The setup comes from kira, where anyone in the workspace may write it: it runs
		 * only once this machine's owner allowed that very text here (bun connector setup). A run that
		 * failed ends the start: kira is told how, and the session says it in its own words.
		 */
		const readied = (session: MachineSession, cwd: string): Effect.Effect<Readied> =>
			Effect.gen(function* () {
				const { setup } = session
				const tell = kira.setup
				if (
					setup === undefined ||
					tell === undefined ||
					(setup.plan.script === null && setup.plan.copy === null)
				) {
					return NOW
				}
				const told = (state: SetupState) =>
					tell(session.id, state).pipe(Effect.ignore({ log: true }))
				const { plan, answer, state } = setup
				const none = { names: [], count: 0 }
				if (state?._tag === "Ready") {
					return NOW
				}
				if (answer?._tag === "No" && isSamePlan(answer.plan, plan)) {
					yield* told({ _tag: "Ready", script: "refused", copied: none, output: "" })
					return NOW
				}
				const project = session.project?.id ?? ""
				if (
					!(yield* options.agreed?.is(project, { _tag: "Setup", plan }) ?? Effect.succeed(false))
				) {
					if (state?._tag !== "Asks") {
						yield* told({ _tag: "Asks" })
						yield* log(
							`"${oneLine(session.title)}" waits: its project has a setup. To read it and allow it, run on this machine: bun connector setup`,
						)
					}
					return NOT_YET
				}
				const came = yield* setups.came(session.id)
				if (came === "going") {
					return NOT_YET
				}
				if (came !== undefined) {
					const heard = yield* tell(
						session.id,
						came.code === 0
							? { _tag: "Ready", script: "passed", copied: came.copied, output: came.output }
							: { _tag: "Failed", ...came },
					).pipe(
						Effect.as(true),
						// kira was not reached: it is said at the next look. What it refuses it will never take
						Effect.catch((error) =>
							Effect.as(
								log(`Could not tell kira how a setup went. ${error.message}`),
								REFUSES_FOR_GOOD.has(error.status ?? 0),
							),
						),
					)
					if (!heard) {
						return NOT_YET
					}
					yield* setups.heard(session.id)
					return came.code === 0 ? NOW : failed(session, came)
				}
				// a run kira heard failed that this program did not see: it ended the start, and ends it again
				if (state?._tag === "Failed") {
					return failed(session, state)
				}
				// one said to be running that nothing here runs (this program started again) is run anew
				const run = (state?._tag === "Running" ? state.run : 0) + 1
				const place = yield* places?.made(session.id) ?? Effect.undefined
				const names = place === undefined || plan.copy === null ? [] : yield* place.copy(plan.copy)
				const copied = { names: names.slice(0, NAMED_MOST), count: names.length }
				if (plan.script === null) {
					yield* told({ _tag: "Ready", script: "none", copied, output: "" })
					return NOW
				}
				yield* setups.start(session.id, {
					script: plan.script,
					cwd,
					run,
					copied,
					env: yield* toldOf(session.id, project),
				})
				yield* told({ _tag: "Running", run, copied, output: "" })
				yield* log(`Running the setup of "${oneLine(session.title)}"`)
				return NOT_YET
			})

		/**
		 * The folder here that is a clone of a repository, looked at now since it may have been moved,
		 * emptied or replaced since it was kept: the one kept under the repository's own address, or the
		 * project's. Or what is wrong with the last of them, null where none is kept.
		 */
		const cloneHere = (arranging: Arranging, repo: string, project: string | undefined) =>
			Effect.gen(function* () {
				let fault: FolderFault | null = null
				for (const key of [repo, ...(project === undefined ? [] : [project])]) {
					const folder = yield* arranging.folderOf(key)
					if (folder === undefined) {
						continue
					}
					fault = yield* arranging.checkFolder(folder, repo)
					if (fault === null) {
						return { _tag: "Found", folder } as const
					}
				}
				return { _tag: "Not", fault } as const
			}).pipe(
				Effect.catch((error) =>
					Effect.as(
						log(
							`${error.message}. Check file permissions and repair the JSON, then start a new session.`,
						),
						{ _tag: "Unread" } as const,
					),
				),
			)

		/**
		 * The folder of the session one goes on from, once that one's agent is over; or that it can't be
		 * worked in, in words. Nothing where it is to have a folder of its own.
		 */
		const takenUp = ({ id, goesOn }: MachineSession) =>
			Effect.gen(function* () {
				if (goesOn?.here !== true) {
					return undefined
				}
				if (yield* acpSessions.has(goesOn.session)) {
					yield* acpSessions.end(goesOn.session)
				}
				const taken = places === undefined ? "none" : yield* places.takeUp(id, goesOn.session)
				return taken === "gone"
					? NO_FOLDER
					: taken === "none"
						? undefined
						: { ...taken, takenUp: true as const }
			})

		/**
		 * Houses a session in the folder kept for its project, in a worktree and on a branch of its own
		 * where that is a repository, or says why it can't start.
		 */
		const housedAlone = (session: MachineSession) =>
			Effect.gen(function* () {
				const { arranging } = options
				const project = session.project ?? null
				const repo = project?.repo ?? null
				let folder = options.cwd
				if (project !== null && repo !== null) {
					// a project made from a repository never starts in the folder this program was
					// launched from: that is a folder of someone's, and not its code. SEEN (KIR-836):
					// the agent had an empty repository and asked what to do. With no folder kept for
					// it here, the session says so and does not start; only a session of no project,
					// or of one with no repository, starts in the launch folder
					if (arranging === undefined) {
						return noFolderWords(project.title, repo)
					}
					const clone = yield* cloneHere(arranging, repo, project.id)
					if (clone._tag !== "Found") {
						return clone._tag === "Unread"
							? FOLDERS_UNREAD
							: clone.fault === null
								? noFolderWords(project.title, repo)
								: keptFolderWords(repo, clone.fault)
					}
					folder = clone.folder
				} else if (project !== null && arranging !== undefined) {
					const kept = yield* Effect.result(arranging.folderOf(project.id))
					if (kept._tag === "Failure") {
						yield* log(
							`${kept.failure.message}. Check file permissions and repair the JSON, then start a new session.`,
						)
						return FOLDERS_UNREAD
					}
					folder = kept.success ?? options.cwd
				}
				const taken = yield* takenUp(session)
				if (taken !== undefined) {
					return taken
				}
				// one its person has work in, as in a conversation from before, is worked in as it is
				if (places === undefined || session.inPlace === true) {
					return { place: { _tag: "Folder", path: folder } as const, cwd: folder }
				}
				return session.fork === undefined
					? yield* places
							.house(session.id, folder, session.start)
							.pipe(Effect.catchTag("NotHoused", () => Effect.succeed(NOT_HOUSED)))
					: ((yield* places.fork(session.id, session.fork)) ?? NO_FORK)
			})

		/** The folder here of each of a session's several repositories, or why it can't start, in words. */
		const repoFolders = (session: MachineSession, repos: ReadonlyArray<MachineRepo>) =>
			Effect.gen(function* () {
				const { arranging } = options
				const found: Array<RepoStart> = []
				for (const [at, { repo, name, start }] of repos.entries()) {
					if (arranging === undefined) {
						return noRepoFolderWords(repo)
					}
					const clone = yield* cloneHere(arranging, repo, session.project?.id)
					if (clone._tag === "Unread") {
						return FOLDERS_UNREAD
					}
					if (clone._tag === "Not") {
						// the project's folder is of its first repository: that it is not of another is no fault
						return clone.fault === null || (at > 0 && clone.fault === "other_repo")
							? noRepoFolderWords(repo)
							: keptFolderWords(repo, clone.fault)
					}
					found.push({
						name,
						folder: clone.folder,
						start: start ?? { base: null, baseBranch: null },
					})
				}
				return found
			})

		/** Houses a session with several repositories, or says why it can't start. */
		const housedEach = (
			session: MachineSession,
			repos: ReadonlyArray<MachineRepo>,
			at: SessionPlaces,
		) =>
			Effect.gen(function* () {
				if (session.fork !== undefined) {
					return (yield* at.fork(session.id, session.fork)) ?? NO_FORK
				}
				const folders = yield* repoFolders(session, repos)
				if (typeof folders === "string") {
					return folders
				}
				const taken = yield* takenUp(session)
				if (taken !== undefined) {
					return taken
				}
				const made = yield* at.houseEach(session.id, folders)
				return made._tag === "Unmade" ? noneOfItWords(made.name) : made
			})

		/** Where a bot's agent works: a folder of the bot's own beside the sign-in, the same for all its conversations. */
		const botFolder = (bot: string) => {
			const folder = join(botFoldersPath(), bot)
			return Effect.as(files.makeDirectory(folder, { recursive: true, mode: 0o700 }), folder)
		}

		/** Whether an agent of a bot's works here now, in the folder that is the bot's. */
		const botIsHere = (bot: string) => [...bots.values()].some(({ id }) => id === bot)

		/** The sessions kira names no more whose waiting words were set aside. */
		const wordless = new Set<string>()
		/**
		 * Ends each bot's agent that kira no longer names: its person took the bot off this machine, or
		 * put it away. What is not said is read as over here, unlike a coding session, whose work is kept.
		 */
		const endBotsBut = (sessions: ReadonlyArray<MachineSession>) => {
			const wanted = new Set(
				sessions.flatMap(({ id, bot, state }) =>
					bot === undefined || state === "ended" ? [] : [id],
				),
			)
			return Effect.forEach(
				[...bots.keys()].filter((session) => !wanted.has(session)),
				(session) => {
					bots.delete(session)
					return acpSessions.end(session)
				},
				{ discard: true },
			)
		}

		/** Start an agent for every acp session that waits for one. One at a time, so none starts twice. */
		const reconcile = one.withPermits(1)(
			Effect.gen(function* () {
				const sessions = yield* kira.sessions
				const archived = yield* kira.archived ?? Effect.succeed([])
				const live = new Set(sessions.map(({ id }) => id))
				// agents are read at each look: one added in kira runs without a restart
				const agents = yield* options.arranging?.agentsOf ?? Effect.succeed([])
				yield* setups.stopBut(
					new Set(sessions.filter((s) => s.state !== "ended" && !s.ending).map((s) => s.id)),
				)
				yield* endBotsBut(sessions)
				yield* (
					options.programs?.keep(
						sessions.flatMap(({ bot, state }) => (state === "ended" ? [] : (bot?.programs ?? []))),
					) ?? Effect.void
				)
				yield* bringBack(live)
				// an archived session is not among them: the pictures sent to it go
				yield* pictures?.clearBut(live) ?? Effect.void
				// the sessions whose agent runs here now, read before any is ended or started
				const running = yield* runningNow()
				yield* setWaitsAside(options.door, new Set([...live, ...running]), wordless).pipe(
					Effect.provideService(FileSystem.FileSystem, files),
					Effect.ignore({ log: true }),
				)
				for (const session of sessions) {
					if (session.ending === true) {
						if (session.state !== "ended") {
							if (!(yield* acpSessions.end(session.id))) {
								yield* kira.told(session.id, "ended").pipe(Effect.ignore({ log: true }))
							}
						}
						continue
					}
					// terminals are gone: only agent sessions that are not in a terminal run.
					// An old terminal-era row decodes, and ends here with why, so its page says so.
					if (session.harness !== "acp") {
						if (session.state !== "ended") {
							yield* kira.told(session.id, "ended", "other").pipe(Effect.ignore({ log: true }))
						}
						continue
					}
					if (session.state === "ended") {
						continue
					}
					if (session.bot !== undefined) {
						bots.set(session.id, session.bot)
					}
					if (running.has(session.id)) {
						continue
					}
					if (session.bot !== undefined) {
						yield* botFolder(session.bot.id).pipe(
							Effect.matchEffect({
								onFailure: () =>
									acpSessions.start(
										session,
										options.cwd,
										agents,
										"This machine could not make this bot's folder. Check that kira's config folder can be written.",
									),
								onSuccess: (folder) => acpSessions.start(session, folder, agents),
							}),
						)
						continue
					}
					const several = session.repos ?? []
					const goesOn = session.goesOn
					const housed = yield* places !== undefined &&
					several.length > 1 &&
					session.inPlace !== true
						? housedEach(session, several, places)
						: housedAlone(session)
					if (typeof housed === "string") {
						yield* log(`"${oneLine(session.title)}": ${housed}`)
						yield* acpSessions.start(session, options.cwd, agents, housed)
						continue
					}
					cwds.set(session.id, { cwd: housed.cwd, project: session.project?.id ?? "" })
					// a folder taken over was made ready for the session before, and no setup is run in a person's own
					const ready =
						!("takenUp" in housed) && session.inPlace !== true
							? yield* readied(session, housed.cwd)
							: NOW
					if (ready._tag === "NotYet") {
						yield* house(session.id, housed.place)
						continue
					}
					if (ready._tag === "Failed") {
						yield* log(`"${oneLine(session.title)}": ${ready.words}`)
						yield* acpSessions.start(session, housed.cwd, agents, ready.words)
						yield* house(session.id, housed.place)
						continue
					}
					yield* acpSessions.start(
						session,
						housed.cwd,
						agents,
						null,
						session.fork !== undefined
							? forkedNote(session.fork.soFar)
							: goesOn === undefined
								? undefined
								: goesOnNote(
										goesOn.told,
										// one worked in as it is, with no worktree, is that one's too
										"takenUp" in housed || (goesOn.here && housed.place._tag === "Folder"),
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
					// the sessions whose agent runs here after this look, the ones just started among them
					const going = yield* runningNow()
					const waiting = new Set(
						sessions.flatMap(({ id, harness, state }) =>
							harness === "acp" && state !== "ended" && !going.has(id) ? [id] : [],
						),
					)
					for (const session of yield* places.open) {
						if (!going.has(session) && !waiting.has(session) && !runScripts.isGoing(session)) {
							const place = yield* places.settle(session)
							if (place?._tag === "Worktree") {
								yield* log(
									`Kept the work of a session that ended, in ${place.path} on ${place.branch}`,
								)
							}
						}
					}
					yield* putAway(archived, going)
					yield* places.measure
					// what each one's work changed: read now and then while it goes, and once more
					// as it was left when it ended
					if (takesWork === "yes") {
						const now = yield* Clock.currentTimeMillis
						const due = (session: string) =>
							live.has(session) &&
							!waiting.has(session) &&
							(!going.has(session) || now - (workReadAt.get(session) ?? 0) >= WORK_EVERY)
						for (const { session, work } of yield* places.unworked(due)) {
							if (takesWork === "yes") {
								yield* tellWork(session, work)
							}
						}
						for (const session of going) {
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
				const views = yield* shells?.over(say, line.send) ?? Effect.undefined
				// what this machine can do: run agents not in a terminal, arrange its folders,
				// land a session's branch, take files given before a session begins
				yield* say({
					_tag: "hello",
					can: [
						ACP_SESSIONS,
						ATTACHES,
						SETS_MODE,
						SETS_OPTIONS,
						GOES_ON,
						RUNS_BOTS,
						RUN_LOGS,
						...(options.folderActs === undefined ? [] : [ACTS_IN_FOLDERS]),
						PICKS_ELEMENTS,
						...(options.programs === undefined ? [] : [RUNS_PROGRAMS]),
						...(options.data === undefined ? [] : [DATA_LINE]),
						...(places === undefined ? [] : [NAMES, KEEPS_TURNS, READS_FILES, WRITES_FILES]),
						...(pictures === undefined ? [] : [FOLLOW_UP_PICTURES]),
						...(options.arranging === undefined
							? []
							: [ARRANGES, LISTS_BRANCHES, LISTS_CONVERSATIONS, NAMES_FOLDER, TAKES_SERVERS]),
						...(options.landing === undefined
							? []
							: [LANDS, LANDS_PULL, REVIEWS, COMMITS, COMMITS_AT_REST, PULL_WORDS, LANDS_EACH]),
						...(options.pictures === undefined || kira.file === undefined ? [] : [TAKES_FILES]),
						...(shells === undefined ? [] : [SHELLS]),
					],
				})
				/**
				 * One look at the board that never ends the looking: kira not answering is said and the
				 * next look goes on, so one network error does not stop the sessions until a restart.
				 */
				const looking = reconcile.pipe(
					Effect.catch((error: KiraError) =>
						log(`kira could not be asked for this machine's sessions: ${error.message}`),
					),
					Effect.ignore({ log: true }),
				)
				yield* Effect.forkScoped(Effect.repeat(looking, Schedule.spaced(READ_EVERY)))
				// kira asks for it only when it has none, so one still held here has been lost
				const dataLine = yield* FiberHandle.make()
				// one more read of the sessions takes in every poke that came before it
				const pokes = yield* Queue.sliding<void>(1)
				yield* Effect.forkScoped(Effect.forever(Effect.andThen(Queue.take(pokes), looking)))
				yield* Stream.runForEach(line.incoming, (message) => {
					if (typeof message !== "string") {
						const keys = unpackView(message)
						return keys === undefined
							? Effect.void
							: (views?.typed(keys.view, keys.bytes) ?? Effect.void)
					}
					const words = readToMachine(message)
					if (words === undefined) {
						return Effect.void
					}
					switch (words._tag) {
						case "poke": {
							return Queue.offer(pokes, undefined).pipe(Effect.asVoid)
						}
						case "dial": {
							const { data } = options
							return data === undefined
								? Effect.void
								: Effect.asVoid(
										FiberHandle.run(
											dataLine,
											Effect.flatMap(data.dial, (dialed) =>
												serveChannels(
													dialed.line,
													reaching(picks.listens, data.connect, browsers.show),
												),
											).pipe(
												Effect.scoped,
												Effect.catch(({ message }) =>
													log(`The line that shows what runs here was not opened: ${message}`),
												),
											),
										),
									)
						}
						case "forget": {
							// a deleted session's leftovers go: its agent ends first and is given time to
							// leave, then its worktree with all that is in it, its branch, what was saved of
							// it and what was kept of its agent. What stayed is said to kira in the answer,
							// and here in words, with what to do about it
							return Effect.forkScoped(
								one.withPermits(1)(
									Effect.gen(function* () {
										yield* setups.stop(words.session)
										yield* runScripts.stop(words.session)
										runScripts.forget(words.session)
										yield* acpSessions.end(words.session)
										const left = yield* options.places?.forget(words.session) ?? Effect.succeed([])
										yield* forgetKept(words.session).pipe(
											Effect.provideService(FileSystem.FileSystem, files),
											Effect.ignore({ log: true }),
										)
										yield* log(
											left.length === 0
												? `Removed the work of a deleted session (${words.session})`
												: `The work of a deleted session could not all be removed (${words.session}): ${left.map(leftWords).join("; ")}. It is tried again when kira asks.`,
										)
										yield* say({
											_tag: "forgotten",
											ask: words.ask,
											outcome: left.length === 0 ? { _tag: "Forgotten" } : { _tag: "Left", left },
										})
									}),
								),
							)
						}
						case "say": {
							const answer =
								words.id === undefined || words.mode === undefined || words.pick !== undefined
									? acpSessions.say(words)
									: deliver(words.session, words.id, (attempt) => acpSessions.say(words, attempt))
							return Effect.forkScoped(
								Effect.flatMap(answer, (came) =>
									say({
										_tag: "said",
										ask: words.ask,
										// an outcome every server knows: it waits for its person to send it
										...(typeof came === "string"
											? { outcome: came }
											: { outcome: "no_terminal" as const, why: came.why }),
									}),
								),
							)
						}
						case "stop": {
							return Effect.gen(function* () {
								if (!(yield* acpSessions.has(words.session))) {
									return yield* Effect.forkScoped(
										say({ _tag: "stopped", ask: words.ask, outcome: "no_terminal" }),
									)
								}
								// an agent that is not in a terminal: the turn is cancelled, the agent stays
								return yield* Effect.forkScoped(
									acpSessions.stop(words.session).pipe(
										Effect.matchEffect({
											onFailure: () =>
												say({ _tag: "stopped", ask: words.ask, outcome: "unknown" as const }),
											onSuccess: () =>
												say({ _tag: "stopped", ask: words.ask, outcome: "stopped" as const }),
										}),
									),
								)
							})
						}
						case "mode":
						case "option": {
							return Effect.forkScoped(
								Effect.flatMap(
									acpSessions.setting(words.session, (runner) =>
										words._tag === "mode"
											? runner.setMode(words.mode)
											: runner.setOption(words.option, words.value),
									),
									(outcome) => say({ _tag: "moded", ask: words.ask, outcome }),
								),
							)
						}
						case "review": {
							return Effect.forkScoped(
								Effect.flatMap(
									options.landing?.review(words.session, words.repo) ??
										Effect.succeed(NO_WORKTREES),
									(outcome) => say({ _tag: "reviewed", ask: words.ask, outcome }),
								),
							)
						}
						case "commit": {
							return publish(
								Effect.gen(function* () {
									const id = words.session
									const { landing } = options
									const sessions = yield* kira.sessions.pipe(Effect.orElseSucceed(() => []))
									// one with no agent here is over, or its agent is still to start
									const known =
										(yield* acpSessions.has(id)) ||
										sessions.some((s) => s.id === id && s.state === "ended")
									const outcome =
										known && !setups.has(id) && !options.scripts?.has(id) && landing !== undefined
											? yield* betweenTurns(
													id,
													one.withPermits(1)(landing.commit(id, words.request, words.repo)),
												).pipe(Effect.orElseSucceed(() => Option.none()))
											: Option.none()
									yield* say({
										_tag: "committed",
										ask: words.ask,
										outcome: Option.getOrElse(outcome, () => ({
											_tag: "Rejected" as const,
											reason:
												"Wait until its agent and its scripts are at rest, then commit again.",
										})),
									})
								}),
							)
						}
						case "push":
						case "pushTo": {
							if (words.snapshot === undefined) {
								return say({
									_tag: words._tag === "push" ? "pushed" : "pushedTo",
									ask: words.ask,
									outcome: {
										_tag: "Refused",
										why: "push_failed",
										said: "Review the branch before pushing.",
									},
								})
							}
							if (words._tag === "push") {
								return publish(
									Effect.flatMap(
										options.landing?.push(
											words.session,
											words.fixes,
											words.snapshot,
											words.as,
											words.repo,
										) ?? Effect.succeed(NO_WORKTREES),
										(outcome) => say({ _tag: "pushed", ask: words.ask, outcome }),
									),
								)
							}
							return publish(
								Effect.flatMap(
									options.landing?.pushTo(
										words.session,
										words.number,
										words.branch,
										words.snapshot,
									) ?? Effect.succeed(NO_WORKTREES),
									(outcome) => say({ _tag: "pushedTo", ask: words.ask, outcome }),
								),
							)
						}
						case "merge": {
							return publish(
								Effect.flatMap(
									options.landing?.merge(words.session, words.pull) ?? Effect.succeed(NO_WORKTREES),
									(outcome) => say({ _tag: "merged", ask: words.ask, outcome }),
								),
							)
						}
						case "arrange": {
							// read apart from the line, so a slow git never holds up words
							return Effect.forkScoped(
								Effect.gen(function* () {
									const arranged = yield* (
										(words.change?._tag === "TestServer"
											? triedServer(words.change.project, words.change.server)
											: words.change?._tag === "TestProgram"
												? triedProgram(words.change)
												: words.change?._tag === "DeleteBotFolder" && botIsHere(words.change.bot)
													? Effect.succeed({ _tag: "Refused", why: "bot_here" } as const)
													: options.arranging?.arrange(words.change, words.title)) ??
										Effect.succeed({ _tag: "Refused", why: "not_kept" } as const)
									).pipe(Effect.provideService(FileSystem.FileSystem, files))
									yield* say({
										_tag: "arranged",
										ask: words.ask,
										arranged:
											arranged._tag === "Stands"
												? {
														...arranged,
														arrangement: { ...arranged.arrangement, plans: yield* Ref.get(plans) },
													}
												: arranged,
									})
								}),
							)
						}
						case "branches":
							// read apart from the line, so a slow origin never holds up words
							return Effect.forkScoped(
								Effect.flatMap(
									options.arranging?.branches(words.project, words.repo) ??
										Effect.succeed({ _tag: "NoFolder" } as const),
									(told) => say({ _tag: "branched", ask: words.ask, told }),
								),
							)
						case "conversations":
							// apart from the line too: an agent may take a while to start
							return Effect.forkScoped(
								Effect.flatMap(
									options.arranging?.conversations(words.project, words.repo, words.agent) ??
										Effect.succeed({ _tag: "NoFolder" } as const),
									(told) => say({ _tag: "conversed", ask: words.ask, told }),
								),
							)
						case "names":
							return Effect.forkScoped(
								Effect.flatMap(
									places?.names(words.session, words.query) ?? Effect.succeed([]),
									(paths) => say({ _tag: "named", ask: words.ask, paths }),
								),
							)
						case "folderNames":
							return Effect.forkScoped(
								Effect.flatMap(
									options.arranging?.names(words.project, words.repo, words.query) ??
										Effect.succeed([]),
									(paths) => say({ _tag: "named", ask: words.ask, paths }),
								),
							)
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
							return views?.show(words) ?? Effect.void
						}
						case "resize": {
							return (
								views?.resized(words.view, { cols: words.cols, rows: words.rows }) ?? Effect.void
							)
						}
						case "drew": {
							return views?.drew(words.view, words.bytes) ?? Effect.void
						}
						case "close": {
							return views?.left(words.view) ?? Effect.void
						}
						case "shells": {
							return Effect.forkScoped(
								Effect.flatMap(
									shells?.ask(words.session, words.want) ??
										Effect.succeed({ _tag: "Not", why: "There are no terminals here." } as const),
									(told) => say({ _tag: "shelled", ask: words.ask, told }),
								),
							)
						}
						case "turns": {
							return Effect.forkScoped(
								Effect.flatMap(acpSessions.turns(words.session, words.want), (told) =>
									say({ _tag: "turned", ask: words.ask, told }),
								),
							)
						}
						case "files": {
							return Effect.forkScoped(
								Effect.flatMap(acpSessions.files(words.session, words.want), (told) =>
									say({ _tag: "filed", ask: words.ask, told }),
								),
							)
						}
						case "folderAct": {
							// one still at work when the line goes ends with it: a command is stopped
							return options.folderActs === undefined
								? Effect.void
								: Effect.forkScoped(
										Effect.flatMap(options.folderActs(words.asked), (told) =>
											say({ _tag: "folderActed", ask: words.ask, told }),
										),
									)
						}
						case "runLog": {
							return Effect.forkScoped(
								Effect.flatMap(runScripts.log(words.session, words.want), (told) =>
									say({ _tag: "runLogged", ask: words.ask, told }),
								),
							)
						}
						case "pick": {
							const { run, port } = words.want
							const over = runScripts.whenOver(words.session, run)
							return Effect.forkScoped(
								Effect.flatMap(
									over !== undefined
										? picks.pick(words.session, words.want, over)
										: Effect.succeed({ _tag: "Gone" } as const),
									(told) =>
										Effect.andThen(
											told._tag === "Gone"
												? Effect.void
												: log(`The app on port ${port} is shown for picking on port ${told.port}`),
											say({ _tag: "picking", ask: words.ask, told }),
										),
								),
							)
						}
					}
				})
			}).pipe(Effect.scoped)

		return { reconcile, over }
	})

/** The bridge: a look at what the board wants of this machine, and its running over a line. */
export interface Bridge {
	/**
	 * Looks once at what the board wants of this machine and makes it so: starts what waits for an
	 * agent, ends what was asked to end, says every place and change. Fails when kira cannot be asked.
	 */
	readonly reconcile: Effect.Effect<
		void,
		KiraError,
		FileSystem.FileSystem | ChildProcessSpawner | Scope
	>
	/** Runs the bridge over one line, until the line ends. */
	readonly over: (
		line: Line,
	) => Effect.Effect<void, never, FileSystem.FileSystem | ChildProcessSpawner>
}
