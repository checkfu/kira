import { AttachedItem, AttachedItems } from "@kira/board/Attached"
import { KiraNote, sentWithBlock, withAttached } from "@kira/board/SentWith"
import { LEFT_BEHIND_MOST, LeftBehind } from "@kira/board/CodeSessions"
import { FolderActAsked, FolderActTold } from "@kira/board/FolderWords"
import { ArrangeChange, Arranged, StartBranches } from "@kira/board/MachineArranging"
import {
	TrackedNames,
	fileQuery,
	FilePatch,
	FilesTold,
	FilesWant,
	ShellId,
	ShellsTold,
	ShellsWant,
} from "@kira/board/MachineWords"
import { MachineConversations } from "@kira/board/MachineConversations"
import { PickTold, PickWant } from "@kira/board/PickWords"
import { RunLogTold, RunLogWant } from "@kira/board/RunWords"
import { Commit, MergeMethod } from "@kira/board/PullMerge"
import { Repo } from "@kira/board/RepoAddress"
import { RefName } from "@kira/board/SessionBase"
import { TurnTold, TurnWant } from "@kira/board/SessionTurns"
import * as Base64Url from "effect/encoding/Base64Url"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import * as SchemaTransformation from "effect/SchemaTransformation"

/** What a forget left behind on the machine, as the board names it: the connector says it with this. */
export type { LeftBehind }
export { LEFT_BEHIND_MOST }

/**
 * What passes between kira and a person's machine, and between kira and a
 * page showing a terminal.
 *
 * A machine holds one line to kira. Every terminal a page is showing is a
 * view on that line, named by a number kira makes up. Words about a view
 * are JSON text; a terminal's bytes are binary, the view's number first.
 * A page's line carries one view, so its bytes go bare.
 *
 * Nothing typed or shown in a terminal is kept by kira: it is passed on and
 * forgotten. The same holds for a changed file its session's person asks to
 * read: the machine answers on the line, and kira passes the answer on.
 */

/** The header that names the machine a request comes from. Only a gate sets it. */
export const MACHINE_HEADER = "x-kira-machine"

/**
 * The header on every call a connector makes, naming what it can do, comma by comma, as its hello
 * on the line does: the board learns from it that a machine runs agent sessions (ACP_SESSIONS), and which connector it runs (SAYS_VERSION).
 */
export const MACHINE_CAN_HEADER = "x-kira-machine-can"

/** The header that carries what the machine called itself when it signed in, URI-encoded. */
export const MACHINE_NAME_HEADER = "x-kira-machine-name"

/** The code kira closes a machine's line with as a newer one takes its place: a machine has one. */
export const LINE_REPLACED = 4001

/** The WebSocket subprotocol a machine's line speaks. Its token follows it in the same header. */
export const MACHINE_PROTOCOL = "kira-machine"

/**
 * A machine's token as a subprotocol: a WebSocket cannot carry a header
 * from every runtime, and a subprotocol's letters are few, so the token is
 * spelled in them.
 */
export const tokenProtocol = (token: string) =>
	`token.${btoa(token).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "")}`

/** The letters a header can carry: none that ends a line, and none that is not seen. */
const HEADER_TEXT = /^[\u0021-\u007E\u00A1-\u00FF]+$/u

/**
 * The token a subprotocol spells, if it spells one. Anyone may send one, so letters that spell
 * nothing, or nothing a header could carry, are no token and never an error.
 */
export const protocolToken = (protocol: string): string | undefined => {
	if (!protocol.startsWith("token.")) {
		return undefined
	}
	const read = Base64Url.decode(protocol.slice("token.".length))
	if (Result.isFailure(read)) {
		return undefined
	}
	// a byte is a letter, as `btoa` spelled them
	const token = Array.from(read.success, (byte) => String.fromCharCode(byte)).join("")
	return HEADER_TEXT.test(token) ? token : undefined
}

const Cells = Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 1000 }))

/** A terminal's size, in character cells. */
export const Size = Schema.Struct({ cols: Cells, rows: Cells })
export type Size = typeof Size.Type

/** A count of a shell's bytes. */
const Bytes = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 0xff_ff_ff_ff }))
const View = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 0xff_ff_ff_ff }))
/** The number kira gives one question to a machine, so its answer is known for it. */
const Ask = Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: 0xff_ff_ff_ff }))

/** The most that is read of why a terminal's view is over, in characters. */
export const REASON_MOST = 2000
/**
 * Why a terminal's view is over, in words from a machine that may be older than this limit. A longer
 * one is cut as it is read and never refused: the page would not hear that its terminal ended.
 */
const Reason = Schema.String.pipe(
	Schema.decodeTo(
		Schema.String.check(Schema.isMaxLength(REASON_MOST)),
		SchemaTransformation.transform({
			decode: (said: string) => said.slice(0, REASON_MOST),
			encode: (said) => said,
		}),
	),
)

/** The most one message to an agent may hold, in characters. */
export const SAID_MOST = 100_000

export const FOLLOW_UP_PICTURES = "follow_up_pictures_v1"
/** The most pictures one message to an agent may have. */
export const SAID_PICTURES_MOST = 8

/** The most a message's pictures may hold together, in base64: what an agent's host takes. */
export const SAID_PICTURE_MOST = 1_400_000

/** A picture sent to an agent: what kind of file it is, and its bytes in base64. */
export const SaidPicture = Schema.Struct({
	kind: Schema.Literals(["png", "jpg", "gif", "webp"]),
	data: Schema.String.check(Schema.isMaxLength(SAID_PICTURE_MOST)),
})
export type SaidPicture = typeof SaidPicture.Type

/** Which pull request to merge, how, and the commit its owner was shown: at another it is refused. */
export const MergeWords = Schema.Struct({
	/** owner/name */
	repo: Schema.String.check(Schema.isPattern(/^[\w.-]{1,100}\/[\w.-]{1,100}$/u)),
	number: Schema.Int.check(Schema.isGreaterThan(0)),
	method: MergeMethod,
	head: Commit,
	/** once the checks its branch requires pass: sent only to a machine that has said it `merges_later` */
	later: Schema.optionalKey(Schema.Literal(true)),
})
export type MergeWords = typeof MergeWords.Type

/**
 * What a machine sends now and then to find out whether its line still carries anything, and the
 * answer. kira's runtime answers it by these exact characters while the machine's object sleeps, so
 * neither is among the words below, and a kira from before them says nothing to it.
 */
export const MACHINE_PING = "kira-ping"
export const MACHINE_PONG = "kira-pong"

export const REVIEWS = "reviews_v1"
export const ReviewKey = Schema.String.check(Schema.isPattern(/^[0-9a-f]{64}$/u))
export const BranchReview = Schema.TaggedStruct("Reviewed", {
	snapshot: ReviewKey,
	branch: Schema.String,
	head: Schema.String,
	base: Schema.String,
	target: Schema.NullOr(Schema.String),
	remote: Schema.NullOr(Schema.String),
	commits: Schema.Array(Schema.String).check(Schema.isMaxLength(100)),
	more: Schema.Int,
	files: Schema.Array(
		Schema.Struct({
			side: Schema.Literals(["Committed", "Staged", "Unstaged", "Untracked"]),
			path: Schema.String,
			from: Schema.optionalKey(Schema.String),
			kind: Schema.String,
			patch: Schema.NullOr(Schema.String.check(Schema.isMaxLength(32_000))),
			omitted: Schema.NullOr(Schema.String),
		}),
	).check(Schema.isMaxLength(100)),
})
export type BranchReview = typeof BranchReview.Type
export const canCommitFile = (review: BranchReview, path: string) => {
	const versions = review.files.filter(
		(file) => file.side !== "Committed" && (file.path === path || file.from === path),
	)
	const [file] = versions
	return (
		versions.length === 1 &&
		file !== undefined &&
		file.from === undefined &&
		file.patch !== null &&
		file.patch.length > 0 &&
		!file.patch.includes("160000 ") &&
		!file.patch.includes("120000 ")
	)
}
export { fileQuery, trackedName, TRACKED_MOST } from "@kira/board/MachineWords"
export const NAMES = "tracked_names_v1"
export const COMMITS = "commits_v1"
/** What a connector says it can do: commit chosen files between two turns, not only once a session is over. */
export const COMMITS_AT_REST = "commits_at_rest"
/** What a connector says it can do: open a pull request in its person's own words. */
export const PULL_WORDS = "pull_words"
/** What a connector says it can do: land each of a session's several repositories, by its name. */
export const LANDS_EACH = "lands_each"
/**
 * Which of a session's several repositories, by its folder in the session's; the first where it is left
 * out. Sent only to a machine that has said it `lands_each`.
 */
const RepoNamed = Schema.optionalKey(
	Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200)),
)
/** What a person said of a pull request as they had it opened; what is left out is as it would be without. */
export const PullWords = Schema.Struct({
	title: Schema.optionalKey(
		Schema.String.check(Schema.isMaxLength(256), Schema.isPattern(/^[^\r\n]*\S[^\r\n]*$/u)),
	),
	body: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(20_000))),
	draft: Schema.optionalKey(Schema.Boolean),
})
export type PullWords = typeof PullWords.Type
export const LocalCommit = Schema.Struct({
	snapshot: ReviewKey,
	message: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(500)),
	paths: Schema.Array(Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(1024))).check(
		Schema.isMinLength(1),
		Schema.isMaxLength(100),
	),
})
export type LocalCommit = typeof LocalCommit.Type
export const Committed = Schema.TaggedStruct("Committed", { head: Schema.String })
export const CommitOutcome = Schema.Union([
	Committed,
	Schema.TaggedStruct("Rejected", { reason: Schema.String.check(Schema.isMaxLength(2000)) }),
])
export type CommitOutcome = typeof CommitOutcome.Type
export const ToMachine = Schema.Union([
	/**
	 * A page shows this shell of a session, to its person: `opened` answers, then its bytes. Sent, with
	 * the words about a view below, only to a machine that has said `shells`.
	 */
	Schema.TaggedStruct("open", {
		view: View,
		session: Schema.String.check(Schema.isMaxLength(200)),
		shell: ShellId,
		cols: Cells,
		rows: Cells,
	}),
	Schema.TaggedStruct("resize", { view: View, cols: Cells, rows: Cells }),
	/** The page has drawn this many more of the view's bytes, so as many may follow (SHELL_AHEAD). */
	Schema.TaggedStruct("drew", { view: View, bytes: Bytes }),
	/** The page has gone. Its shell goes on. */
	Schema.TaggedStruct("close", { view: View }),
	/** A session's owner lists the shells in its folder, opens one, or closes one. */
	Schema.TaggedStruct("shells", {
		ask: Ask,
		session: Schema.String.check(Schema.isMaxLength(200)),
		want: ShellsWant,
	}),
	/** The board has something new for this machine: read its sessions again. */
	Schema.TaggedStruct("poke", {}),
	Schema.TaggedStruct("names", {
		ask: Ask,
		session: Schema.String.check(Schema.isMaxLength(200)),
		query: Schema.String.check(Schema.makeFilter(fileQuery)),
	}),
	/**
	 * A session's person asks to read one file its work changed. A machine built before this
	 * reads no such word and answers nothing: kira waits a little, then says to update it.
	 */
	Schema.TaggedStruct("patch", {
		ask: Ask,
		session: Schema.String.check(Schema.isMaxLength(200)),
		path: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(1024)),
	}),
	/**
	 * A session's owner stops what its agent is doing, as its stop key does. A machine built
	 * before this answers nothing, as with `patch`. That a session is to end is not said here: it
	 * is on the session as its machine reads it, so one that was away reads it too.
	 */
	Schema.TaggedStruct("stop", { ask: Ask, session: Schema.String.check(Schema.isMaxLength(200)) }),
	/**
	 * A session's owner picks how its agent works, by the agent's own name for it (AgentOptions). Sent
	 * only to a machine that has said it `sets_mode`.
	 */
	Schema.TaggedStruct("mode", {
		ask: Ask,
		session: Schema.String.check(Schema.isMaxLength(200)),
		mode: Schema.String.check(Schema.isMaxLength(200)),
	}),
	/**
	 * A session's owner sets one of the things its agent lets them (AgentOption), by the agent's own
	 * ids. Answered `moded`. Sent only to a machine that has said it `sets_options`.
	 */
	Schema.TaggedStruct("option", {
		ask: Ask,
		session: Schema.String.check(Schema.isMaxLength(200)),
		option: Schema.String.check(Schema.isMaxLength(200)),
		value: Schema.String.check(Schema.isMaxLength(200)),
	}),
	/**
	 * A session's owner says something to its agent: typed into its terminal now, or turned away. The
	 * machine holds nothing. `steer` types it at work or at rest; `rest`, and none, only to an agent
	 * at rest, and is answered `busy` otherwise. Sent only to a machine that has said it can
	 * `checks_program`.
	 */
	/**
	 * A deleted session's leftovers on this machine: its folder, its branch, what was saved of it
	 * and what was kept of its agent. Answered `forgotten` with what went and what stayed; a machine
	 * built before it answers `stopped`, which says nothing of the rest, and one built before the
	 * word answers nothing.
	 */
	Schema.TaggedStruct("forget", {
		ask: Ask,
		session: Schema.String.check(Schema.isMaxLength(200)),
	}),
	Schema.TaggedStruct("say", {
		ask: Ask,
		session: Schema.String.check(Schema.isMaxLength(200)),
		/** empty when only pictures were sent */
		text: Schema.String.check(Schema.isMaxLength(SAID_MOST)),
		mode: Schema.optionalKey(Schema.Literals(["steer", "rest"])),
		/** its name where it may be sent again: the machine types one name once. Read only with a `mode` */
		id: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(200))),
		/**
		 * It waited, and goes with nobody pressing Send: only to the agent kira knows of, and answered
		 * `no_terminal` when another program runs there. A machine built before this does not read it.
		 */
		byItself: Schema.optionalKey(Schema.Literal(true)),
		/**
		 * What kira read of what the words name (Attached.ts): the machine tells its agent, as data,
		 * and says under the message that it did. Sent only to a machine that has said it `attaches`.
		 */
		attached: Schema.optionalKey(AttachedItems),
		/**
		 * Set when kira put the words together, not the session's person: its feed then shows the note's
		 * line in their place, to open. A machine built before this shows the words as its person's.
		 */
		kira: Schema.optionalKey(KiraNote),
		/**
		 * What kira tells a bot ahead of its person's words, which are the message: said to its agent and
		 * never shown as said. Sent only to a machine that `RUNS_BOTS`.
		 */
		before: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(SAID_MOST))),
		/** kept as files of the session's own on the machine, whose paths go in after the words */
		pictures: Schema.optionalKey(
			Schema.Array(SaidPicture).check(Schema.isMaxLength(SAID_PICTURES_MOST)),
		),
		/**
		 * An answer to a permission ask of an agent that is not in a terminal: which ask, and the
		 * way picked (null takes it back). A machine built before this answers nothing with it.
		 */
		pick: Schema.optionalKey(
			Schema.Struct({
				ask: Schema.String.check(Schema.isMaxLength(200)),
				option: Schema.NullOr(Schema.String.check(Schema.isMaxLength(200))),
			}),
		),
	}),
	/**
	 * A session's owner pressed to have its branch pushed and its pull request opened. This and
	 * `merge` are sent only to a machine that has said it `lands`.
	 */
	Schema.TaggedStruct("commit", {
		ask: Ask,
		session: Schema.String,
		request: LocalCommit,
		repo: RepoNamed,
	}),
	Schema.TaggedStruct("review", { ask: Ask, session: Schema.String, repo: RepoNamed }),
	Schema.TaggedStruct("push", {
		snapshot: Schema.optionalKey(ReviewKey),
		ask: Ask,
		session: Schema.String.check(Schema.isMaxLength(200)),
		/** the key of the issue it works on, for the description to name */
		fixes: Schema.NullOr(Schema.String.check(Schema.isPattern(/^[A-Za-z]+-\d+$/u))),
		/** sent only to a machine that has said it takes `pull_words` */
		as: Schema.optionalKey(PullWords),
		repo: RepoNamed,
	}),
	/**
	 * A session's owner pressed to have its work pushed onto the branch of the pull request it
	 * started from, which is in the repository itself and not a fork's. Sent only to a machine that
	 * has said it `lands_pull`, and checked there again against the session's own start.
	 */
	Schema.TaggedStruct("pushTo", {
		snapshot: Schema.optionalKey(ReviewKey),
		ask: Ask,
		session: Schema.String.check(Schema.isMaxLength(200)),
		number: Schema.Int,
		branch: RefName,
	}),
	/** A session's owner pressed to have its pull request merged. */
	Schema.TaggedStruct("merge", {
		ask: Ask,
		session: Schema.String.check(Schema.isMaxLength(200)),
		pull: MergeWords,
	}),
	/**
	 * The machine's owner reads how it is set up, or changes one thing of it. Sent only to a machine
	 * that has said it `arranges`. The project's name is only a label in the file the machine keeps.
	 */
	Schema.TaggedStruct("arrange", {
		ask: Ask,
		change: Schema.NullOr(ArrangeChange),
		title: Schema.NullOr(Schema.String),
	}),
	/**
	 * The machine's owner is about to start a session of a project there, and picks the branch. Sent
	 * only to a machine that has said it `lists_branches`.
	 */
	Schema.TaggedStruct("branches", {
		ask: Ask,
		project: Schema.String.check(Schema.isMaxLength(200)),
		repo: Repo,
	}),
	/**
	 * The machine's owner looks for a conversation they had with one of its agents, in the folder it
	 * keeps for a project. Sent only to a machine that has said it `lists_conversations`.
	 */
	Schema.TaggedStruct("conversations", {
		ask: Ask,
		project: Schema.String.check(Schema.isMaxLength(200)),
		repo: Repo,
		agent: Schema.String.check(Schema.isMaxLength(200)),
	}),
	/**
	 * The machine's owner names a file in what a session of a project is to begin with: the files of
	 * its repository there whose path holds the letters. Answered as `names` is. Sent only to a machine
	 * that has said it `names_folder`.
	 */
	Schema.TaggedStruct("folderNames", {
		ask: Ask,
		project: Schema.String.check(Schema.isMaxLength(200)),
		repo: Repo,
		query: Schema.String.check(Schema.makeFilter(fileQuery)),
	}),
	/**
	 * A session's owner asks about the turns of its agent, or puts its files back to before one. Sent
	 * only to a machine that has said it `keeps_turns`.
	 */
	Schema.TaggedStruct("turns", {
		ask: Ask,
		session: Schema.String.check(Schema.isMaxLength(200)),
		want: TurnWant,
	}),
	/**
	 * A session's owner reads the files in its worktree, or writes one. Sent only to a machine that
	 * has said it `reads_files`, and to write, `writes_files`.
	 */
	Schema.TaggedStruct("files", {
		ask: Ask,
		session: Schema.String.check(Schema.isMaxLength(200)),
		want: FilesWant,
	}),
	/** kira has something to pass on the machine's data line, which is not up (DataLine.ts). */
	Schema.TaggedStruct("dial", {}),
	/**
	 * A session's owner reads what its run wrote, and where it answers. Sent only to a machine that has
	 * said it has `run_logs`.
	 */
	Schema.TaggedStruct("runLog", {
		ask: Ask,
		session: Schema.String.check(Schema.isMaxLength(200)),
		want: RunLogWant,
	}),
	/**
	 * A session's owner points at something in the app it runs: it is shown at an address of its own
	 * there, with the picker in it. Sent only to a machine that has said it has `picks_elements`.
	 */
	Schema.TaggedStruct("pick", {
		ask: Ask,
		session: Schema.String.check(Schema.isMaxLength(200)),
		want: PickWant,
	}),
	/**
	 * A bot of the machine's person reads, writes or runs in a folder they gave it here, or they have
	 * a file it wrote put back. Sent once, only to a machine that has said it `acts_in_folders`.
	 */
	Schema.TaggedStruct("folderAct", { ask: Ask, asked: FolderActAsked }),
])
export type ToMachine = typeof ToMachine.Type

/**
 * What stopping an agent came to, as the machine saw it: it left its work; its program ended; it
 * was still at work when the machine stopped looking; its program does not say how it stands; or
 * the session has no terminal there.
 */
export const StopOutcome = Schema.Literals([
	"stopped",
	"exited",
	"still_working",
	"unknown",
	"no_terminal",
])
export type StopOutcome = typeof StopOutcome.Type

/** What picking how an agent works came to: it does; it said no; or it is not running there. */
export const ModeOutcome = Schema.Literals(["set", "refused", "not_running"])
export type ModeOutcome = typeof ModeOutcome.Type

/** What a connector says it can do: tell its agent how to work, and say what the agent offers. */
export const SETS_MODE = "sets_mode"

/** What a connector says it can do: set its agent's model, and what else the agent lets be set. */
export const SETS_OPTIONS = "sets_options"

/**
 * What saying something to an agent came to: it was typed in to one at rest; it was typed in to one
 * at work; it is held on the machine until the
 * agent comes to rest, by one built before modes; the agent works, and nothing is held; the agent waits on an answer, which a message must not give by accident; too
 * many are held already; the session has no terminal there; or it could not be typed.
 */
export const SayOutcome = Schema.Literals([
	"sent",
	"steered",
	"queued",
	"busy",
	"asks",
	"full",
	"no_terminal",
	"failed",
])
export type SayOutcome = typeof SayOutcome.Type

/**
 * What a connector says it can do: before it types words, it checks that the program in the terminal
 * is the session's agent, and not the shell that is brought back when the agent is lost.
 */
export const CHECKS_PROGRAM = "checks_program"

/**
 * What a connector says it can do: tell its agent what kira read of what a message names, with the
 * message, and say so under it. One that cannot is never handed such a message.
 */
export const ATTACHES = "attaches"

export { AttachedItem, KiraNote }

/**
 * What a connector tells an agent besides a message's words, as a block of text of its own before
 * them: what kira read, and that it is data. The same block as the agents' host is sent.
 */
export const attachedBlock = (items: ReadonlyArray<AttachedItem>): string =>
	sentWithBlock(withAttached({}, items)).trimEnd()

/** What a connector says it can do: push a session's branch, open its pull request, and merge it. */
export const LANDS = "lands"

/** What a connector says it can do: read and change the folders and agents it keeps, for its owner. */
export const ARRANGES = "arranges"
/**
 * What a connector says it can do, on every call and at its hello: run its owner's bots on an agent of the
 * machine, in sessions that read none of its owner's own settings of that agent. One of 0.2.2 may say
 * "runs_bots", one run from the source after it "runs_bots_once", and one of 0.2.3 "runs_bots_apart". All
 * are given none: the first could begin a bot's turn twice, in the first two what the owner let the agent do
 * unasked the bot did unasked, and in each a late yes could be taken for what was asked after it.
 */
export const RUNS_BOTS = "runs_bots_by_ask"
/** What a connector says it can do: read, write and run in the folders its owner gave a bot of theirs. */
export const ACTS_IN_FOLDERS = "acts_in_folders"
/** What a connector says it can do: give its agents a project's tool servers, and try one. */
export const TAKES_SERVERS = "takes_servers"
/** What a connector says it can do: give a bot the programs its owner gave it, with the tools they confirmed, and try one. */
export const RUNS_PROGRAMS = "runs_programs"

/** What a connector says it can do: list the branches of a project's repository there, for a start. */
export const LISTS_BRANCHES = "lists_branches"

/** What a connector says it can do: name the files of a project's repository there, before a session. */
export const NAMES_FOLDER = "names_folder"

/** What a connector says it can do: run an agent session that is not in a terminal, and carry
 * its words as feed events. A kira starts one only on a machine that has said this. */
export const ACP_SESSIONS = "acp_sessions"

/**
 * What a connector says it can do: push a session's work onto the branch of the pull request it
 * started from. One that cannot is never asked, so its press is refused in kira in words.
 */
export const LANDS_PULL = "lands_pull"

/**
 * What a connector says it can do: have the code host merge a pull request once its required checks
 * pass. One that cannot would merge it at once, so it is never asked.
 */
export const MERGES_LATER = "merges_later"

/** What a connector says it can do: keep a session's files as each turn began, and put them back. */
export const KEEPS_TURNS = "keeps_turns"

/**
 * What a connector says it can do: list the conversations its owner had with an agent there, and start
 * a session that goes on from one.
 */
export const LISTS_CONVERSATIONS = "lists_conversations"

/** What a connector says it can do: read the files in a session's worktree for its owner. */
export const READS_FILES = "reads_files"

/** What a connector says it can do: start a session that goes on from another, in its folder where that is there. */
export const GOES_ON = "goes_on"

/** What a connector says it can do: write a file its owner changed in kira, between two turns. */
export const WRITES_FILES = "writes_files"

/**
 * What a connector says it can do: run a project's run script in a session, stop it, and answer what
 * it wrote. One from before said `runs`, kept nothing a run wrote, and is not asked for one.
 */
export const RUN_LOGS = "run_logs"

/** What a connector says it can do: show a session's app with the picker in it, on its own computer. */
export const PICKS_ELEMENTS = "picks_elements"

/**
 * What a connector says it can do: fetch the files a person gave a session before it began, and say
 * where each is in its first words. Files are taken only for a machine that says so.
 */
export const TAKES_FILES = "takes_files"

/**
 * Why a session's work did not land: it has no worktree here with work in it; that repository has no
 * `origin`; which branch is its default could not be told, or it is this one, which is never pushed;
 * nothing is committed on the branch; `gh` is not on the machine, or not signed in; or git, or `gh`
 * for the pull request (its branch was pushed) or the merge, said no. `not_its_pull`: the pull
 * request to merge is not from the session's own branch, whatever kira says. `not_known`: the
 * program's end was not seen, and the code host would not say either: it may be done. `not_waited`: it
 * was to merge once its checks pass, and the host would have merged it with some still running.
 */
export const NotLanded = Schema.Literals([
	"no_worktree",
	"no_remote",
	"default_unknown",
	"default_branch",
	"nothing_committed",
	"no_gh",
	"signed_out",
	"push_failed",
	"pull_failed",
	"not_its_pull",
	"merge_failed",
	"not_waited",
	"not_known",
])
export type NotLanded = typeof NotLanded.Type
/** `said` is git's or gh's own words, from outside: shown as text, and kept nowhere. */
const Refused = Schema.TaggedStruct("Refused", {
	why: NotLanded,
	said: Schema.String.check(Schema.isMaxLength(2000)),
})

/**
 * What a `forget` came to, as the machine saw it: everything of the session is gone from it; or
 * what stayed (`LeftBehind`). A connector from before it said which is taken as having forgotten all.
 */
const ForgetOutcome = Schema.Union([
	Schema.TaggedStruct("Forgotten", {}),
	Schema.TaggedStruct("Left", {
		left: Schema.Array(LeftBehind).check(Schema.isMaxLength(LEFT_BEHIND_MOST)),
	}),
])
/** What a `push` came to. `left`: how many files in its worktree are changed and not committed. */
export const PushOutcome = Schema.Union([
	Schema.TaggedStruct("Opened", {
		url: Schema.String.check(Schema.isMaxLength(500)),
		left: Schema.Int,
	}),
	Refused,
])
export type PushOutcome = typeof PushOutcome.Type

/** What a `pushTo` came to. `left`: how many files in its worktree are changed and not committed. */
export const PullPushOutcome = Schema.Union([
	Schema.TaggedStruct("Pushed", { left: Schema.Int }),
	Refused,
])
export type PullPushOutcome = typeof PullPushOutcome.Type

/** What a `merge` came to. `Taken`: the code host took it; its own queue, or its checks, may still hold it. */
export const MergeOutcome = Schema.Union([Schema.TaggedStruct("Taken", {}), Refused])
export type MergeOutcome = typeof MergeOutcome.Type

export const ReviewOutcome = Schema.Union([BranchReview, Refused])
export type ReviewOutcome = typeof ReviewOutcome.Type
export const FromMachine = Schema.Union([
	/**
	 * The first thing on its line: what this connector can do. One built before this says nothing,
	 * and is handed no words (see `say`). A word kira does not know is let be.
	 */
	Schema.TaggedStruct("hello", { can: Schema.Array(Schema.String) }),
	/**
	 * A view begins, or begins again: what the page drew is wiped, and the first `bytes` that follow
	 * are what the shell printed before now. What asks the terminal a question in them is not answered.
	 */
	Schema.TaggedStruct("opened", { view: View, bytes: Bytes }),
	/** The view is over: the shell ended, or the machine would not show it. */
	Schema.TaggedStruct("closed", { view: View, reason: Reason }),
	Schema.TaggedStruct("named", { ask: Ask, paths: TrackedNames }),
	/** The file a `patch` asked for, as the machine read it just now. */
	Schema.TaggedStruct("patched", { ask: Ask, patch: FilePatch }),
	/** What a `stop` came to. */
	Schema.TaggedStruct("stopped", { ask: Ask, outcome: StopOutcome }),
	/** What a `mode` or an `option` came to. */
	Schema.TaggedStruct("moded", { ask: Ask, outcome: ModeOutcome }),
	/** What a `say` came to. */
	Schema.TaggedStruct("said", {
		ask: Ask,
		outcome: SayOutcome,
		/** Why nothing of it was given to the agent, in words for its person, where the connector knows. */
		why: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(500))),
	}),
	Schema.TaggedStruct("committed", { ask: Ask, outcome: CommitOutcome }),
	Schema.TaggedStruct("reviewed", { ask: Ask, outcome: ReviewOutcome }),
	Schema.TaggedStruct("pushed", { ask: Ask, outcome: PushOutcome }),
	/** What a `pushTo` came to. */
	Schema.TaggedStruct("pushedTo", { ask: Ask, outcome: PullPushOutcome }),
	/** What a `merge` came to. */
	Schema.TaggedStruct("merged", { ask: Ask, outcome: MergeOutcome }),
	/** What an `arrange` came to. */
	Schema.TaggedStruct("arranged", { ask: Ask, arranged: Arranged }),
	/** What a `branches` came to. */
	Schema.TaggedStruct("branched", { ask: Ask, told: StartBranches }),
	/** What a `conversations` came to. */
	Schema.TaggedStruct("conversed", { ask: Ask, told: MachineConversations }),
	/** What a `turns` came to. */
	Schema.TaggedStruct("turned", { ask: Ask, told: TurnTold }),
	/** What a `files` came to. */
	Schema.TaggedStruct("filed", { ask: Ask, told: FilesTold }),
	/** What a `shells` came to. */
	Schema.TaggedStruct("shelled", { ask: Ask, told: ShellsTold }),
	/** What a `runLog` came to. */
	Schema.TaggedStruct("runLogged", { ask: Ask, told: RunLogTold }),
	/** What a `folderAct` came to. */
	Schema.TaggedStruct("folderActed", { ask: Ask, told: FolderActTold }),
	/** What a `pick` came to. */
	Schema.TaggedStruct("picking", { ask: Ask, told: PickTold }),
	/** What a `forget` came to. */
	Schema.TaggedStruct("forgotten", {
		ask: Ask,
		outcome: ForgetOutcome.pipe(
			Schema.withDecodingDefaultKey(Effect.succeed({ _tag: "Forgotten" })),
		),
	}),
])
export type FromMachine = typeof FromMachine.Type

/** A page showing a shell, to kira. */
const FromPage = Schema.Union([
	/** The size it draws at. The first one opens the view. */
	Schema.TaggedStruct("size", { cols: Cells, rows: Cells }),
	/** How many more of the shell's bytes it has drawn. */
	Schema.TaggedStruct("drew", { bytes: Bytes }),
])
export type FromPage = typeof FromPage.Type

/** kira to a page. */
export const ToPage = Schema.Union([
	/** Whether the machine is reachable. */
	Schema.TaggedStruct("state", { online: Schema.Boolean }),
	/** The machine's `opened`. */
	Schema.TaggedStruct("opened", { bytes: Bytes }),
	Schema.TaggedStruct("ended", { reason: Reason }),
])
export type ToPage = typeof ToPage.Type

const reader =
	<S extends Schema.Top & { readonly DecodingServices: never }>(schema: S) =>
	(text: string): S["Type"] | undefined =>
		Option.getOrUndefined(Schema.decodeOption(Schema.fromJsonString(schema))(text))

export const readToMachine = reader(ToMachine)
export const readFromMachine = reader(FromMachine)
export const readFromPage = reader(FromPage)
export const readToPage = reader(ToPage)

/** What a connector says it can do: keep shells in a session's folder, and show them to its person. */
export const SHELLS = "shells"
/** How many of a shell's bytes its machine sends before the page has drawn them. */
export const SHELL_AHEAD = 256 * 1024

/** The most a page may send in one message of keys. A paste is cut into several. */
export const MAX_KEYS = 64 * 1024

/** A view's bytes on a machine's line: the view's number, little-endian, then the bytes. */
export const packView = (view: number, bytes: Uint8Array): Uint8Array => {
	const packed = new Uint8Array(4 + bytes.length)
	new DataView(packed.buffer).setUint32(0, view, true)
	packed.set(bytes, 4)
	return packed
}

/** The view and bytes of a binary message on a machine's line, if it is long enough to name one. */
export const unpackView = (
	packed: Uint8Array,
): { readonly view: number; readonly bytes: Uint8Array } | undefined =>
	packed.length < 4
		? undefined
		: {
				view: new DataView(packed.buffer, packed.byteOffset, packed.byteLength).getUint32(0, true),
				bytes: packed.subarray(4),
			}
