import * as Schema from "effect/Schema"
import * as Effect from "effect/Effect"
import { MachineTool, NamedTool } from "./MachineWords.ts"
import { SetupScript } from "./SetupWords.ts"
import { Repo } from "./RepoAddress.ts"

/**
 * How a machine is set up: the folder each project's sessions start in, and the model each coding
 * tool starts on. The machine keeps both in files of its own. Its owner reads and changes them from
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

/**
 * A model's name as its tool takes it. It goes to the tool as an argument, so it never begins with
 * "-": a name can't be one of the tool's options.
 */
export const ModelName = Schema.String.check(
	Schema.isPattern(/^[A-Za-z0-9][A-Za-z0-9._:@/[\]-]{0,99}$/u),
)

/**
 * The command line that starts a tool of its owner's own, run by the shell in the session's worktree:
 * one line, no control characters. The session's first words are in its environment as KIRA_PROMPT.
 */
export const CommandLine = Schema.String.check(
	Schema.isMinLength(1),
	Schema.isMaxLength(500),
	Schema.isPattern(/^[^\p{Cc}\s][^\p{Cc}]*$/u),
)
export type CommandLine = typeof CommandLine.Type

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

export const ArrangedTool = Schema.Struct({
	tool: MachineTool,
	/** its program is on the machine */
	installed: Schema.Boolean,
	/** the model its owner set; null for none */
	model: Schema.NullOr(Schema.String),
	/** the model the connector was started with, used while none is set; null leaves it to the tool */
	usual: Schema.NullOr(Schema.String),
	/** for "other": the command line its owner set; null for none, and for every other tool. Null from a connector from before it. */
	command: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
})
export type ArrangedTool = typeof ArrangedTool.Type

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
})
export type MachineAgent = typeof MachineAgent.Type

export const Arrangement = Schema.Struct({
	/** where the sessions of every other project start */
	start: Schema.String,
	folders: Schema.Array(ArrangedFolder),
	/** repositories to pick from: the ones in use, and those right inside `start`. Paths, nothing in them */
	offered: Schema.Array(Schema.String).check(Schema.isMaxLength(OFFERED_MOST)),
	tools: Schema.Array(ArrangedTool),
	/** the agents this machine runs, each its own command (an agent session that is not a terminal) */
	agents: Schema.Array(MachineAgent).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
})
export type Arrangement = typeof Arrangement.Type

export const WorktreeScripts = Schema.Struct({
	setup_script: Schema.optionalKey(SetupScript),
	archive_script: Schema.optionalKey(SetupScript),
}).check(Schema.makeFilter((s) => s.setup_script !== undefined || s.archive_script !== undefined))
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
	}),
})
export type ScriptReview = typeof ScriptReview.Type

/** One change to it, its owner's. Null takes the folder, or the model, away. */
export const ArrangeChange = Schema.Union([
	Schema.TaggedStruct("Defaults", {
		project: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200)),
		repo: Schema.optionalKey(Repo),
		confirm: Schema.optionalKey(ScriptReview),
	}),
	Schema.TaggedStruct("Folder", {
		project: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200)),
		path: Schema.NullOr(FolderPath),
		/** the project's repository: the folder must be a clone of it. Left out, any repository will do */
		repo: Schema.optionalKey(Repo),
	}),
	/** clone it where the machine keeps its folders, then it is the project's folder here */
	Schema.TaggedStruct("Clone", {
		project: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200)),
		repo: Repo,
	}),
	Schema.TaggedStruct("Model", { tool: NamedTool, model: Schema.NullOr(ModelName) }),
	Schema.TaggedStruct("Command", { command: Schema.NullOr(CommandLine) }),
	/** replace the agents list wholesale: add, remove and edit are all one write */
	Schema.TaggedStruct("Agents", {
		agents: Schema.Array(MachineAgent).check(Schema.isMaxLength(50)),
	}),
	/** try an agent's command here, and say what it is */
	Schema.TaggedStruct("TestAgent", { command: Schema.String.check(Schema.isMaxLength(400)) }),
])
export type ArrangeChange = typeof ArrangeChange.Type

/** What reading or changing it came to: how it stands now, or why nothing was changed. */
export const Arranged = Schema.Union([
	Schema.TaggedStruct("Defaults", { source: Schema.NullOr(ScriptSource) }),
	Schema.TaggedStruct("Stands", { arrangement: Arrangement }),
	/** what testing an agent's command learned: the app words it */
	Schema.TaggedStruct("Probe", { result: ProbeResult }),
	/** `not_kept`: the machine's own file could not be read or written */
	Schema.TaggedStruct("Refused", { why: Schema.Union([FolderFault, Schema.Literal("not_kept")]) }),
])
export type Arranged = typeof Arranged.Type
