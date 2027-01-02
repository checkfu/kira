import {
	ARRANGES,
	ACP_SESSIONS,
	ATTACHES,
	CHECKS_PROGRAM,
	GOES_ON,
	SETS_MODE,
	SETS_OPTIONS,
	TAKES_FILES,
	KEEPS_TURNS,
	READS_FILES,
	WRITES_FILES,
	LISTS_BRANCHES,
	LISTS_CONVERSATIONS,
	LANDS,
	LANDS_PULL,
	MERGES_LATER,
	REVIEWS,
	FOLLOW_UP_PICTURES,
	NAMES,
	NAMES_FOLDER,
	COMMITS,
	COMMITS_AT_REST,
	RUNS_PROGRAMS,
	TAKES_SERVERS,
	LANDS_EACH,
	PULL_WORDS,
	PICKS_ELEMENTS,
	RUN_LOGS,
	SHELLS,
	RUNS_BOTS,
	ACTS_IN_FOLDERS,
	MAX_KEYS,
	packView,
	readFromMachine,
	readFromPage,
	unpackView,
} from "@kira/wire/Machine"
import { DATA_LINE } from "@kira/wire/DataLine"
import { isSilent } from "./MachinePing.ts"
import type {
	FromMachine,
	ReviewOutcome,
	CommitOutcome,
	LocalCommit,
	PullWords,
	MergeOutcome,
	MergeWords,
	PullPushOutcome,
	PushOutcome,
	SayOutcome,
	Size,
	ModeOutcome,
	StopOutcome,
	ToMachine,
	ToPage,
} from "@kira/wire/Machine"
import type { ArrangeChange, Arranged, StartBranches } from "@kira/board/MachineArranging"
import type { MachineConversations } from "@kira/board/MachineConversations"
import type { LeftBehind } from "@kira/board/CodeSessions"
import type { PickTold, PickWant } from "@kira/board/PickWords"
import type { RunLogTold, RunLogWant } from "@kira/board/RunWords"
import type {
	FilePatch,
	FilesTold,
	FilesWant,
	FolderActAsked,
	FolderActTold,
	ShellsTold,
	ShellsWant,
	TurnTold,
	TurnWant,
} from "@kira/wire/MachineApi"

/**
 * The relay between one machine's line and the pages showing its shells.
 * It decides who is sent what, and nothing else: it holds no sockets and
 * keeps no bytes. The Machine object gives it the lines it has.
 *
 * The rules it keeps:
 *
 * - A page's line is its session's owner's, as the gate decided before it opened: nobody else has
 *   one, so nobody watches. When that may have changed, every line is dropped and asked for again.
 * - A view opens when its page has said how big it draws and the machine has said that it keeps
 *   shells, and again whenever the machine's line comes back.
 * - Bytes from the machine go to the one page whose view they name.
 * - What is asked of the machine (a changed file, to stop an agent) is asked
 *   under a number, and the machine's answer goes to whoever asked under that
 *   number, once. The server decided who may ask before it came here.
 * - Words for an agent go only to a machine whose connector has said it checks which program it
 *   types to: an older one would type them into a shell, which runs them.
 */

type Message = string | Uint8Array

/** The machine's line. */
export interface MachineLine {
	readonly send: (message: Message) => void
	readonly close: (reason: string) => void
	/** When it last pinged; null for a connector that does not. */
	readonly pinged: number | null
	/** What its connector has said it can do; nothing until it has. */
	readonly can: ReadonlyArray<string>
	/** Its connector said what it can do. */
	readonly saidCan: (can: ReadonlyArray<string>) => void
}

/** A machine is handed words when it checks what it types to, or runs agents that are not in a terminal. */
const checksProgram = ({ can }: MachineLine) =>
	can.includes(CHECKS_PROGRAM) || can.includes(ACP_SESSIONS)
const attaches = ({ can }: MachineLine) => can.includes(ATTACHES)
const lands = ({ can }: MachineLine) => can.includes(LANDS)
const arranges = ({ can }: MachineLine) => can.includes(ARRANGES)
const listsBranches = ({ can }: MachineLine) => can.includes(LISTS_BRANCHES)
const listsConversations = ({ can }: MachineLine) => can.includes(LISTS_CONVERSATIONS)
const readsFiles = ({ can }: MachineLine) => can.includes(READS_FILES)
const writesFiles = ({ can }: MachineLine) => can.includes(WRITES_FILES)
const keepsTurns = ({ can }: MachineLine) => can.includes(KEEPS_TURNS)
/** Whether it knows which repository is meant, where one of several is named. */
const knows = (repo: string | undefined, { can }: MachineLine) =>
	repo === undefined || can.includes(LANDS_EACH)
const landsPull = ({ can }: MachineLine) => can.includes(LANDS_PULL)

const keepsShells = ({ can }: MachineLine) => can.includes(SHELLS)

/** Said of a shell on a machine whose connector is from before them. */
const NO_SHELLS = "Update the connector on that machine to use a terminal here."

/** A page showing one shell of a session, to its owner. */
export interface PageLine {
	readonly view: number
	readonly session: string
	readonly shell: string
	/** The size the page last said, once it has said one. */
	readonly size: Size | null
	readonly send: (message: Message) => void
	readonly resized: (size: Size) => void
	readonly close: (reason: string) => void
}

export interface Lines {
	readonly machine: () => MachineLine | undefined
	readonly pages: () => ReadonlyArray<PageLine>
}

const toMachine = (line: MachineLine, words: ToMachine) => line.send(JSON.stringify(words))
const toPage = (line: PageLine, words: ToPage) => line.send(JSON.stringify(words))

const open = (line: MachineLine, page: PageLine, size: Size) =>
	toMachine(line, {
		_tag: "open",
		view: page.view,
		session: page.session,
		shell: page.shell,
		...size,
	})

/** How a question to a machine came out: its answer, or that its line is not up. */
export type PatchAnswer =
	| { readonly _tag: "Answered"; readonly patch: FilePatch }
	| { readonly _tag: "Offline" }

/** How asking a machine to stop an agent came out. */
export type StopAnswer =
	| { readonly _tag: "Answered"; readonly outcome: StopOutcome }
	| { readonly _tag: "Offline" }

/** What a session's owner changes of its agent, by the agent's own ids: how it works, or one option. */
export type AgentSetting =
	| { readonly _tag: "mode"; readonly mode: string }
	| { readonly _tag: "option"; readonly option: string; readonly value: string }

/** How having an agent work in another of its ways, or set otherwise, came out. */
export type ModeAnswer =
	| { readonly _tag: "Answered"; readonly outcome: ModeOutcome }
	| { readonly _tag: "Offline" }
	| { readonly _tag: "Outdated" }

/**
 * How asking a machine to forget a deleted session came out. `Forgotten`: everything of it is
 * gone from the machine. `Left`: what stayed there, for its person to let go. `Outdated`: its
 * connector cannot say what it removed, or its line is up and it runs no agent sessions.
 * `Unanswered`: it was asked, and its line went or stayed silent before it answered.
 */
export type ForgetAnswer =
	| { readonly _tag: "Forgotten" }
	| { readonly _tag: "Left"; readonly left: ReadonlyArray<LeftBehind> }
	| { readonly _tag: "Offline" }
	| { readonly _tag: "Outdated" }
	| { readonly _tag: "Unanswered" }

/** A picture's kind as the end of its file's name on the machine. */
export const PICTURE_KINDS = {
	"image/png": "png",
	"image/jpeg": "jpg",
	"image/gif": "gif",
	"image/webp": "webp",
} as const

/** What is said to an agent: its words and pictures, and how it goes in (see `say` on the wire). */
export type Said = Omit<Extract<ToMachine, { readonly _tag: "say" }>, "_tag" | "ask" | "session">

/**
 * How saying something to an agent on a machine came out. `Offline`: it was never handed over.
 * `Unanswered`: it was, and its line went before it answered, so it may have been typed. `Outdated`:
 * it was not, because its connector doesn't check which program it types to.
 */
export type SayAnswer =
	| {
			readonly _tag: "Answered"
			readonly outcome: SayOutcome
			/** why nothing of it was given to the agent, in the connector's words */
			readonly why?: string
	  }
	| { readonly _tag: "Offline" }
	| { readonly _tag: "Outdated" }
	| { readonly _tag: "Unanswered" }

/**
 * How having a machine push or merge came out. `Offline`, and `Outdated`, whose connector can't: it
 * was never asked. `Unanswered`: it was, and its line went before it answered, so it may be done.
 */
export type LandAnswer<Outcome> =
	| { readonly _tag: "Answered"; readonly outcome: Outcome }
	| { readonly _tag: "Offline" }
	| { readonly _tag: "Outdated" }
	| { readonly _tag: "Unanswered" }

/** How reading or changing a machine's setup came out, each as for `LandAnswer`. */
export type ArrangeAnswer =
	| { readonly _tag: "Answered"; readonly arranged: Arranged }
	| { readonly _tag: "Offline" }
	| { readonly _tag: "Outdated" }
	| { readonly _tag: "Unanswered" }

/** Whose branches a machine is asked for: a project, and the repository its folder must be a clone of. */
export interface BranchesOf {
	readonly project: string
	readonly repo: string
}

/** Whose conversations a machine is asked for: one of its agents', in the folder of a project. */
export interface ConversationsOf extends BranchesOf {
	readonly agent: string
}

/** Ends a page's view, with why. */
const end = (page: PageLine, reason: string) => {
	toPage(page, { _tag: "ended", reason })
	page.close(reason)
}
/** The machine keeps shells: the page hears it is there, and is shown its own. */
const show = (machine: MachineLine, page: PageLine) => {
	toPage(page, { _tag: "state", online: true })
	if (page.size !== null) {
		open(machine, page, page.size)
	}
}

/** What is asked of a machine's setup: a change, or null to read it, and the project's name. */
export interface Arranging {
	readonly change: ArrangeChange | null
	readonly title: string | null
}

/** A machine's answer to something asked of it under a number. */
type Reply = Extract<FromMachine, { readonly ask: number }>

/** The most questions waiting on one machine: past it the oldest is told the line is not up. */
export const ASKS_MOST = 32

/**
 * `first` is the number its questions start from, another each time one is made: the object that
 * holds it forgets it while the machine's line stays up, and an answer to a question asked before
 * that must not settle one asked since (specs/WaitingDelivery.tla, NumbersStartOver).
 */
export const makeRelay = (lines: Lines, first: number) => {
	/** Who waits on each question, by its number. Kept in memory only: a question is not a record. */
	const asking = new Map<number, (reply: Reply | null) => void>()
	let last = first
	/** Answers whoever asked under this number; null when the machine's line is not up. */
	const settle = (ask: number, reply: Reply | null) => {
		const waiting = asking.get(ask)
		asking.delete(ask)
		waiting?.(reply)
	}
	/**
	 * Asks the machine something. `answer` is called once: with what the machine said, or null
	 * when its line is not up. What is returned gives the question up: whoever stopped waiting
	 * calls it, and a late answer goes nowhere.
	 */
	const put = (words: (ask: number) => ToMachine, answer: (reply: Reply | null) => void) => {
		const machine = lines.machine()
		if (machine === undefined) {
			answer(null)
			return () => {}
		}
		if (asking.size >= ASKS_MOST) {
			const [oldest] = asking.keys()
			if (oldest !== undefined) {
				settle(oldest, null)
			}
		}
		last = (last + 1) % 0x1_00_00_00_00
		const ask = last
		asking.set(ask, answer)
		toMachine(machine, words(ask))
		return () => {
			asking.delete(ask)
		}
	}
	/** Why a machine can't be asked for what only some connectors do, or nothing. */
	const cannot = (does: (line: MachineLine) => boolean) => {
		const machine = lines.machine()
		return machine === undefined
			? ({ _tag: "Offline" } as const)
			: does(machine)
				? undefined
				: ({ _tag: "Outdated" } as const)
	}
	const gone = () => {
		for (const ask of asking.keys()) {
			settle(ask, null)
		}
		for (const page of lines.pages()) {
			toPage(page, { _tag: "state", online: false })
		}
	}
	return {
		/**
		 * Lets go of a line its machine has left with no goodbye. Its connector, if it only slept,
		 * finds the line closed and dials again, so every page hears it is back.
		 */
		dropSilent: (now: number) => {
			const machine = lines.machine()
			if (machine !== undefined && isSilent(machine.pinged, now)) {
				machine.close("Nothing was heard from this machine")
				gone()
			}
		},
		/** The machine's line is gone: pages stay, and wait for it. What was asked of it is not answered. */
		machineLeft: () => {
			if (lines.machine() === undefined) {
				gone()
			}
		},
		machineSaid: (message: Message) => {
			if (typeof message !== "string") {
				const unpacked = unpackView(message)
				lines
					.pages()
					.find((page) => page.view === unpacked?.view)
					?.send(unpacked?.bytes ?? new Uint8Array())
				return
			}
			const words = readFromMachine(message)
			if (words === undefined) {
				return
			}
			if (words._tag === "hello") {
				lines.machine()?.saidCan(words.can)
				// only now is it known whether this connector keeps shells
				const machine = lines.machine()
				for (const page of lines.pages()) {
					if (machine !== undefined && keepsShells(machine)) {
						show(machine, page)
					} else {
						end(page, NO_SHELLS)
					}
				}
				return
			}
			if ("ask" in words) {
				settle(words.ask, words)
				return
			}
			const page = lines.pages().find((each) => each.view === words.view)
			if (page === undefined) {
				return
			}
			if (words._tag === "opened") {
				toPage(page, { _tag: "opened", bytes: words.bytes })
				return
			}
			end(page, words.reason)
		},
		pageJoined: (page: PageLine) => {
			const machine = lines.machine()
			// one that has said nothing yet is still to say hello
			if (machine !== undefined && machine.can.length > 0 && !keepsShells(machine)) {
				end(page, NO_SHELLS)
				return
			}
			toPage(page, { _tag: "state", online: machine !== undefined && keepsShells(machine) })
		},
		pageSaid: (page: PageLine, message: Message) => {
			const line = lines.machine()
			const machine = line !== undefined && keepsShells(line) ? line : undefined
			if (typeof message !== "string") {
				// keys: only into a view that is open
				if (page.size !== null && message.length <= MAX_KEYS) {
					machine?.send(packView(page.view, message))
				}
				return
			}
			const words = readFromPage(message)
			if (words === undefined) {
				return
			}
			if (words._tag === "drew") {
				if (page.size !== null && machine !== undefined) {
					toMachine(machine, { _tag: "drew", view: page.view, bytes: words.bytes })
				}
				return
			}
			const size = { cols: words.cols, rows: words.rows }
			const first = page.size === null
			page.resized(size)
			if (machine === undefined) {
				return
			}
			if (first) {
				open(machine, page, size)
			} else {
				toMachine(machine, { _tag: "resize", view: page.view, ...size })
			}
		},
		pageLeft: (page: PageLine) => {
			const machine = lines.machine()
			if (page.size !== null && machine !== undefined && keepsShells(machine)) {
				toMachine(machine, { _tag: "close", view: page.view })
			}
		},
		/**
		 * What let these lines open may no longer hold: a machine revoked, a
		 * person removed, a session archived. Every line closes. Whoever still
		 * may comes back through the gate, which decides again.
		 */
		drop: (reason: string) => {
			for (const page of lines.pages()) {
				page.close(reason)
			}
			lines.machine()?.close(reason)
		},
		/** Whether its line is up, and its connector is too old to be handed words. */
		outdated: (): boolean => {
			const machine = lines.machine()
			return machine !== undefined && !checksProgram(machine)
		},
		/** Whether its line is up and its connector knows of runs. */
		runs: (): boolean => lines.machine()?.can.includes(RUN_LOGS) === true,
		/** Whether its line is up and its connector can go on from a session. */
		goesOn: (): boolean => lines.machine()?.can.includes(GOES_ON) === true,
		/** Whether its line is up and its connector can open a conversation from before. */
		opensConversations: (): boolean => lines.machine()?.can.includes(LISTS_CONVERSATIONS) === true,
		/** Whether its line is up and its connector fetches the files given to a session. */
		takesFiles: (): boolean => lines.machine()?.can.includes(TAKES_FILES) === true,
		/** Has the machine dial its data line, where it is connected and its connector knows of one. */
		dial: (): "asked" | "away" | "old" => {
			const machine = lines.machine()
			// one that has said nothing yet is still to say hello
			if (machine === undefined || machine.can.length === 0) {
				return "away"
			}
			if (!machine.can.includes(DATA_LINE)) {
				return "old"
			}
			toMachine(machine, { _tag: "dial" })
			return "asked"
		},
		/** The board has something new for the machine. */
		poke: () => {
			const machine = lines.machine()
			if (machine !== undefined) {
				toMachine(machine, { _tag: "poke" })
			}
		},
		askNames: (session: string, query: string, answer: (paths: ReadonlyArray<string>) => void) => {
			if (!lines.machine()?.can.includes(NAMES)) {
				answer([])
				return () => {}
			}
			return put(
				(ask) => ({ _tag: "names", ask, session, query }),
				(reply) => answer(reply?._tag === "named" ? reply.paths : []),
			)
		},
		/** The names of a project's files there, where its connector says it names them; none otherwise. */
		askFolderNames: (
			{ project, repo }: BranchesOf,
			query: string,
			answer: (paths: ReadonlyArray<string>) => void,
		) => {
			if (!lines.machine()?.can.includes(NAMES_FOLDER)) {
				answer([])
				return () => {}
			}
			return put(
				(ask) => ({ _tag: "folderNames", ask, project, repo, query }),
				(reply) => answer(reply?._tag === "named" ? reply.paths : []),
			)
		},
		/** Asks the machine for one changed file of a session (see `put`). */
		askPatch: (session: string, path: string, answer: (answer: PatchAnswer) => void) =>
			put(
				(ask) => ({ _tag: "patch", ask, session, path }),
				(reply) => {
					if (reply === null) {
						answer({ _tag: "Offline" })
					} else if (reply._tag === "patched") {
						answer({ _tag: "Answered", patch: reply.patch })
					}
				},
			),
		/**
		 * Asks the machine to remove a deleted session's leftovers (see `put`). Only a connector that
		 * runs agent sessions is asked: any other cannot say what it removed.
		 */
		askForget: (session: string, answer: (answer: ForgetAnswer) => void) => {
			const machine = lines.machine()
			if (machine === undefined || !machine.can.includes(ACP_SESSIONS)) {
				answer({ _tag: machine === undefined ? "Offline" : "Outdated" })
				return () => {}
			}
			return put(
				(ask) => ({ _tag: "forget", ask, session }),
				(reply) => {
					if (reply === null) {
						answer({ _tag: "Unanswered" })
					} else if (reply._tag === "forgotten") {
						answer(
							reply.outcome._tag === "Forgotten"
								? { _tag: "Forgotten" }
								: { _tag: "Left", left: reply.outcome.left },
						)
					} else if (reply._tag === "stopped") {
						// a connector from before it said what came of a forget
						answer({ _tag: "Outdated" })
					}
				},
			)
		},
		/** Asks the machine to stop what a session's agent is doing (see `put`). */
		askStop: (session: string, answer: (answer: StopAnswer) => void) =>
			put(
				(ask) => ({ _tag: "stop", ask, session }),
				(reply) => {
					if (reply === null) {
						answer({ _tag: "Offline" })
					} else if (reply._tag === "stopped") {
						answer({ _tag: "Answered", outcome: reply.outcome })
					}
				},
			),
		/** Has a session's agent work in one of its ways, or sets what else it lets be set (see `put`). */
		askSetting: (session: string, asked: AgentSetting, answer: (answer: ModeAnswer) => void) => {
			const machine = lines.machine()
			const can = asked._tag === "mode" ? SETS_MODE : SETS_OPTIONS
			if (machine === undefined || !machine.can.includes(can)) {
				answer({ _tag: machine === undefined ? "Offline" : "Outdated" })
				return () => {}
			}
			return put(
				(ask) => ({ ...asked, ask, session }),
				(reply) => {
					if (reply === null) {
						answer({ _tag: "Offline" })
					} else if (reply._tag === "moded") {
						answer({ _tag: "Answered", outcome: reply.outcome })
					}
				},
			)
		},
		/** Has the machine say something to a session's agent (see `put`). Nothing of it is kept. */
		askSay: (
			session: string,
			said: Said,
			answer: (answer: SayAnswer) => void,
			/** a bot's conversation: only a connector that says it runs those is told anything of one */
			toBot = false,
		) => {
			const machine = lines.machine()
			// words with what kira read for them go only where the connector says it tells its agent
			if (
				machine === undefined ||
				!checksProgram(machine) ||
				((said.pictures?.length ?? 0) > 0 && !machine.can.includes(FOLLOW_UP_PICTURES)) ||
				((said.attached?.length ?? 0) > 0 && !attaches(machine)) ||
				(toBot && !machine.can.includes(RUNS_BOTS))
			) {
				answer({ _tag: machine === undefined ? "Offline" : "Outdated" })
				return () => {}
			}
			return put(
				(ask) => ({ _tag: "say", ask, session, ...said }),
				(reply) => {
					if (reply === null) {
						answer({ _tag: "Unanswered" })
					} else if (reply._tag === "said") {
						const { outcome, why } = reply
						answer({ _tag: "Answered", outcome, ...(why === undefined ? {} : { why }) })
					}
				},
			)
		},
		askCommit: (
			session: string,
			request: LocalCommit,
			/** its agent is still there, at rest */
			atRest: boolean,
			answer: (answer: LandAnswer<CommitOutcome>) => void,
			repo?: string,
		) => {
			const not = cannot(
				(line) => line.can.includes(atRest ? COMMITS_AT_REST : COMMITS) && knows(repo, line),
			)
			if (not !== undefined) {
				answer(not)
				return () => {}
			}
			return put(
				(ask) => ({
					_tag: "commit",
					ask,
					session,
					request,
					...(repo === undefined ? {} : { repo }),
				}),
				(reply) =>
					answer(
						reply?._tag === "committed"
							? { _tag: "Answered", outcome: reply.outcome }
							: { _tag: "Unanswered" },
					),
			)
		},
		askReview: (
			session: string,
			answer: (answer: LandAnswer<ReviewOutcome>) => void,
			repo?: string,
		) => {
			const not = cannot((line) => line.can.includes(REVIEWS) && knows(repo, line))
			if (not !== undefined) {
				answer(not)
				return () => {}
			}
			return put(
				(ask) => ({ _tag: "review", session, ask, ...(repo === undefined ? {} : { repo }) }),
				(reply) =>
					answer(
						reply?._tag === "reviewed"
							? { _tag: "Answered", outcome: reply.outcome }
							: { _tag: "Unanswered" },
					),
			)
		},
		askPush: (
			session: string,
			fixes: string | null,
			answer: (answer: LandAnswer<PushOutcome>) => void,
			snapshot?: string,
			as?: PullWords,
			repo?: string,
		) => {
			const not = cannot(
				(line) =>
					lands(line) &&
					(snapshot === undefined || line.can.includes(REVIEWS)) &&
					(as === undefined || line.can.includes(PULL_WORDS)) &&
					knows(repo, line),
			)
			if (not !== undefined) {
				answer(not)
				return () => {}
			}
			return put(
				(ask) => ({
					_tag: "push",
					ask,
					session,
					fixes,
					...(snapshot === undefined ? {} : { snapshot }),
					...(as === undefined ? {} : { as }),
					...(repo === undefined ? {} : { repo }),
				}),
				(reply) => {
					if (reply === null) {
						answer({ _tag: "Unanswered" })
					} else if (reply._tag === "pushed") {
						answer({ _tag: "Answered", outcome: reply.outcome })
					}
				},
			)
		},
		/**
		 * Has the machine push a session's work onto the branch of the pull request it started from
		 * (see `put`). A connector that does not say it can is never asked.
		 */
		askPushTo: (
			session: string,
			number: number,
			branch: string,
			answer: (answer: LandAnswer<PullPushOutcome>) => void,
			snapshot?: string,
		) => {
			const machine = lines.machine()
			const not =
				machine === undefined
					? ({ _tag: "Offline" } as const)
					: landsPull(machine) && (snapshot === undefined || machine.can.includes(REVIEWS))
						? undefined
						: ({ _tag: "Outdated" } as const)
			if (not !== undefined) {
				answer(not)
				return () => {}
			}
			return put(
				(ask) => ({
					_tag: "pushTo",
					ask,
					session,
					number,
					branch,
					...(snapshot === undefined ? {} : { snapshot }),
				}),
				(reply) => {
					if (reply === null) {
						answer({ _tag: "Unanswered" })
					} else if (reply._tag === "pushedTo") {
						answer({ _tag: "Answered", outcome: reply.outcome })
					}
				},
			)
		},
		/** Has the machine merge a session's pull request (see `put`). */
		askMerge: (
			session: string,
			pull: MergeWords,
			answer: (answer: LandAnswer<MergeOutcome>) => void,
		) => {
			const not = cannot(
				(line) => lands(line) && (pull.later === undefined || line.can.includes(MERGES_LATER)),
			)
			if (not !== undefined) {
				answer(not)
				return () => {}
			}
			return put(
				(ask) => ({ _tag: "merge", ask, session, pull }),
				(reply) => {
					if (reply === null) {
						answer({ _tag: "Unanswered" })
					} else if (reply._tag === "merged") {
						answer({ _tag: "Answered", outcome: reply.outcome })
					}
				},
			)
		},
		/** Asks the machine about a session's turns, or to put its files back (see `put`). */
		askTurns: (session: string, want: TurnWant, answer: (answer: LandAnswer<TurnTold>) => void) => {
			const not = cannot(keepsTurns)
			if (not !== undefined) {
				answer(not)
				return () => {}
			}
			return put(
				(ask) => ({ _tag: "turns", ask, session, want }),
				(reply) => {
					if (reply === null) {
						answer({ _tag: "Unanswered" })
					} else if (reply._tag === "turned") {
						answer({ _tag: "Answered", outcome: reply.told })
					}
				},
			)
		},
		/** Asks the machine for the files in a session's worktree, or to write one (see `put`). */
		askFiles: (
			session: string,
			want: FilesWant,
			answer: (answer: LandAnswer<FilesTold>) => void,
		) => {
			const not = cannot(want._tag === "Write" ? writesFiles : readsFiles)
			if (not !== undefined) {
				answer(not)
				return () => {}
			}
			return put(
				(ask) => ({ _tag: "files", ask, session, want }),
				(reply) => {
					if (reply === null) {
						answer({ _tag: "Unanswered" })
					} else if (reply._tag === "filed") {
						answer({ _tag: "Answered", outcome: reply.told })
					}
				},
			)
		},
		/** Asks the machine about the shells in a session's folder (see `put`). */
		askShells: (
			session: string,
			want: ShellsWant,
			answer: (answer: LandAnswer<ShellsTold>) => void,
		) => {
			const not = cannot(keepsShells)
			if (not !== undefined) {
				answer(not)
				return () => {}
			}
			return put(
				(ask) => ({ _tag: "shells", ask, session, want }),
				(reply) => {
					if (reply === null) {
						answer({ _tag: "Unanswered" })
					} else if (reply._tag === "shelled") {
						answer({ _tag: "Answered", outcome: reply.told })
					}
				},
			)
		},
		/** Has the machine do one thing for a bot in a folder of its person's (see `put`). */
		askFolderAct: (asked: FolderActAsked, answer: (answer: LandAnswer<FolderActTold>) => void) => {
			const not = cannot(({ can }) => can.includes(ACTS_IN_FOLDERS))
			if (not !== undefined) {
				answer(not)
				return () => {}
			}
			return put(
				(ask) => ({ _tag: "folderAct", ask, asked }),
				(reply) => {
					if (reply === null) {
						answer({ _tag: "Unanswered" })
					} else if (reply._tag === "folderActed") {
						answer({ _tag: "Answered", outcome: reply.told })
					}
				},
			)
		},
		/** Asks the machine what a session's run wrote, and where it answers (see `put`). */
		askRunLog: (
			session: string,
			want: RunLogWant,
			answer: (answer: LandAnswer<RunLogTold>) => void,
		) => {
			const not = cannot(({ can }) => can.includes(RUN_LOGS))
			if (not !== undefined) {
				answer(not)
				return () => {}
			}
			return put(
				(ask) => ({ _tag: "runLog", ask, session, want }),
				(reply) => {
					if (reply === null) {
						answer({ _tag: "Unanswered" })
					} else if (reply._tag === "runLogged") {
						answer({ _tag: "Answered", outcome: reply.told })
					}
				},
			)
		},
		/** Asks the machine to show a session's app with the picker in it (see `put`). */
		askPick: (session: string, want: PickWant, answer: (answer: LandAnswer<PickTold>) => void) => {
			const not = cannot(({ can }) => can.includes(PICKS_ELEMENTS))
			if (not !== undefined) {
				answer(not)
				return () => {}
			}
			return put(
				(ask) => ({ _tag: "pick", ask, session, want }),
				(reply) => {
					if (reply === null) {
						answer({ _tag: "Unanswered" })
					} else if (reply._tag === "picking") {
						answer({ _tag: "Answered", outcome: reply.told })
					}
				},
			)
		},
		/** Asks for the branches a session of a project can start from there (see `put`). */
		askBranches: (
			{ project, repo }: BranchesOf,
			answer: (answer: LandAnswer<StartBranches>) => void,
		) => {
			const not = cannot(listsBranches)
			if (not !== undefined) {
				answer(not)
				return () => {}
			}
			return put(
				(ask) => ({ _tag: "branches", ask, project, repo }),
				(reply) => {
					if (reply === null) {
						answer({ _tag: "Unanswered" })
					} else if (reply._tag === "branched") {
						answer({ _tag: "Answered", outcome: reply.told })
					}
				},
			)
		},
		/** Asks for the conversations its owner had with an agent there (see `put`). */
		askConversations: (
			{ project, repo, agent }: ConversationsOf,
			answer: (answer: LandAnswer<MachineConversations>) => void,
		) => {
			const not = cannot(listsConversations)
			if (not !== undefined) {
				answer(not)
				return () => {}
			}
			return put(
				(ask) => ({ _tag: "conversations", ask, project, repo, agent }),
				(reply) => {
					if (reply === null) {
						answer({ _tag: "Unanswered" })
					} else if (reply._tag === "conversed") {
						answer({ _tag: "Answered", outcome: reply.told })
					}
				},
			)
		},
		/** Reads or changes how the machine is set up, for its owner (see `put`). */
		askArrange: ({ change, title }: Arranging, answer: (answer: ArrangeAnswer) => void) => {
			const not = cannot(
				(line) =>
					arranges(line) &&
					(change?._tag !== "TestServer" || line.can.includes(TAKES_SERVERS)) &&
					(change?._tag !== "TestProgram" || line.can.includes(RUNS_PROGRAMS)),
			)
			if (not !== undefined) {
				answer(not)
				return () => {}
			}
			return put(
				(ask) => ({ _tag: "arrange", ask, change, title }),
				(reply) => {
					if (reply === null) {
						answer({ _tag: "Unanswered" })
					} else if (reply._tag === "arranged") {
						answer({ _tag: "Answered", arranged: reply.arranged })
					}
				},
			)
		},
	}
}
