import * as Effect from "effect/Effect"
import * as Schema from "effect/Schema"

/**
 * The words a machine and kira say to each other about a session: the
 * board's own, and what the wire's declaration of a machine's calls is
 * written in.
 *
 * This file is schemas only and imports nothing but the schema library, so
 * the wire (and through it the connector) takes the words without taking
 * the board.
 */

/**
 * What runs a session on a machine, on its person's own sign-in there: "acp", one of the machine's
 * agents. The rest are what sessions from before agents were run by, and are still read.
 */
export const MachineTool = Schema.Literals(["claude-code", "codex", "acp", "other"])
export type MachineTool = typeof MachineTool.Type

/**
 * How a session's coding agent stands in its terminal, as its machine says:
 * at work, waiting on its person (a question, a permission), idle at its
 * prompt, or ended with its terminal.
 */
export const SessionState = Schema.Literals(["working", "waiting", "idle", "ended"])
export type SessionState = typeof SessionState.Type

/**
 * How a terminal a session has besides its agent's stands: as an agent's does (a shell is always
 * idle), or that it could not be started.
 */
export const ExtraState = Schema.Literals([...SessionState.literals, "failed"])
export type ExtraState = typeof ExtraState.Type

/** The most of what an agent asks that leaves its machine, in characters. */
export const ASKED_MOST = 300

/**
 * What a standing alone does not say, where the program in the terminal says it:
 *
 * - beside `waiting`: what it waits for. `permission`, to do something it may not do unasked;
 *   `question`, an answer; `sign_in`, its person signing in to it; `answer`, it did not say what.
 * - beside `idle`: `done`, it finished its turn; `error`, it stopped on one; `unknown`, it runs
 *   and says nothing of how it stands.
 *
 * `since` is when it came to stand so, as its machine's clock had it; null when not said.
 * `message` is what it asks, in its own words, and may quote a command or a path from its
 * person's computer: only that person is ever answered it (see CodeSessions.ts).
 */
export const StandingDetail = Schema.Struct({
	kind: Schema.Literals([
		"permission",
		"question",
		"sign_in",
		"answer",
		"done",
		"error",
		"unknown",
	]),
	since: Schema.NullOr(Schema.Int),
	message: Schema.NullOr(Schema.String.check(Schema.isMaxLength(ASKED_MOST))),
})
export type StandingDetail = typeof StandingDetail.Type

/** The standing each detail is said beside. */
const BESIDE = {
	permission: "waiting",
	question: "waiting",
	sign_in: "waiting",
	answer: "waiting",
	done: "idle",
	error: "idle",
	unknown: "idle",
} as const satisfies Readonly<Record<StandingDetail["kind"], SessionState>>

/** Whether a detail can be said beside a standing. */
export const saidBeside = (state: SessionState, detail: StandingDetail): boolean =>
	BESIDE[detail.kind] === state

/**
 * Why a machine could not start a session: its coding tool is not there, the
 * folder it was to start in is not there, or something else. One word the
 * machine picks; nothing it printed is sent.
 */
export const StartFailed = Schema.Literals([
	"tool_missing",
	"folder_missing",
	"other",
	"machine_too_old",
])
export type StartFailed = typeof StartFailed.Type

/** The terminal a session runs in, as its machine names it: "t7". */
export const TerminalAddress = Schema.String.check(Schema.isPattern(/^[a-z0-9._-]{1,64}$/u))

const PlacePath = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(1024))
const PlaceBranch = Schema.String.check(Schema.isPattern(/^[A-Za-z0-9._/-]{1,200}$/u))

/** A word of StayWords.ts. Any such word is taken: a newer machine may say one not known here. */
const Came = Schema.String.check(Schema.isPattern(/^[a-z_]{1,40}$/u))

/**
 * Why a worktree did not begin where its session was asked to, as a word the page says in plain
 * words: a word of a newer machine's is still taken, and said as a start that was not as asked. The
 * name is the branch, or the pull request's number, that was asked for; left out where it was
 * refused as no name, so what was refused is never said back.
 */
const FellBack = Schema.Struct({
	why: Schema.String.check(Schema.isPattern(/^[a-z_]{1,40}$/u)),
	name: Schema.optionalKey(PlaceBranch),
})

/** The most repositories one session works in. */
export const REPOS_MOST = 8

/** One of a session's several repositories, by its folder in the session's: `api` for `api/src/a.ts`. */
const PlaceRepo = Schema.Struct({
	name: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200)),
	/** left out where its own worktree is gone */
	branch: Schema.optionalKey(PlaceBranch),
	folders: Schema.optionalKey(Schema.Array(PlacePath)),
	fellBack: Schema.optionalKey(FellBack),
	/** its work is saved, and its folder gone */
	saved: Schema.optionalKey(Schema.Literal(true)),
	stays: Schema.optionalKey(Came),
})

/**
 * Where on its machine a session works, as the machine says:
 *
 * - `Folder`: in the folder itself, shared with whatever else works there. The folder is not
 *   a git repository, or a worktree could not be made of it.
 * - `Worktree`: in a worktree of its own, on a branch of its own that began at `base`. Once
 *   the session has ended this means its work is kept there.
 * - `Cleared`: it ended having changed and committed nothing, so its worktree and branch
 *   were removed.
 */
export const SessionPlace = Schema.Union([
	Schema.TaggedStruct("Folder", { path: PlacePath }),
	Schema.TaggedStruct("Worktree", {
		path: PlacePath,
		branch: PlaceBranch,
		base: Schema.String.check(Schema.isPattern(/^[0-9a-f]{7,64}$/u)),
		/** how much its folder takes there, in bytes, once its session ended; left out until it was read */
		size: Schema.optionalKey(Schema.Int),
		/** the folders of its repository checked out in it; left out when all of it is */
		folders: Schema.optionalKey(Schema.Array(PlacePath)),
		/** why it stayed when its session was archived, or is not whole after it was restored */
		stays: Schema.optionalKey(Came),
		/** how its project's archive script went, where it has one */
		script: Schema.optionalKey(Came),
		/** said when it did not begin where it was asked to: left out when it did */
		fellBack: Schema.optionalKey(FellBack),
		/**
		 * each of its repositories, where it has several: `path` is then the folder they are in, and the
		 * branch and the commit it began at are the first one's
		 */
		repos: Schema.optionalKey(Schema.Array(PlaceRepo).check(Schema.isMaxLength(REPOS_MOST))),
	}),
	/** Its folder is gone: it was left as it was found, or all in it was saved when it was archived. */
	Schema.TaggedStruct("Cleared", {
		branch: PlaceBranch,
		/** its work is saved on its machine, and restoring the session brings it back */
		saved: Schema.optionalKey(Schema.Literal(true)),
		/** its branch was deleted there too, all of it being on the remote */
		dropped: Schema.optionalKey(Schema.Literal(true)),
		/** why its folder is still there, or could not be made again */
		stays: Schema.optionalKey(Came),
		/** how its project's archive script went, where it has one */
		script: Schema.optionalKey(Came),
	}),
])
export type SessionPlace = typeof SessionPlace.Type

const AgentWord = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200))

const Described = Schema.optionalKey(Schema.String.check(Schema.isMaxLength(500)))

/** One thing an agent lets its person set, with what it can be: its model, how hard it thinks. */
export const AgentOption = Schema.Struct({
	id: AgentWord,
	name: AgentWord,
	/** the two every agent means the same by; any other is known by its name alone */
	kind: Schema.Literals(["model", "effort", "other"]).pipe(
		Schema.catchDecoding(() => Effect.succeedSome("other" as const)),
	),
	current: AgentWord,
	choices: Schema.Array(
		Schema.Struct({ id: AgentWord, name: AgentWord, description: Described }),
	).check(Schema.isMaxLength(100)),
})
export type AgentOption = typeof AgentOption.Type

/** The most an agent is heard to let its person set. */
export const AGENT_OPTIONS_MOST = 20

/**
 * A command an agent takes in a message, typed as "/name": its own, its project's, or a skill it has.
 * `hint` is what may be written after it.
 */
export const AgentCommand = Schema.Struct({
	name: Schema.String.check(Schema.isPattern(/^[^\s/][^\s]{0,199}$/u)),
	description: Described,
	hint: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(200))),
})
export type AgentCommand = typeof AgentCommand.Type

/** The most commands an agent is heard to have. */
export const AGENT_COMMANDS_MOST = 100

/**
 * What an agent on a machine lets its person choose, as it said when its session began and after
 * each change. Its ways of working are its own, by its own names: how far it goes by itself is
 * its to say, and is never read as one of kira's.
 */
export const AgentOptions = Schema.Struct({
	/** null for an agent that has none to choose */
	modes: Schema.NullOr(
		Schema.Struct({
			current: AgentWord,
			offered: Schema.Array(
				Schema.Struct({
					id: AgentWord,
					name: AgentWord,
					description: Described,
				}),
			).check(Schema.isMaxLength(50)),
		}),
	),
	/** what else it lets its person set, in its own order; none from a connector built before this */
	options: Schema.Array(AgentOption)
		.check(Schema.isMaxLength(AGENT_OPTIONS_MOST))
		.pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
	/** the commands it takes, once it has said them; only its own person is answered them (Handlers.ts) */
	commands: Schema.Array(AgentCommand)
		.check(Schema.isMaxLength(AGENT_COMMANDS_MOST))
		.pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
})
export type AgentOptions = typeof AgentOptions.Type

/** How an agent is to work before it is asked anything: its mode, and what else it is set to, by its id. */
export const AgentBegins = Schema.Struct({
	mode: Schema.optionalKey(AgentWord),
	set: Schema.Record(Schema.String, AgentWord),
})
export type AgentBegins = typeof AgentBegins.Type

/** The most files a machine says a session changed; past it, it says how many it left out. */
export const WORK_FILES_MOST = 200

const WorkPath = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(1024))
const WorkCount = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 100_000_000 }))

/**
 * One file a session's work touched, against where its branch began:
 *
 * - `kind`: it is new, its text changed, it is gone, or it has a new name (`from` is the old).
 * - `lines`: how many lines were added and removed; null where lines were not counted: a
 *   binary file, one too large to read, or one whose name says it holds a secret.
 *
 * Names and counts only: what a file holds is not said here, and is never kept (see `FilePatch`).
 */
export const WorkFile = Schema.Struct({
	path: WorkPath,
	kind: Schema.Literals(["added", "changed", "removed", "renamed"]),
	from: Schema.optional(WorkPath),
	lines: Schema.NullOr(Schema.Struct({ added: WorkCount, removed: WorkCount })),
	/**
	 * which version of the file this is, where the host or the machine says: another each time it
	 * changed. A name to compare, never a part of what the file holds
	 */
	mark: Schema.optional(Schema.String),
})
export type WorkFile = typeof WorkFile.Type

/**
 * What a session's work changed in its worktree, as its machine last read it: its files
 * against where its branch began, committed or not, and the new ones git does not ignore.
 * `more` is how many files past WORK_FILES_MOST were left out.
 */
export const SessionWork = Schema.Struct({
	files: Schema.Array(WorkFile).check(Schema.isMaxLength(WORK_FILES_MOST)),
	more: WorkCount,
})
export type SessionWork = typeof SessionWork.Type

/**
 * What a person is told where the agents' host is an older release without the call kira makes:
 * said by the server for every such answer, so a page knows it by these words, and never shows
 * what it could not ask for as empty.
 */
export const OLDER_HOST =
	"The agent service here is an older release that can't do this. It works once the agent service is updated."

/**
 * One folder of a hosted session's workspace as its host last saved it, a page at a time: what is
 * in it by name, and where the next page is (null at the end). Names that look like secrets are
 * left out before it reaches anyone, and `hidden` says how many.
 */
export const FolderEntry = Schema.Struct({
	kind: Schema.Literals(["file", "folder", "link"]),
	name: Schema.String,
	path: Schema.String,
	/** bytes of a file; null for a folder */
	size: Schema.NullOr(Schema.Int),
})
export type FolderEntry = typeof FolderEntry.Type
export const FolderRead = Schema.Struct({
	entries: Schema.Array(FolderEntry),
	next: Schema.NullOr(Schema.String),
	hidden: Schema.Int,
	/** nothing is saved there: its machine never started, or the folder is gone */
	saved: Schema.Boolean,
})
export type FolderRead = typeof FolderRead.Type

/** The most of a file the host reads, in bytes: a larger one is said to be too large. */
export const FILE_READ_MOST = 1_048_576

/** Which text of a file it is: another each time what it holds changed. */
export const FileVersion = Schema.String.check(Schema.isPattern(/^[0-9a-f]{40,64}$/u))

/**
 * One file of a hosted session's workspace as last saved, to read: its text, or why there is none
 * (a secret by its name, binary, past the size the host reads, or gone).
 */
export const FileRead = Schema.Union([
	Schema.TaggedStruct("Text", {
		path: Schema.String,
		size: Schema.Int,
		text: Schema.String,
		/** said only where its person can change it from here: a save names the text it began from */
		version: Schema.optionalKey(FileVersion),
	}),
	Schema.TaggedStruct("Binary", { path: Schema.String, size: Schema.Int }),
	/** `most`: the bytes that are read where it is; FILE_READ_MOST where nothing is said */
	Schema.TaggedStruct("TooLarge", { path: Schema.String, most: Schema.optionalKey(Schema.Int) }),
	Schema.TaggedStruct("Hidden", { path: Schema.String }),
	Schema.TaggedStruct("Gone", { path: Schema.String }),
])
export type FileRead = typeof FileRead.Type

/**
 * What saving a file came to: it is written, and this is its version now; or it is not what its
 * person began from any more, so nothing was written, and this is what is there.
 */
export const FileSaved = Schema.Union([
	Schema.TaggedStruct("Saved", { version: FileVersion }),
	Schema.TaggedStruct("Changed", { read: FileRead }),
])
export type FileSaved = typeof FileSaved.Type

/** Lines of a hosted session's saved files that hold some text, in files whose names are not secrets. */
export const FilesFound = Schema.Struct({
	matches: Schema.Array(
		Schema.Struct({ path: Schema.String, line: Schema.Int, text: Schema.String }),
	),
	/** the search stopped before it read every file: a narrower folder searches the rest */
	truncated: Schema.Boolean,
})
export type FilesFound = typeof FilesFound.Type

/** The most of one file a machine sends of a session's worktree, in bytes. */
export const MACHINE_FILE_MOST = 204_800
/** The most of a folder a machine answers with at once. */
export const FOLDER_PAGE = 200
/** The most lines a search of a machine's worktree answers with. */
export const FILES_FOUND_MOST = 50

const AskedPath = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(2000))
/** What is searched for: one line of text, as it is written. */
const FilesQuery = Schema.String.check(
	Schema.isMinLength(1),
	Schema.isMaxLength(500),
	Schema.makeFilter((query) => !/[\n\r\0]/u.test(query)),
)

/** A file its person changed: its text, and the version of the one they began from. */
export const FileSave = Schema.Struct({
	path: AskedPath,
	was: FileVersion,
	text: Schema.String.check(Schema.isMaxLength(MACHINE_FILE_MOST)),
})
export type FileSave = typeof FileSave.Type

/**
 * What its owner asks of the files in a session's worktree on their machine, read or written there
 * and then. Paths are from the worktree's top: `/src/app.ts`.
 */
export const FilesWant = Schema.Union([
	Schema.TaggedStruct("Folder", { path: AskedPath, page: Schema.NullOr(Schema.String) }),
	Schema.TaggedStruct("File", { path: AskedPath }),
	Schema.TaggedStruct("Find", { query: FilesQuery }),
	/** sent only to a machine that has said it `writes_files` */
	Schema.TaggedStruct("Write", FileSave.fields),
])
export type FilesWant = typeof FilesWant.Type

/** What the machine answers, each to the want of its kind; or why not, in its words. */
export const FilesTold = Schema.Union([
	Schema.TaggedStruct("Folder", { read: FolderRead }),
	Schema.TaggedStruct("File", { read: FileRead }),
	Schema.TaggedStruct("Find", { found: FilesFound }),
	Schema.TaggedStruct("Write", { saved: FileSaved }),
	Schema.TaggedStruct("Not", { why: Schema.String.check(Schema.isMaxLength(300)) }),
])
export type FilesTold = typeof FilesTold.Type

/** The most shells a session may have open at once on its machine. */
export const SHELLS_MOST = 8
/** A shell's id, made by the page that opens it: asked for again, it is the same one. */
export const ShellId = Schema.String.check(Schema.isPattern(/^shell_[0-9a-z]{16,40}$/u))

/** One that is open. `number`: which one of its session it was, from 1, as its page calls it. */
const OpenShell = Schema.Struct({ id: ShellId, number: Schema.Int })
export type OpenShell = typeof OpenShell.Type

/** What a session's person asks of the shells in its folder. */
export const ShellsWant = Schema.Union([
	Schema.TaggedStruct("List", {}),
	Schema.TaggedStruct("Open", { shell: ShellId }),
	Schema.TaggedStruct("Close", { shell: ShellId }),
])
export type ShellsWant = typeof ShellsWant.Type

/**
 * What the machine answers: the session's shells as they are now, the oldest first; `Off` where its
 * owner has not allowed terminals from kira, which only they can, on the machine itself; or why not.
 */
export const ShellsTold = Schema.Union([
	Schema.TaggedStruct("Off", {}),
	Schema.TaggedStruct("Shells", {
		shells: Schema.Array(OpenShell).check(Schema.isMaxLength(SHELLS_MOST)),
	}),
	Schema.TaggedStruct("Not", { why: Schema.String.check(Schema.isMaxLength(300)) }),
])
export type ShellsTold = typeof ShellsTold.Type

/** The most that is kept of what a session's terminal showed, in bytes: its end, about a quarter of a megabyte. */
export const SHOWN_MOST = 262_144

/**
 * What is kept of what a session's terminal showed, as the board knows it: how many bytes,
 * and when its machine last sent them. The text itself is in the workspace's bucket.
 */
export const SessionShown = Schema.Struct({ size: Schema.Int, at: Schema.Int })
export type SessionShown = typeof SessionShown.Type

/**
 * A file whose name says it holds a secret. Of these not even how many lines changed is
 * said, a new one is never opened to count them, and its text is never read for anyone.
 * Capital letters do not matter: `.ENV` is `.env`.
 */
export const holdsSecret = (path: string): boolean =>
	/(^|\/)(\.env[^/]*|\.dev\.vars[^/]*|\.npmrc|\.netrc|[^/]*\.pem|[^/]*\.key|[^/]*\.p12|[^/]*\.pfx|id_rsa[^/]*|id_dsa[^/]*|id_ecdsa[^/]*|id_ed25519[^/]*)$/iu.test(
		path,
	)

export const TRACKED_MOST = 12
export const fileQuery = (query: string) =>
	query.trim().length >= 2 && query.length <= 96 && !/[\p{Cc}\\]/u.test(query)
export const trackedName = (path: string, query: string) =>
	path.length <= 1024 &&
	!/[\p{Cc}\\\uFFFD]/u.test(path) &&
	path.toLowerCase().includes(query.toLowerCase()) &&
	path
		.split("/")
		.every(
			(part) =>
				part !== "" &&
				part !== "." &&
				part !== ".." &&
				part.toLowerCase() !== ".git" &&
				!holdsSecret(part),
		)
export const TrackedNames = Schema.Array(Schema.String.check(Schema.isMaxLength(1024))).check(
	Schema.isMaxLength(TRACKED_MOST),
)

/** The most of one file's two texts, before and after together, that a machine sends: in characters. */
export const PATCH_MOST = 200 * 1024

const PatchWhy = Schema.String.check(Schema.isMaxLength(300))

/**
 * One changed file as its session's person asked to read it, answered by the machine then
 * and there: what it held where the session's branch began and what it holds now. Passed on
 * to that person's page and forgotten: kira keeps none of it.
 *
 * - `Shown`: its two texts. A new file's `before` is empty, a removed one's `after`.
 * - `TooLarge`: the two together are past PATCH_MOST.
 * - `Binary`: it is not text.
 * - `Hidden`: its name says it holds a secret, so it was not opened.
 * - `Failed`: the machine could not read it, and says why.
 */
export const FilePatch = Schema.Union([
	Schema.TaggedStruct("Shown", { before: Schema.String, after: Schema.String }),
	Schema.TaggedStruct("TooLarge", {}),
	Schema.TaggedStruct("Binary", {}),
	Schema.TaggedStruct("Hidden", { why: PatchWhy }),
	Schema.TaggedStruct("Failed", { why: PatchWhy }),
])
export type FilePatch = typeof FilePatch.Type

/** Why a file whose name says it holds a secret is not shown. */
export const SECRET_HIDDEN =
	"Its name says it holds a secret, so kira never reads it. Open it on its machine."

/** A terminal a session has besides its agent's, as its machine is told of it. */
export const ExtraTerminal = Schema.Struct({
	id: Schema.String,
	/** The coding tool it runs; null for the person's own shell. */
	tool: Schema.NullOr(MachineTool),
	/** Where it is on this machine; null while the machine is still to start it. */
	terminal: Schema.NullOr(Schema.String),
	/** How the machine last said it stands; null before it has said. */
	state: Schema.NullOr(ExtraState),
	/** The machine's owner asked for it to close. */
	closing: Schema.Boolean,
})
export type ExtraTerminal = typeof ExtraTerminal.Type
