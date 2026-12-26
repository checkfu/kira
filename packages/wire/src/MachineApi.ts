import * as Context from "effect/Context"
import * as Schema from "effect/Schema"
import {
	HttpApi,
	HttpApiEndpoint,
	HttpApiGroup,
	HttpApiMiddleware,
	HttpApiSchema,
} from "effect/http-api"
import { MachineBotId } from "@kira/board/MachineArranging"
import { ConversationId } from "@kira/board/MachineConversations"
import {
	AGENT_COMMANDS_MOST,
	AGENT_OPTIONS_MOST,
	AgentBegins,
	AgentCommand,
	AgentOption,
	AgentOptions,
	ASKED_MOST,
	FilePatch,
	FileRead,
	FileSave,
	FILES_FOUND_MOST,
	FilesFound,
	FilesTold,
	FilesWant,
	FOLDER_PAGE,
	FolderRead,
	holdsSecret,
	MACHINE_FILE_MOST,
	MachineTool,
	PATCH_MOST,
	REPOS_MOST,
	SECRET_HIDDEN,
	SessionPlace,
	SessionState,
	SessionWork,
	SHELLS_MOST,
	ShellsTold,
	ShellsWant,
	SHOWN_MOST,
	StandingDetail,
	StartFailed,
	TerminalAddress,
	WORK_FILES_MOST,
} from "@kira/board/MachineWords"
import { AttachedItems } from "@kira/board/Attached"
import { CodeEvent } from "@kira/board/CodeFeed"
import { SessionBase } from "@kira/board/SessionBase"
import { RunState, RunWanted } from "@kira/board/RunWords"
import { SetupState, SetupWanted } from "@kira/board/SetupWords"
import { BotHeld } from "@kira/board/BotHeld"
import { GivenProgram, MachineServer, OwnProgram } from "@kira/board/ToolServers"

/**
 * What a person's machine asks kira, declared once: the server answers from
 * this and the connector calls through it, so neither writes the other's
 * shapes again.
 *
 * The paths, methods and bodies are the ones machines have always used: a
 * connector built before this was declared keeps working.
 */

export * from "@kira/board/SetupWords"
export { BotHeld, isHeldBack } from "@kira/board/BotHeld"
export {
	GivenProgram,
	MachineServer,
	OwnProgram,
	ServerTool,
	ServerTools,
	ServerTried,
} from "@kira/board/ToolServers"
export * from "@kira/board/MachineArranging"
export * from "@kira/board/MachineConversations"
export { goesOnNote } from "@kira/board/SoFar"
export { Repo } from "@kira/board/RepoAddress"
export * from "@kira/board/StayWords"
export * from "@kira/board/FolderWords"
export * from "@kira/board/SessionTurns"
export * from "@kira/board/RunWords"
export * from "@kira/board/PickWords"
export {
	ASK_CHANGES_MOST,
	ASK_CHANGES_TEXT_MOST,
	CHANGE_TEXT_MOST,
	CodeChange,
	CodeEvent,
	ContextUse,
	cutSaying,
	NEVER_BEGUN,
	PLAN_LIMIT,
	PLAN_TOOL,
	TurnTokens,
} from "@kira/board/CodeFeed"

/** The board's words, for whoever speaks to kira through this declaration. */
export {
	AGENT_COMMANDS_MOST,
	AGENT_OPTIONS_MOST,
	AgentCommand,
	AgentOption,
	AgentOptions,
	ASKED_MOST,
	FilePatch,
	FileRead,
	FileSave,
	FILES_FOUND_MOST,
	FilesFound,
	FilesTold,
	FilesWant,
	FOLDER_PAGE,
	FolderRead,
	holdsSecret,
	MACHINE_FILE_MOST,
	MachineTool,
	PATCH_MOST,
	REPOS_MOST,
	SECRET_HIDDEN,
	SessionPlace,
	SessionState,
	SessionWork,
	SHELLS_MOST,
	ShellsTold,
	ShellsWant,
	SHOWN_MOST,
	StandingDetail,
	StartFailed,
	TerminalAddress,
	WORK_FILES_MOST,
}

/** A project as a machine is told of it: its id, its name and its repository. */
export { isRefName } from "@kira/board/SessionBase"

/** What a project says is done as the worktrees of its archived sessions are put away. */
export const MachineArchiving = Schema.Struct({
	project: Schema.Struct({ id: Schema.String, title: Schema.String }),
	/** run in the worktree first, once this machine's owner allowed this very text here */
	script: Schema.NullOr(Schema.String),
	/** whether the session's branch goes too, when all of it is on the remote */
	deleteBranch: Schema.Boolean,
	/** the sessions of it on this machine, archived or not */
	sessions: Schema.Array(Schema.String),
})
export type MachineArchiving = typeof MachineArchiving.Type

/** The tool servers a project gives its sessions, for a machine's owner to allow before one is used. */
export const MachineProjectServers = Schema.Struct({
	project: Schema.Struct({ id: Schema.String, title: Schema.String }),
	servers: Schema.Array(MachineServer),
})
export type MachineProjectServers = typeof MachineProjectServers.Type

/** A program this machine's owner gave a bot of theirs, for them to allow here before it is run. */
export const MachineOwnProgram = Schema.Struct({
	...OwnProgram.fields,
	/** what its owner calls the bot */
	bot: Schema.String,
})
export type MachineOwnProgram = typeof MachineOwnProgram.Type

const MachineProject = Schema.Struct({
	id: Schema.String,
	title: Schema.String,
	/** the repository the project is made from: a machine keeps a folder for it. A kira built before this says nothing. */
	repo: Schema.optionalKey(Schema.NullOr(Schema.String)),
})
type MachineProject = typeof MachineProject.Type

/**
 * Where a new session starts from, as its machine is told: what its person picked, and its project's
 * base branch. Both are names checked as git branch names, and the machine checks them again before
 * it gives them to git as arguments.
 */
export const MachineStart = Schema.Struct({
	base: Schema.NullOr(SessionBase),
	baseBranch: Schema.NullOr(Schema.String),
	/** the folders of its repository to check out; left out for all of it, and by a kira built before this */
	folders: Schema.optionalKey(Schema.Array(Schema.String)),
})
export type MachineStart = typeof MachineStart.Type

/** One repository of a session that has several, in their order: the first is its project's own. */
export const MachineRepo = Schema.Struct({
	repo: Schema.String,
	/** its folder in the session's */
	name: Schema.String,
	/** where it starts from; left out for the default */
	start: Schema.optionalKey(MachineStart),
})
export type MachineRepo = typeof MachineRepo.Type

/** A file given with a session's first words: what to fetch it by, and its name, cleaned. */
export const MachineFile = Schema.Struct({ id: Schema.String, name: Schema.String })
export type MachineFile = typeof MachineFile.Type

/** What a session made from a turn of another on the same machine begins with. */
export const MachineFork = Schema.Struct({
	/** the session it was made from: its files are taken from that one's worktree */
	session: Schema.String,
	/** the message that began the turn after, by its place: the files are as they were before it; null for as they are */
	next: Schema.NullOr(Schema.Int),
	/** what was said there until then, for its agent, which was not in it */
	soFar: Schema.String,
})
export type MachineFork = typeof MachineFork.Type

/** What a session that goes on from another begins with. */
const MachineGoesOn = Schema.Struct({
	/** the session it goes on from */
	session: Schema.String,
	/** that one was on this machine: its folder and its branch are taken over, as they are */
	here: Schema.Boolean,
	/** what was said and done there, for its agent, which was not in it */
	told: Schema.String,
})

/** A bot of this machine's owner that lives in kira, run here on the agent they picked for it. */
const MachineBot = Schema.Struct({
	/** its id: its folder on the machine is named by it, so nothing that could be a path is one */
	id: MachineBotId,
	/** what it is told of itself before its person's first words, and never shown as said */
	about: Schema.String,
	/** what its person turned off for it and the websites they named, as they stand now; a kira built before it says nothing */
	held: Schema.optionalKey(BotHeld),
	/** the programs its person gave it that have tools they confirmed; left out for none */
	programs: Schema.optionalKey(Schema.Array(GivenProgram)),
})

/** A session as its machine is told of it. */
export const MachineSession = Schema.Struct({
	/** Last feed event the board stored, including uploads whose acknowledgements never reached the connector. */
	lastSeq: Schema.optionalKey(Schema.Int),
	id: Schema.String,
	title: Schema.String,
	harness: MachineTool,
	/** which of the machine's agents runs it, for a session that is not a terminal */
	agent: Schema.optionalKey(Schema.String),
	/** Its terminal on this machine; null while the machine is still to start it. */
	terminal: Schema.NullOr(Schema.String),
	/** How the machine last said it stands; null before it has said. */
	state: Schema.NullOr(SessionState),
	/** What to ask its coding agent first: only until its terminal has started, and null for a bare one. */
	prompt: Schema.NullOr(Schema.String),
	/** The project it is filed under: the machine may keep a folder of its own for it. */
	project: Schema.NullOr(MachineProject),
	/** Its owner asked for it to end: the machine ends its terminal. A kira built before this says nothing. */
	ending: Schema.optionalKey(Schema.Boolean),
	/**
	 * Always empty: a connector that still opens terminals beside an agent's closes those of a session
	 * whose list is empty, and leaves them open where nothing is said. It goes once CONNECTOR_OLDEST is
	 * past 0.0.0. Read loosely, since an older kira may name some.
	 */
	terminals: Schema.optionalKey(Schema.Array(Schema.Unknown)),
	/** What makes its worktree ready, only until its terminal has started. A kira built before it says nothing. */
	setup: Schema.optionalKey(SetupWanted),
	/** The run of its project's run script it is to have; null for none. A kira built before runs says nothing. */
	run: Schema.optionalKey(Schema.NullOr(RunWanted)),
	/** Where it starts from, only until its terminal has started, and only when it is not the default. */
	start: Schema.optionalKey(MachineStart),
	/**
	 * Its repositories, where it has more than one: each has a `start` of its own, only until its agent
	 * has started. A session has them only on a connector that knows of them (REPOS_CONNECTOR).
	 */
	repos: Schema.optionalKey(Schema.Array(MachineRepo).check(Schema.isMaxLength(REPOS_MOST))),
	/** It was made from a turn of another, only until its agent has started; left out for any other. */
	fork: Schema.optionalKey(MachineFork),
	/** It goes on from another, only until its agent has started; left out for any other. */
	goesOn: Schema.optionalKey(MachineGoesOn),
	/**
	 * The conversation its person had with its agent on this machine before, by the agent's own name for
	 * it: it opens that one. Said for as long as the session is there; left out for any other.
	 */
	conversation: Schema.optionalKey(ConversationId),
	/**
	 * It works in the folder kept for its project as that is, with no worktree of its own: where a
	 * conversation from before was had, and where one goes on from that. Left out for any other.
	 */
	inPlace: Schema.optionalKey(Schema.Literal(true)),
	/**
	 * The files its person gave with its first words, only until its terminal has started: the machine
	 * fetches each (`file`). Left out when there are none, and by a kira built before them.
	 */
	files: Schema.optionalKey(Schema.Array(MachineFile)),
	/**
	 * What kira read of what its first words name (Attached.ts), only until its terminal has started:
	 * the agent is told it with them. Left out when they name nothing, and by a kira built before it.
	 */
	attached: Schema.optionalKey(AttachedItems),
	/**
	 * Its person gave it kira's tools: the machine asks for its key (`key`) before its agent starts.
	 * Left out when they did not, and by a kira built before them.
	 */
	tools: Schema.optionalKey(Schema.Literal(true)),
	/** Its person gave its agent a browser of this machine's. Left out when they did not. */
	browser: Schema.optionalKey(Schema.Literal(true)),
	/**
	 * Another session started it: how its agent is to work before it is asked anything, or not run at all.
	 * Only until its agent has started; left out for any other.
	 */
	begins: Schema.optionalKey(AgentBegins),
	/** Its project's tool servers, each given to its agent only once this machine's owner allowed it here. Left out for none. */
	servers: Schema.optionalKey(Schema.Array(MachineServer)),
	/**
	 * It is a conversation with this bot, and no coding session: it works in the bot's own folder, with
	 * no worktree. Only on a machine that has said it `RUNS_BOTS`; left out for a coding session.
	 */
	bot: Schema.optionalKey(MachineBot),
})
export type MachineSession = typeof MachineSession.Type

const said = { error: Schema.String }

/** The machine's sign-in has ended, or the request named no machine. */
export class MachineSignedOut extends Schema.TaggedError<
	MachineSignedOut,
	{ readonly brand: unique symbol }
>()("MachineSignedOut", said, { httpApiStatus: 401 }) {}
/** Not this machine's to ask or to say. */
export class MachineNotAllowed extends Schema.TaggedError<
	MachineNotAllowed,
	{ readonly brand: unique symbol }
>()("MachineNotAllowed", said, { httpApiStatus: 403 }) {}
/** There is no such session, or no such machine any more. */
export class MachineNotFound extends Schema.TaggedError<
	MachineNotFound,
	{ readonly brand: unique symbol }
>()("MachineNotFound", said, { httpApiStatus: 404 }) {}
/** What was sent could not be taken as it is. */
export class MachineBadInput extends Schema.TaggedError<
	MachineBadInput,
	{ readonly brand: unique symbol }
>()("MachineBadInput", said, { httpApiStatus: 400 }) {}
/** It does not fit how things stand: the session already has another terminal, say. */
export class MachineConflict extends Schema.TaggedError<
	MachineConflict,
	{ readonly brand: unique symbol }
>()("MachineConflict", said, { httpApiStatus: 409 }) {}

/** Its connector is older than this kira takes: the answer says how to update it. */
export class MachineTooOld extends Schema.TaggedError<
	MachineTooOld,
	{ readonly brand: unique symbol }
>()("MachineTooOld", said, { httpApiStatus: 426 }) {}

/** Every way kira refuses a machine, each with the status it has always had. */
export const MachineRefused = [
	MachineSignedOut,
	MachineNotAllowed,
	MachineNotFound,
	MachineBadInput,
	MachineConflict,
	MachineTooOld,
] as const
export type MachineRefused = InstanceType<(typeof MachineRefused)[number]>

/** The machine a call is from and the person it is for, once kira has checked both, and when. */
export class CallingMachine extends Context.Service<
	CallingMachine,
	{ readonly machine: string; readonly owner: string; readonly at: number }
>()("@kira/wire/MachineApi/CallingMachine") {}

/**
 * Admits the calling machine: it is still the one its sign-in was for, and
 * its person is still a member. Every call goes through it.
 */
export class Admitted extends HttpApiMiddleware.Service<
	Admitted,
	{ provides: CallingMachine; requires: never }
>()("kira/MachineApi/Admitted", { error: MachineRefused }) {}

export const MACHINE_BODY_MOST = 4_000_000
export const MACHINE_EVENTS_MOST = 500

class MachineCalls extends HttpApiGroup.make("machine")
	.add(
		/** The live sessions on this machine: the terminals it is to start, and the ones it may show. */
		HttpApiEndpoint.get("sessions", "/sessions", {
			success: Schema.Struct({
				/** This machine's own id in kira; left out by a kira built before it was said. */
				machine: Schema.optionalKey(Schema.String),
				sessions: Schema.Array(MachineSession),
				/**
				 * The archived sessions that still have a worktree here, for the machine to put away. Named
				 * one by one: that a session is not among the live ones is never read as archived. A kira
				 * built before this says nothing.
				 */
				archived: Schema.optionalKey(Schema.Array(Schema.String)),
				/** The projects of sessions here that set either; left out by a kira built before they could. */
				archiving: Schema.optionalKey(Schema.Array(MachineArchiving)),
				/** Every live project with tool servers, whether or not a session of it is here; left out by an older kira. */
				servers: Schema.optionalKey(Schema.Array(MachineProjectServers)),
				/** Every program its owner gave a bot of theirs that runs here; left out by an older kira. */
				programs: Schema.optionalKey(Schema.Array(MachineOwnProgram)),
			}),
		}),
		/** The live projects with this name, any case: how a machine learns the id of one its person named. */
		HttpApiEndpoint.get("projects", "/projects", {
			query: { name: Schema.optional(Schema.String) },
			success: Schema.Struct({ projects: Schema.Array(MachineProject) }),
		}),
		/**
		 * The bytes of one file its person gave a session of this machine's before it began, until it has
		 * started. 404 when it is not kept any more.
		 */
		HttpApiEndpoint.get("file", "/file", {
			query: { session: Schema.String, file: Schema.String },
			success: Schema.Uint8Array.pipe(HttpApiSchema.asUint8Array()),
			error: MachineRefused,
		}),
		/** The machine started a session's terminal: one terminal, never another. */
		HttpApiEndpoint.post("placed", "/placed", {
			payload: Schema.Struct({ session: Schema.String, terminal: TerminalAddress }),
			success: Schema.Struct({ terminal: Schema.NullOr(Schema.String) }),
			error: MachineRefused,
		}),
		/**
		 * How a session's coding agent stands; with "ended" before there is a
		 * terminal, why it could not start (a machine that says none means "other").
		 */
		HttpApiEndpoint.post("told", "/told", {
			payload: Schema.Struct({
				session: Schema.String,
				state: SessionState,
				why: Schema.optional(StartFailed),
				/**
				 * What the standing alone does not say. A machine built before it says none, and a
				 * kira built before it leaves it unread.
				 */
				detail: Schema.optional(StandingDetail),
				/**
				 * Another program runs in its terminal than the one last told of, or the machine can't say
				 * that it is the same. What waits for the agent before it is its owner's to send.
				 */
				restarted: Schema.optional(Schema.Literal(true)),
			}),
			success: Schema.Struct({ state: Schema.NullOr(SessionState) }),
			error: MachineRefused,
		}),
		/**
		 * How far making a session's worktree ready is. A call of its own, so a machine built before it
		 * says nothing, and a kira built before it answers 404 to one that does.
		 */
		/**
		 * A key to kira's door for a session its person gave kira's tools, made now: the one it held before
		 * opens nothing. Only for a session of this machine's that has not ended. A kira built before it
		 * answers 404.
		 */
		HttpApiEndpoint.post("key", "/key", {
			payload: Schema.Struct({ session: Schema.String }),
			success: Schema.Struct({ key: Schema.String }),
			error: MachineRefused,
		}),
		HttpApiEndpoint.post("setup", "/setup", {
			payload: Schema.Struct({ session: Schema.String, state: SetupState }),
			success: Schema.Struct({ session: Schema.String }),
			error: MachineRefused,
		}),
		/**
		 * Where on the machine a session works: the folder, a worktree and branch of its own,
		 * or that its empty worktree was removed. A call of its own, so a machine built before
		 * it says nothing, and a kira built before it answers 404 to one that does.
		 */
		HttpApiEndpoint.post("housed", "/housed", {
			payload: Schema.Struct({ session: Schema.String, place: SessionPlace }),
			success: Schema.Struct({ place: Schema.NullOr(SessionPlace) }),
			error: MachineRefused,
		}),
		/**
		 * What a session's agent lets its person choose, as it began and after each change. A call of its
		 * own for the reason `housed` is: a machine built before it says nothing, and a kira built
		 * before it answers 404.
		 */
		HttpApiEndpoint.post("offers", "/offers", {
			payload: Schema.Struct({ session: Schema.String, options: AgentOptions }),
			success: Schema.Struct({ session: Schema.String }),
			error: MachineRefused,
		}),
		/**
		 * What a session's work changed in its worktree: its files against where its branch
		 * began, names and line counts only. A call of its own for the reason `housed` is: a
		 * machine built before it says nothing, and a kira built before it answers 404.
		 */
		HttpApiEndpoint.post("worked", "/worked", {
			payload: Schema.Struct({ session: Schema.String, work: SessionWork }),
			success: Schema.Struct({ files: Schema.Int }),
			error: MachineRefused,
		}),
		/**
		 * What a session's terminal showed: the end of its screen and history, as text, at most
		 * SHOWN_MOST bytes. Kept in the workspace's bucket so its page can show it once the
		 * terminal is gone; the latest replaces the one before. A call of its own for the reason
		 * `housed` is: a machine built before it sends nothing, and a kira built before it
		 * answers 404.
		 */
		HttpApiEndpoint.post("shown", "/shown", {
			payload: Schema.Struct({
				session: Schema.String,
				// its bytes are counted again where it is kept
				text: Schema.String.check(Schema.isMaxLength(SHOWN_MOST)),
			}),
			success: Schema.Struct({ size: Schema.Int }),
			error: MachineRefused,
		}),
		/** How a session's run of its project's run script stands. Said only of the one kira named. */
		HttpApiEndpoint.post("run", "/run", {
			payload: Schema.Struct({ session: Schema.String, id: Schema.String, state: RunState }),
			success: Schema.Struct({}),
			error: MachineRefused,
		}),
		/**
		 * What an agent that is not in a terminal said in a session: feed events, the very words a
		 * hosted session's feed carries (board/CodeFeed). Said in batches by the machine that runs
		 * it; each event takes the next place, and a batch said twice is read as nothing.
		 */
		HttpApiEndpoint.post("said", "/said", {
			payload: Schema.Struct({
				session: Schema.String,
				events: Schema.Array(CodeEvent).check(Schema.isMaxLength(MACHINE_EVENTS_MOST)),
			}),
			success: Schema.Struct({}),
			error: MachineRefused,
		}),
		/**
		 * A reply being written, before it is done: for the live page only, never stored. The
		 * finished words arrive through `said` and replace it.
		 */
		HttpApiEndpoint.post("preview", "/preview", {
			payload: Schema.Struct({
				session: Schema.String,
				id: Schema.String,
				text: Schema.String.check(Schema.isMaxLength(20_000)),
			}),
			success: Schema.Struct({}),
			error: MachineRefused,
		}),
		HttpApiEndpoint.post("previewClear", "/preview/clear", {
			payload: Schema.Struct({ session: Schema.String, id: Schema.String }),
			success: Schema.Struct({}),
			error: MachineRefused,
		}),
	)
	.middleware(Admitted)
	.prefix("/machine") {}

/** Everything a machine asks kira over HTTP. Its line is a WebSocket beside this (see Machine.ts). */
export class MachineApi extends HttpApi.make("kira-machine").add(MachineCalls) {}
