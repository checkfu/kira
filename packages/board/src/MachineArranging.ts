import * as Schema from "effect/Schema"
import * as Effect from "effect/Effect"
import { SetupScript } from "./SetupWords.ts"
import { MachineServer, OwnProgram, ServerTried } from "./ToolServers.ts"
import { Repo } from "./RepoAddress.ts"
import { RefName } from "./SessionBase.ts"

/**
 * How a machine is set up: the folder each project's sessions start in, and the agents it runs.
 * The machine keeps both in files of its own. Its owner reads and changes them from
 * kira, and kira passes the words on and keeps none of them.
 *
 * Schemas only, as MachineWords is, so the connector takes them without taking the board.
 */

/** A folder on the machine: from its root, or from its owner's home with "~/". */
export const FolderPath = Schema.String.check(
	Schema.isMaxLength(1024),
	// no control characters: it is shown, and kept in a file a person reads
	Schema.isPattern(/^(?:\/|~$|~\/)[^\p{Cc}]*$/u),
)

/** The command that starts an agent: one line, no control characters. */
export const CommandLine = Schema.String.check(
	Schema.isMinLength(1),
	Schema.isMaxLength(500),
	Schema.isPattern(/^[^\p{Cc}\s][^\p{Cc}]*$/u),
)

/**
 * Why a folder can't be used: it is not there (or is no folder), it is in no git repository, it is
 * a repository of another project (`other_repo`), a clone could not read the repository
 * (`no_access`: private, or no such address), or a clone failed another way.
 */
export const FolderFault = Schema.Literals([
	"missing",
	"no_repository",
	"clone_failed",
	"no_access",
	"other_repo",
])
export type FolderFault = typeof FolderFault.Type

/** The folder kept for one project, and what is wrong with it now, if anything is. */
export const ArrangedFolder = Schema.Struct({
	project: Schema.Struct({ id: Schema.String, title: Schema.String }),
	path: Schema.String,
	fault: Schema.NullOr(FolderFault),
})
export type ArrangedFolder = typeof ArrangedFolder.Type

/** A bot's id, which names its folder on a machine: nothing that could be a path is one. */
export const MachineBotId = Schema.String.check(Schema.isPattern(/^agent_[0-9a-f]{32}$/u))

/** The folder a bot worked in on a machine, there until its person deletes it. */
export const BotFolder = Schema.Struct({
	bot: MachineBotId,
	path: Schema.String,
	/** the bot's name, and whether it is still set to run there: kira's to add, the machine says neither */
	name: Schema.optionalKey(Schema.String),
	here: Schema.optionalKey(Schema.Literal(true)),
})
export type BotFolder = typeof BotFolder.Type
/** The most bots' folders a machine lists. */
export const BOT_FOLDERS_MOST = 200

/** What a probe of an agent's start command learned: the app words each case for its person. */
export const ProbeResult = Schema.Union([
	Schema.TaggedStruct("Works", {
		name: Schema.NullOr(Schema.String),
		version: Schema.NullOr(Schema.String),
		authMethods: Schema.Array(Schema.String),
		loadSession: Schema.Boolean,
	}),
	Schema.TaggedStruct("NotInstalled", { detail: Schema.String }),
	Schema.TaggedStruct("NotAcp", { detail: Schema.String }),
	Schema.TaggedStruct("NoAnswer", { detail: Schema.String }),
	Schema.TaggedStruct("SignInFirst", { detail: Schema.String }),
])
export type ProbeResult = typeof ProbeResult.Type

/** The most repositories a machine offers to pick from. */
export const OFFERED_MOST = 100

/**
 * One agent a machine runs, as its machine keeps it: an id, the name its person gave it, and the
 * command that starts it speaking the protocol. The command never leaves the machine except to
 * come back to its own owner.
 */
export const MachineAgent = Schema.Struct({
	id: Schema.String,
	name: Schema.String,
	command: Schema.String,
	/**
	 * The names of what its owner set for it at the machine, such as the folder its account is kept in.
	 * What they are set to stays there: kira is never told, and can set none. Left out where it has none.
	 */
	variables: Schema.optionalKey(Schema.Array(Schema.String)),
})
export type MachineAgent = typeof MachineAgent.Type

/** One limit of the plan an agent runs on, as the agent says it: how much is used, and when it begins again. */
export const PlanLimit = Schema.Struct({
	name: Schema.String.check(Schema.isMaxLength(100)),
	/** of what the plan allows; null where the agent does not say */
	percent: Schema.NullOr(Schema.Finite),
	resets: Schema.NullOr(Schema.Int),
	reached: Schema.Boolean,
})
export type PlanLimit = typeof PlanLimit.Type

/** Why a coding tool runs no bot: a bot reads words others wrote, so nothing it does there goes unasked. */
export const noBotOn = (tool: string): string =>
	`${tool} can't run a bot: the coding tool has to ask you before each command, and only Claude Code is known to.`

export const Arrangement = Schema.Struct({
	/** where the sessions of every other project start */
	start: Schema.String,
	folders: Schema.Array(ArrangedFolder),
	/** repositories to pick from: the ones in use, and those right inside `start`. Paths, nothing in them */
	offered: Schema.Array(Schema.String).check(Schema.isMaxLength(OFFERED_MOST)),
	/** nothing: a kira from before this was emptied can't read the setup without it */
	tools: Schema.Array(Schema.Unknown).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
	/** the agents this machine runs, each its own command (an agent session that is not a terminal) */
	agents: Schema.Array(MachineAgent).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
	/** by agent, the limits of its plan as a session of it here last read them. None for one that says none */
	plans: Schema.Record(Schema.String, Schema.Array(PlanLimit).check(Schema.isMaxLength(20))).pipe(
		Schema.withDecodingDefaultKey(Effect.succeed({})),
	),
	/** by id, the agents here that can run a bot: known to have a way of working that asks before each command */
	forBots: Schema.optionalKey(Schema.Array(Schema.String).check(Schema.isMaxLength(50))),
	/** the folders of bots there are; left out by a connector that can't delete one */
	botFolders: Schema.optionalKey(
		Schema.Array(BotFolder).check(Schema.isMaxLength(BOT_FOLDERS_MOST)),
	),
	/** a session here can be given a browser: one is installed, and the machine's owner allowed it there */
	browser: Schema.optionalKey(Schema.Literal(true)),
})
export type Arrangement = typeof Arrangement.Type

export const WorktreeScripts = Schema.Struct({
	setup_script: Schema.optionalKey(SetupScript),
	archive_script: Schema.optionalKey(SetupScript),
	run_script: Schema.optionalKey(SetupScript),
}).check(
	Schema.makeFilter(
		(s) =>
			s.setup_script !== undefined || s.archive_script !== undefined || s.run_script !== undefined,
	),
)
export const ScriptSource = Schema.Struct({
	folder: FolderPath,
	revision: Schema.String.check(Schema.isPattern(/^[a-f0-9]{40}(?:[a-f0-9]{24})?$/u)),
	scripts: WorktreeScripts,
})
export const ScriptReview = Schema.Struct({
	source: ScriptSource,
	before: Schema.Struct({
		setup_script: Schema.NullOr(SetupScript),
		archive_script: Schema.NullOr(SetupScript),
		/** a page from before it could be imported says none */
		run_script: Schema.NullOr(SetupScript).pipe(
			Schema.withDecodingDefaultKey(Effect.succeed(null)),
		),
	}),
})
export type ScriptReview = typeof ScriptReview.Type

/** One change to it, its owner's. Null takes the folder away. */
export const ArrangeChange = Schema.Union([
	Schema.TaggedStruct("Defaults", {
		project: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200)),
		repo: Schema.optionalKey(Repo),
		confirm: Schema.optionalKey(ScriptReview),
	}),
	/**
	 * the folder of a project's repository; one beside its first is kept under that repository's own
	 * address, given as `project`, whichever projects have it
	 */
	Schema.TaggedStruct("Folder", {
		project: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200)),
		path: Schema.NullOr(FolderPath),
		/** the project's repository: the folder must be a clone of it. Left out, any repository will do */
		repo: Schema.optionalKey(Repo),
	}),
	/** clone it where the machine keeps its folders, then it is the folder here of what `project` names */
	Schema.TaggedStruct("Clone", {
		project: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200)),
		repo: Repo,
	}),
	/** replace the agents list wholesale: add, remove and edit are all one write. Each keeps what is set for it there */
	Schema.TaggedStruct("Agents", {
		agents: Schema.Array(MachineAgent).check(Schema.isMaxLength(50)),
	}),
	/** try an agent's command here, and say what it is */
	Schema.TaggedStruct("TestAgent", {
		command: Schema.String.check(Schema.isMaxLength(400)),
		/** which of its agents, to try it with what is set for that one; an older connector knows only the command */
		agent: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(200))),
	}),
	/** try a project's tool server here, once its owner allowed it, and list its tools; only for a machine that `takes_servers` */
	Schema.TaggedStruct("TestServer", {
		project: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200)),
		server: MachineServer,
	}),
	/** the same for a program its owner gave a bot of theirs; only for a machine that `runs_programs` */
	Schema.TaggedStruct("TestProgram", OwnProgram.fields),
	/** delete a bot's folder there and all that is in it; only for a machine that lists it in `botFolders` */
	Schema.TaggedStruct("DeleteBotFolder", { bot: MachineBotId }),
])
export type ArrangeChange = typeof ArrangeChange.Type

/** What reading or changing it came to: how it stands now, or why nothing was changed. */
export const Arranged = Schema.Union([
	Schema.TaggedStruct("Defaults", { source: Schema.NullOr(ScriptSource) }),
	Schema.TaggedStruct("Stands", { arrangement: Arrangement }),
	/** what testing an agent's command learned: the app words it */
	Schema.TaggedStruct("Probe", { result: ProbeResult }),
	Schema.TaggedStruct("Tried", { result: ServerTried }),
	/**
	 * `not_kept`: the machine's own file could not be read or written. `bot_here`: the bot whose folder
	 * was to be deleted runs there. `not_deleted`: some of that folder is still there
	 */
	Schema.TaggedStruct("Refused", {
		why: Schema.Union([FolderFault, Schema.Literals(["not_kept", "bot_here", "not_deleted"])]),
	}),
])
export type Arranged = typeof Arranged.Type

/** The most branches a machine lists to start from: the ones last committed to. */
export const BRANCHES_MOST = 200

/** The branches a session of a project can start from on a machine, as its clone there has them. */
export const StartBranches = Schema.Union([
	/** the project has no folder there yet, or one that won't do */
	Schema.TaggedStruct("NoFolder", {}),
	Schema.TaggedStruct("Listed", {
		/** last committed to first */
		branches: Schema.Array(
			Schema.Struct({
				name: RefName,
				/** when it was last committed to */
				at: Schema.Int,
				/** it is on this machine alone, and not on origin */
				here: Schema.Boolean,
			}),
		).check(Schema.isMaxLength(BRANCHES_MOST)),
		/** origin was asked just now; false where it did not answer, and these are as last heard */
		fresh: Schema.Boolean,
	}),
])
export type StartBranches = typeof StartBranches.Type
