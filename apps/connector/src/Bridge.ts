import type {
	Arranged,
	ExtraTerminal,
	FilePatch,
	CarryWanted,
	MachineArchiving,
	MachineFile,
	MachineStart,
	RunWanted,
	SessionPlace,
	SessionState,
	SessionWork,
	SetupState,
	SetupWanted,
	StandingDetail,
	StartFailed,
	TurnWant,
} from "@kira/wire/MachineApi"
import { NamedTool, oneLine, scriptWords, stayWords } from "@kira/wire/MachineApi"
import {
	ARRANGES,
	CARRIES,
	CHECKS_PROGRAM,
	KEEPS_TURNS,
	TAKES_FILES,
	LANDS,
	LANDS_PULL,
	packView,
	readToMachine,
	RUNS,
	unpackView,
} from "@kira/wire/Machine"
import type {
	FromMachine,
	MergeOutcome,
	PullPushOutcome,
	PushOutcome,
	SayOutcome,
	StopOutcome,
} from "@kira/wire/Machine"
import * as Clock from "effect/Clock"
import type * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as FiberMap from "effect/FiberMap"
import * as FileSystem from "effect/FileSystem"
import * as Result from "effect/Result"
import * as Queue from "effect/Queue"
import * as Schedule from "effect/Schedule"
import * as Schema from "effect/Schema"
import * as Semaphore from "effect/Semaphore"
import * as Stream from "effect/Stream"
import type { Arranging } from "./Arranging.ts"
import type { Core, CoreError, Terminal } from "./Core.ts"
import { makeCarrying } from "./Carrying.ts"
import type { TellCarried } from "./Carrying.ts"
import { makeDelivering, makeTyped } from "./Delivering.ts"
import type { TypedNames } from "./Delivering.ts"
import type { ArchiveScripts } from "./ArchiveScripts.ts"
import type { Stays } from "./Archiving.ts"
import { EXTRA_LABEL, makeExtras, OF_LABEL } from "./Extras.ts"
import type { TellExtra } from "./Extras.ts"
import { PicturesError, withFiles } from "./Pictures.ts"
import type { Pictures } from "./Pictures.ts"
import type { Landing } from "./Landing.ts"
import { worktreesPath } from "./Places.ts"
import type { Places } from "./Places.ts"
import { SETUP_LABEL } from "./Setup.ts"
import { makeReadying } from "./Readying.ts"
import { makeRunning, SCRIPT_LABEL } from "./Running.ts"
import type { TellRun } from "./Running.ts"
import type { Agreements } from "./Readying.ts"
import { SHOWN_LINES, keptOf } from "./Shown.ts"
import { isKnown, replacedAs, startedAs } from "./Program.ts"
import { standingOf } from "./Standing.ts"
import { COMMANDS, launchOf, otherArgv, SESSION_LABEL } from "./Starting.ts"
import { makeTurning } from "./Turning.ts"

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
 *   the session's id, or its own in Kira (see Extras.ts), when it starts; a terminal without the mark is never
 *   attached, so nothing else on the machine can be reached through Kira.
 * - A view opened without `steer` only watches: the core is told so, and
 *   keys for it are dropped here too.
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
	/** Its owner asked in Kira for it to end: its terminal is ended here. */
	readonly ending?: boolean
	/** The terminals wanted besides its agent's. Left out by a Kira that knows of none. */
	readonly terminals?: ReadonlyArray<ExtraTerminal> | undefined
	/** What readies its folder before its agent starts. Left out by a Kira that knows of none. */
	readonly setup?: SetupWanted | undefined
	/** The run of its project's run script it is to have; null for none. Left out by a Kira that knows of none. */
	readonly run?: RunWanted | null | undefined
	/** It is to be carried on where its agent left it. */
	readonly carry?: CarryWanted | undefined
	/** Where it starts from, when that is not the default. */
	readonly start?: MachineStart | undefined
	/** The files given with its first words. Left out when there are none. */
	readonly files?: ReadonlyArray<MachineFile> | undefined
}

/** What the bridge asks of Kira. */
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
	/** The end of what a session's terminal showed, as text. A Kira built before it could be sent answers 404. */
	readonly shown: (session: string, text: string) => Effect.Effect<void, KiraError>
	/** How far making a session's worktree ready is. Only of one Kira named the plan of. */
	readonly setup: (session: string, state: SetupState) => Effect.Effect<void, KiraError>
	/** Where a session's other terminal is and how it stands. Only of one Kira named. */
	readonly extra: TellExtra
	/** What came of carrying a session on. Only of one Kira named. */
	readonly carried: TellCarried
	/** How a session's run stands. Only of one Kira named. */
	readonly ran: TellRun
}

/** What the `folder` command asks of Kira: the live projects with a name, each by its id. */
export interface MachineProjects {
	readonly projects: (
		name: string,
	) => Effect.Effect<ReadonlyArray<{ readonly id: string; readonly title: string }>, KiraError>
}

export type { SessionState, StartFailed }

/** A terminal's standing in the board's words (see Standing.ts). */
export const stateOf = (terminal: Terminal | undefined): SessionState => standingOf(terminal).state

/**
 * The changes after which the sessions are read again: the ones that say how a program stands,
 * or that a terminal came or went. A title that turns while an agent works, a size, a label or a
 * document says nothing of that.
 */
const TELLING: ReadonlySet<string> = new Set([
	"created",
	"lost",
	"restarted",
	"finished",
	"removed",
	"status",
	"turn",
	"missed",
])

/** How often the standing of the sessions is read when nothing prompts it. */
const READ_EVERY = "20 seconds"
/** How often a going session's worktree is read for what changed in it. */
const WORK_EVERY = 30_000
/** How often a going session's terminal is read for what it showed, so a machine that goes down leaves most of it. */
const SHOWN_EVERY = 120_000
/** How long a worktree that could not be put away or brought back is left before it is tried again. */
const STAYS_FOR = 10 * 60 * 1000
/** Enough of a text to tell it from the one before, without holding it: its length and its end. */
const markOf = (shown: string) => `${shown.length}:${shown.slice(-200)}`
/** What sending the end of what a terminal showed came to. */
type ShownTold = "kept" | "refused" | "again"
/** How many seconds an agent told to stop is watched for stopping: less than Kira waits to hear. */
const STOP_SECONDS = 8
/** How many lines above the screen a page that opens a terminal is given to scroll back to. */
const HISTORY_LINES = 1000
/** How large a terminal starts when no page has steered one yet: about what a page shows. */
const FIRST_SIZE = { cols: 120, rows: 36 }
/**
 * Whether a finished terminal is over for good. The core can bring back one that was lost (its
 * holder died, the core was stopped), so only one whose program exited or was ended is.
 */
const isOver = (terminal: Terminal) => terminal.reason === "exited" || terminal.reason === "killed"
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

const isNamed = Schema.is(NamedTool)

/** Whether Kira's answer is a no that asking again will not change: not a fault, nor a sign-in that ended. */
const isFinal = (status: number | undefined) => status === 400 || status === 403 || status === 404

export interface BridgeOptions {
	/** The folder new sessions start in. */
	readonly cwd: string
	/** The program for a harness, when it is not the usual one. */
	readonly commands?: Record<string, ReadonlyArray<string>>
	/** The person's own shell. Left out, a plain one. */
	readonly shell?: ReadonlyArray<string>
	/**
	 * The folders and models this machine keeps, which its owner may read and change from Kira. Left
	 * out, every session starts in `cwd` and each tool on a model of its own choice.
	 */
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
	/** The messages typed here already. Left out, they are remembered for as long as this bridge is. */
	readonly typed?: TypedNames
	/** How often a going session's terminal is read for what it showed, in milliseconds. Left out, every two minutes. */
	readonly shownEvery?: number
	/** How long a tool told to go on is given to find it has nothing to go on with. Left out, three seconds. */
	readonly continuesIn?: Duration.Input
	readonly log?: (line: string) => Effect.Effect<void>
}

/** What is answered for a session when this machine keeps no worktrees at all. */
const NO_WORKTREES = { _tag: "Refused", why: "no_worktree", said: "" } as const

interface View {
	readonly steer: boolean
	readonly type: (bytes: Uint8Array) => Effect.Effect<void>
	readonly resize: (cols: number, rows: number) => Effect.Effect<void>
}

export const makeBridge = (core: Core, kira: Kira, options: BridgeOptions) =>
	Effect.gen(function* () {
		const log = options.log ?? (() => Effect.void)
		const commands = new Map([...COMMANDS, ...Object.entries(options.commands ?? {})])
		/** What a tool is started with: its program, on the model set for it here if one is. */
		const argvOf = (tool: string) =>
			Effect.gen(function* () {
				if (tool === "other") {
					// the one its owner set here: none until they do
					const command = yield* options.arranging?.commandOf ?? Effect.succeed(null)
					return command === null ? undefined : otherArgv(command)
				}
				const argv = commands.get(tool)
				const model = isNamed(tool)
					? yield* options.arranging?.modelOf(tool) ?? Effect.undefined
					: undefined
				return argv === undefined || model === undefined ? argv : [...argv, "--model", model]
			})
		const one = yield* Semaphore.make(1)
		const files = yield* FileSystem.FileSystem
		/** Whether a folder is there. One that cannot be looked at is not. */
		const there = (path: string) => Effect.orElseSucceed(files.exists(path), () => false)

		const { places, pictures } = options
		/**
		 * Says a session's place to Kira. A place Kira will never take (it was built before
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
		 * Whether Kira takes what a session's work changed. One built before it could be said
		 * answers 404, and is not asked again while this program runs.
		 */
		let takesWork: "yes" | "no" = "yes"
		/** When each going session's worktree was last read. */
		const workReadAt = new Map<string, number>()
		/**
		 * Says what a session's work changed. What Kira will never take as it is (the session is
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

		/**
		 * Whether Kira takes what a terminal showed. One built before it could be sent answers
		 * 404, and is not asked again while this program runs.
		 */
		let takesShown: "yes" | "no" = "yes"
		/** Asked again after each answer: one may have turned it to "no" meanwhile. */
		const isShownTaken = () => takesShown === "yes"
		const shownEvery = options.shownEvery ?? SHOWN_EVERY
		/** When each going session's terminal was last read and what it showed was taken, or was nothing new. */
		const shownReadAt = new Map<string, number>()
		/** What each session's terminal showed when Kira last took it. Only its length and its end: enough to tell a change. */
		const shownTaken = new Map<string, string>()
		/** The finished terminals read as they were left and not removed: ones the core may bring back. */
		const shownLeft = new Set<string>()
		/** What each session was last told to stand like besides its state, as text: enough to tell a change. */
		const detailTold = new Map<string, string>()
		/** The size the last page that steered a terminal drew it at: a terminal started next is that large. */
		let pageSize = FIRST_SIZE
		/**
		 * Reads a session's terminal and sends the end of what it showed, when that is not what
		 * Kira last took. Answers "kept" when Kira has all it showed (or it showed nothing, or
		 * is gone), "refused" when Kira will never take it, and "again" when it could not be
		 * read or Kira could not be reached: it is read again at the next reading.
		 */
		const tellShown = (session: string, terminal: string) =>
			core.read(terminal, SHOWN_LINES).pipe(
				Effect.map((read) => keptOf(read)),
				// one that was removed has nothing more to give
				Effect.catch((error) =>
					error.kind === "not_found" ? Effect.succeed("") : Effect.succeed(null),
				),
				Effect.flatMap((shown): Effect.Effect<ShownTold> => {
					if (shown === null) {
						return Effect.succeed("again")
					}
					if (shown === "" || shownTaken.get(session) === markOf(shown)) {
						return Effect.succeed("kept")
					}
					return kira.shown(session, shown).pipe(
						Effect.matchEffect({
							onSuccess: () =>
								Effect.sync(() => {
									shownTaken.set(session, markOf(shown))
									return "kept" as const
								}),
							onFailure: (error) => {
								if (error.status === 404) {
									takesShown = "no"
								}
								// what Kira will never take as it is (the session is gone or put away, the
								// text refused) is not sent again; when it could not be reached it is
								return Effect.succeed(
									error.status === 404 || error.status === 400 || error.status === 403
										? "refused"
										: "again",
								)
							},
						}),
					)
				}),
			)

		/**
		 * Ends the terminal of each session its owner asked to end. One already gone is over; one
		 * that could not be ended is tried again at the next reading.
		 */
		const endAsked = (sessions: ReadonlyArray<MachineSession>) =>
			Effect.gen(function* () {
				const asked = new Set(
					sessions.flatMap((session) =>
						session.ending === true && session.state !== "ended" ? [session.id] : [],
					),
				)
				if (asked.size === 0) {
					return
				}
				for (const terminal of yield* core.list) {
					if (asked.has(terminal.labels?.[SESSION_LABEL] ?? "")) {
						yield* core
							.kill(terminal.address)
							.pipe(
								Effect.catch((error) =>
									error.kind === "not_found"
										? Effect.void
										: log(`Could not end ${terminal.address}: ${error.message}`),
								),
							)
					}
				}
			})

		const ready =
			places === undefined ? undefined : makeReadying(core, kira.setup, places, options.agreed, log)

		const extras = makeExtras(core, kira.extra, {
			commandOf: argvOf,
			shell: options.shell ?? ["/bin/sh"],
			size: () => pageSize,
			log,
		})

		const running =
			options.agreed === undefined
				? undefined
				: makeRunning(core, kira.ran, {
						places,
						agreed: options.agreed,
						size: () => pageSize,
						log,
					})

		const carrying =
			places === undefined
				? undefined
				: makeCarrying(core, kira.carried, {
						places,
						commandOf: argvOf,
						size: () => pageSize,
						continuesIn: options.continuesIn ?? "3 seconds",
						log,
					})

		/** A session's terminal, while it lives. */
		const terminalOf = (session: string) =>
			Effect.map(core.list, (terminals) =>
				terminals.find(
					(each) => each.labels?.[SESSION_LABEL] === session && stateOf(each) !== "ended",
				),
			)
		const keep: Pictures["keep"] =
			pictures?.keep ?? (() => new PicturesError({ message: "This machine keeps no pictures." }))
		const deliver = makeDelivering(core, terminalOf, keep, options.typed ?? makeTyped())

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
						`${scriptWords("not_allowed")} To read it and allow it for the next time, run on this machine: kira-connector setup (${session})`,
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
				const busy = new Set(
					(yield* core.list).flatMap(({ state, labels }) =>
						state === "finished"
							? []
							: [SESSION_LABEL, OF_LABEL, SETUP_LABEL].flatMap((label) => labels?.[label] ?? []),
					),
				)
				const said = yield* kira.archiving ?? Effect.succeed([])
				for (const session of archived) {
					if (busy.has(session)) {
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

		/** Stops what a session's agent is doing, and says what came of it. */
		const stop = (session: string) =>
			Effect.gen(function* () {
				const found = yield* terminalOf(session)
				return found === undefined
					? ("no_terminal" as const)
					: yield* core.interrupt(found.address, STOP_SECONDS)
			}).pipe(
				Effect.catch((error: CoreError) =>
					error.kind === "not_found" || error.kind === "finished"
						? Effect.succeed("no_terminal" as const)
						: Effect.as(log(`Could not stop ${session}: ${error.message}`), "unknown" as const),
				),
				Effect.map((outcome): StopOutcome => outcome),
			)

		/**
		 * Brings the files given to a session here, one at a time, before its agent starts: its first
		 * words say where each is. One Kira no longer has, or that cannot be written here, is named in
		 * them as missing. A Kira that does not answer is asked again at the next reading, and the
		 * session waits: started now, its agent would be told its files are missing when they are not.
		 */
		const filesOf = (session: MachineSession) =>
			Effect.gen(function* () {
				const brought: Array<{ readonly file: MachineFile; readonly path: string | null }> = []
				for (const [at, file] of (session.files ?? []).entries()) {
					const bringing: Effect.Effect<string, KiraError | PicturesError> =
						pictures === undefined || kira.file === undefined
							? Effect.fail(new PicturesError({ message: "This connector keeps no files" }))
							: kira
									.file(session.id, file.id)
									.pipe(Effect.flatMap((bytes) => pictures.give(session.id, at, file.name, bytes)))
					const found = yield* Effect.result(bringing)
					if (Result.isSuccess(found)) {
						brought.push({ file, path: found.success })
						continue
					}
					const why = found.failure
					if (why._tag === "KiraError" && !isFinal(why.status)) {
						yield* log(`Could not fetch the files of "${session.title}" yet: ${why.message}`)
						return "not_yet" as const
					}
					yield* log(`A file of "${session.title}" could not be brought here: ${file.name}`)
					brought.push({ file, path: null })
				}
				return brought
			})

		/** Start a terminal for every session that waits for one. One at a time, so none starts twice. */
		const reconcile = one
			.withPermits(1)(
				Effect.gen(function* () {
					const sessions = yield* kira.sessions
					const archived = yield* kira.archived ?? Effect.succeed([])
					yield* bringBack(new Set(sessions.map(({ id }) => id)))
					// an archived session is not among them: the pictures sent to it go
					yield* pictures?.clearBut(new Set(sessions.map(({ id }) => id))) ?? Effect.void
					const marked = new Set(
						(yield* core.list).flatMap((terminal) => terminal.labels?.[SESSION_LABEL] ?? []),
					)
					/** Every terminal here, ended ones too: a setup script's is read once it is over. */
					const here = [...(yield* core.list), ...(yield* core.finished)]
					for (const session of sessions) {
						const argv = yield* argvOf(session.harness)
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
							options.arranging === undefined
								? undefined
								: yield* options.arranging.folderOf(session.project.id)
						const folder = kept ?? options.cwd
						// in a worktree and on a branch of its own, where the folder is a repository
						const housed =
							places === undefined
								? { place: { _tag: "Folder", path: folder } as const, cwd: folder }
								: yield* places.house(session.id, folder, session.start)
						if (
							(yield* ready?.(session, housed.cwd, here) ?? Effect.succeed("now")) === "not_yet"
						) {
							continue
						}
						const given = yield* filesOf(session)
						if (given === "not_yet") {
							continue
						}
						const started = yield* Effect.result(
							core.run({
								// the agent starts on the person's first words, as if typed at its prompt
								...launchOf(session.harness, argv, withFiles(session.prompt ?? null, given)),
								cwd: housed.cwd,
								labels: { [SESSION_LABEL]: session.id },
								keep: true,
								size: pageSize,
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
							// a worktree made for a session that never started holds nothing: it goes
							yield* places?.settle(session.id) ?? Effect.void
							yield* kira.told(session.id, "ended", why)
							continue
						}
						const terminal = started.success
						const program = startedAs(terminal)
						if (program !== null) {
							yield* Effect.ignore(core.label(terminal.address, program))
						}
						yield* kira.placed(session.id, terminal.address)
						yield* house(session.id, housed.place)
						if ("note" in housed && housed.note !== undefined) {
							yield* log(`"${session.title}": ${housed.note}`)
						}
						yield* log(
							`Started ${session.harness} for "${session.title}" in ${terminal.address}, in ${housed.cwd}${
								housed.place._tag === "Worktree" ? ` on ${housed.place.branch}` : ""
							}${
								kept === undefined ? "" : ` (kept for ${session.project?.title ?? "its project"})`
							}`,
						)
					}
					// the ones to be taken up again where their agent left them
					yield* carrying?.(sessions, archived) ?? Effect.void
					// before how each stands is read, so one ended here is told as ended at once
					yield* endAsked(sessions)
					// and the ones that started without the board hearing where
					const terminals = yield* core.list
					for (const terminal of terminals) {
						const id = terminal.labels?.[SESSION_LABEL]
						const session = sessions.find((each) => each.id === id)
						if (session !== undefined && session.terminal === null) {
							yield* kira.placed(session.id, terminal.address)
						}
					}
					// a worktree whose terminal is over is removed if nothing was left in it, and kept
					// otherwise; then Kira is told every place it has not taken
					if (places !== undefined) {
						const going = new Set(
							terminals.flatMap((terminal) =>
								stateOf(terminal) === "ended" ? [] : (terminal.labels?.[SESSION_LABEL] ?? []),
							),
						)
						// one made ready for an agent that has not started is not over
						const waiting = new Set(
							sessions.flatMap(({ id, terminal, state }) =>
								terminal === null && state !== "ended" && !going.has(id) ? [id] : [],
							),
						)
						// nor is one its project's run still goes in: that is stopped first, further down
						const run = new Set(
							terminals.flatMap(({ labels }) =>
								labels?.[SCRIPT_LABEL] === undefined ? [] : (labels[OF_LABEL] ?? []),
							),
						)
						for (const session of yield* places.open) {
							if (!going.has(session) && !waiting.has(session) && !run.has(session)) {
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
						// as it was left when it ended. Before its place is said: a cleared one is
						// forgotten once Kira knows it is
						if (takesWork === "yes") {
							const now = yield* Clock.currentTimeMillis
							const due = (session: string) =>
								sessions.some((each) => each.id === session) &&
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
							if (sessions.some((each) => each.id === session) || archived.includes(session)) {
								yield* house(session, place)
							}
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
						const { state, detail } = standingOf(terminal)
						const said = JSON.stringify(detail)
						// what waits in Kira was written for the one before: it is told before this one is
						// written down as known, so a word that does not arrive is said at the next reading
						const other = terminal === undefined || isKnown(terminal) ? null : replacedAs(terminal)
						// the board answers the state it has; what was said beside it is known here, so
						// after a start of this program it is said once more
						if (
							other !== null ||
							state !== session.state ||
							(detailTold.get(session.id) ?? "null") !== said
						) {
							yield* kira.told(
								session.id,
								state,
								undefined,
								detail ?? undefined,
								other === null ? undefined : true,
							)
						}
						if (terminal !== undefined && other !== null) {
							yield* Effect.ignore(core.label(terminal.address, other))
						}
						if (state === "ended") {
							detailTold.delete(session.id)
						} else {
							detailTold.set(session.id, said)
						}
					}
					const agentOf = (id: string) =>
						terminals.find((each) => each.labels?.[SESSION_LABEL] === id)
					yield* extras(sessions, terminals, agentOf)
					yield* running?.(sessions, agentOf) ?? Effect.void
					// what each one's terminal showed: read now and then while it goes, and once more
					// as it was left when it ended. Then a terminal that is over is removed, so they do
					// not pile up here; one that ended while this program was not running is too
					if (isShownTaken()) {
						const now = yield* Clock.currentTimeMillis
						for (const terminal of terminals) {
							const id = terminal.labels?.[SESSION_LABEL]
							if (
								isShownTaken() &&
								id !== undefined &&
								stateOf(terminal) !== "ended" &&
								sessions.some((each) => each.id === id) &&
								now - (shownReadAt.get(id) ?? -shownEvery) >= shownEvery &&
								(yield* tellShown(id, terminal.address)) !== "again"
							) {
								shownReadAt.set(id, now)
							}
						}
						for (const terminal of yield* core.finished) {
							const id = terminal.labels?.[SESSION_LABEL]
							if (
								!isShownTaken() ||
								id === undefined ||
								shownLeft.has(terminal.address) ||
								// one of another Kira this machine is signed in to is not this one's to remove
								!sessions.some((each) => each.id === id)
							) {
								continue
							}
							const told = yield* tellShown(id, terminal.address)
							if (told === "again") {
								continue
							}
							shownReadAt.delete(id)
							shownTaken.delete(id)
							// what Kira would not take stays where it is: here is the only place it is
							if (told === "kept" && isOver(terminal)) {
								yield* Effect.ignore(core.remove(terminal.address))
							} else {
								shownLeft.add(terminal.address)
							}
						}
					}
				}),
			)
			.pipe(
				Effect.catch((error: CoreError | KiraError) =>
					log(`Could not start sessions: ${error.message}`),
				),
			)

		const turning = places === undefined ? undefined : makeTurning(places)
		/** Has a checkpoint of each session's worktree kept where a turn of its agent begins or ends. */
		const lookAtTurns = Effect.flatMap(
			core.list,
			(terminals) =>
				turning?.(
					terminals.flatMap((terminal) => {
						const session = terminal.labels?.[SESSION_LABEL]
						return session === undefined ? [] : [[session, terminal] as const]
					}),
				) ?? Effect.void,
		)

		/**
		 * Answers what its owner asks of a session's turns. Files are put back only while nothing works
		 * in its worktree: its agent, another terminal of it, or its setup.
		 */
		const turns = (session: string, want: TurnWant) =>
			Effect.gen(function* () {
				if (places === undefined) {
					return { _tag: "Not", why: "no_worktree" } as const
				}
				if (want._tag === "PutBack") {
					const busy = (yield* core.list).some(
						(terminal) =>
							terminal.labels?.[SETUP_LABEL] === session ||
							([SESSION_LABEL, OF_LABEL].some((label) => terminal.labels?.[label] === session) &&
								["working", "waiting"].includes(stateOf(terminal))),
					)
					if (busy) {
						return { _tag: "Not", why: "working" } as const
					}
				}
				return yield* places.turns(session, want)
			}).pipe(
				Effect.catch((error: CoreError) =>
					Effect.as(log(`Could not look at what runs in ${session}: ${error.message}`), {
						_tag: "Not",
						why: "failed",
					} as const),
				),
			)

		/** Run the bridge over one line, until the line ends. */
		const over = (line: Line) =>
			Effect.gen(function* () {
				const fibers = yield* FiberMap.make<number>()
				const views = new Map<number, View>()
				const say = (words: FromMachine) => line.send(JSON.stringify(words))
				// first: Kira hands words only to a connector that says it checks what it types to (Delivering.ts)
				yield* say({
					_tag: "hello",
					can: [
						CHECKS_PROGRAM,
						...(options.landing === undefined ? [] : [LANDS, LANDS_PULL]),
						...(places === undefined ? [] : [KEEPS_TURNS]),
						...(options.arranging === undefined ? [] : [ARRANGES]),
						...(running === undefined ? [] : [RUNS]),
						...(carrying === undefined ? [] : [CARRIES]),
						...(pictures === undefined || kira.file === undefined ? [] : [TAKES_FILES]),
					],
				})
				const show = (
					view: number,
					terminal: string,
					steer: boolean,
					size: { readonly cols: number; readonly rows: number },
				) =>
					Effect.gen(function* () {
						const found = (yield* core.list).find((each) => each.address === terminal)
						if (
							found?.labels?.[SESSION_LABEL] === undefined &&
							found?.labels?.[EXTRA_LABEL] === undefined &&
							found?.labels?.[SCRIPT_LABEL] === undefined
						) {
							return yield* say({
								_tag: "closed",
								view,
								reason: "That terminal is not a Kira session's.",
							})
						}
						const attached = yield* core.attach(terminal, size, {
							observe: !steer,
							history: HISTORY_LINES,
						})
						if (steer) {
							pageSize = { cols: size.cols, rows: size.rows }
						}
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
						yield* Effect.ignore(lookAtTurns)
						yield* changes.pipe(
							Stream.filter((change) => TELLING.has(change.type)),
							// before the wait for more: a turn's files are kept as it begins
							Stream.tap(() => Effect.ignore(lookAtTurns)),
							Stream.debounce(SETTLE),
							Stream.runForEach(() => reconcile),
						)
					}).pipe(
						Effect.catch((error: CoreError) => log(`Could not watch terminals: ${error.message}`)),
					),
				)
				yield* Effect.forkScoped(Effect.repeat(reconcile, Schedule.spaced(READ_EVERY)))
				// one more read of the sessions takes in every poke that came before it
				const pokes = yield* Queue.sliding<void>(1)
				yield* Effect.forkScoped(Effect.forever(Effect.andThen(Queue.take(pokes), reconcile)))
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
							if (view?.steer !== true) {
								return Effect.void
							}
							pageSize = { cols: words.cols, rows: words.rows }
							return view.resize(words.cols, words.rows)
						}
						case "close": {
							return FiberMap.remove(fibers, words.view)
						}
						case "poke": {
							return Queue.offer(pokes, undefined)
						}
						case "stop": {
							// watched apart from the line, as a patch is read
							return Effect.forkScoped(
								Effect.flatMap(stop(words.session), (outcome) =>
									say({ _tag: "stopped", ask: words.ask, outcome }),
								),
							)
						}
						case "say": {
							// typed apart from the line: the core may wait for its person to finish typing
							return Effect.forkScoped(
								// a Kira from before modes means to wait for rest; nothing waits here, and it is told so
								deliver(words.session, { ...words, mode: words.mode ?? "rest" }).pipe(
									Effect.catch((error: CoreError | PicturesError) =>
										Effect.as(
											log(`Could not type to ${words.session}: ${error.message}`),
											"failed" as const,
										),
									),
									Effect.flatMap((outcome: SayOutcome) =>
										say({ _tag: "said", ask: words.ask, outcome }),
									),
								),
							)
						}
						// both apart from the line: a push may run the repository's hooks first
						case "push": {
							return Effect.forkScoped(
								Effect.flatMap(
									options.landing?.push(words.session, words.fixes) ??
										Effect.succeed<PushOutcome>(NO_WORKTREES),
									(outcome) => say({ _tag: "pushed", ask: words.ask, outcome }),
								),
							)
						}
						case "pushTo": {
							return Effect.forkScoped(
								Effect.flatMap(
									options.landing?.pushTo(words.session, words.number, words.branch) ??
										Effect.succeed<PullPushOutcome>(NO_WORKTREES),
									(outcome) => say({ _tag: "pushedTo", ask: words.ask, outcome }),
								),
							)
						}
						case "merge": {
							return Effect.forkScoped(
								Effect.flatMap(
									options.landing?.merge(words.session, words.pull) ??
										Effect.succeed<MergeOutcome>(NO_WORKTREES),
									(outcome) => say({ _tag: "merged", ask: words.ask, outcome }),
								),
							)
						}
						case "arrange": {
							// apart from the line: git is asked of each folder kept
							return Effect.forkScoped(
								Effect.flatMap(
									options.arranging?.arrange(words.change, words.title) ??
										Effect.succeed<Arranged>({ _tag: "Refused", why: "not_kept" }),
									(arranged) => say({ _tag: "arranged", ask: words.ask, arranged }),
								),
							)
						}
						case "turns": {
							return Effect.forkScoped(
								Effect.flatMap(turns(words.session, words.want), (told) =>
									say({ _tag: "turned", ask: words.ask, told }),
								),
							)
						}
						case "patch": {
							// read apart from the line, so a slow git never holds up keys or views
							return Effect.forkScoped(
								Effect.flatMap(
									places?.patch(words.session, words.path) ??
										Effect.succeed<FilePatch>({
											_tag: "Failed",
											why: "This machine keeps no worktrees.",
										}),
									(patch) => say({ _tag: "patched", ask: words.ask, patch }),
								),
							)
						}
					}
				})
			}).pipe(Effect.scoped)

		return { reconcile, over }
	})
