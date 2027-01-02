import {
	MachineTool,
	SessionPlace,
	SessionState,
	StandingDetail,
	StartFailed,
	TerminalAddress,
} from "./MachineWords.ts"
import type { WorkFile } from "./MachineWords.ts"
import { MachineId } from "./Machines.ts"
import { KeptWith, SentFiles } from "./SentWith.ts"
import { ReposLeftOut, SessionRepo } from "./ProjectRepos.ts"
import { SessionBase } from "./SessionBase.ts"
import { CodeEffort, LimitStop, SpendLimit } from "./SpendLimits.ts"
import { UPDATE_CONNECTOR } from "./Versions.ts"
import { StartFrom } from "./StartFrom.ts"
import { LeftOut } from "./ToolServers.ts"
import { Email, Id } from "./Values.ts"
import { ConversationId } from "./MachineConversations.ts"
import { Effect, Schema, SchemaTransformation } from "effect"

/** What a session is called: its first words, until someone renames it. */
export const CodeTitle = Schema.String.check(
	Schema.isTrimmed(),
	Schema.isMinLength(1),
	Schema.isMaxLength(200),
)

/** The title of a session nobody named: its prompt's first line. */
export const titleOfPrompt = (prompt: string): string => {
	const line = prompt.trim().split("\n")[0]?.trim() ?? ""
	return line.length > 80 ? `${line.slice(0, 77).trimEnd()}…` : line || "New session"
}

/** The most files a person gives a session before it begins. */
export const START_FILES_MOST = 20

/** How long a file given to a session that never began is kept: a day. */
export const START_FILES_KEPT = 24 * 60 * 60 * 1000

/**
 * Where a file given to a session waits for its start: on the agents' host, for a session there, or
 * in kira's own bucket, for one on a machine, which fetches it.
 */
export const FileKept = Schema.Literals(["host", "kira"])

export type FileKept = typeof FileKept.Type

/**
 * The files whose session will not take them any more: it never began. One in kira's bucket is also
 * over once its machine has started the session, and has it, or could not.
 */
export const HELD_OVER = `NOT EXISTS (SELECT 1 FROM code_sessions WHERE code_sessions.id = code_start_files.session
	AND (code_start_files.kept = 'host' OR (terminal IS NULL AND state IS NOT 'ended' AND archived = 0)))`

/** What its coding agent is asked first, when the person wrote it in kira. */
export const CodePrompt = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(100_000))

/**
 * The words a machine and kira say to each other are in MachineWords, which
 * the wire's declaration of a machine's calls is written in: what a machine
 * sends cannot drift from what the board keeps.
 */

/** The agent that runs a session on the agents' host, on the workspace's model keys. */
export const HOSTED_HARNESS = "pi"

/** Which coding agent runs a session: the host's, or a person's own tool on their machine. */
export const CodeHarness = Schema.Literals([HOSTED_HARNESS, ...MachineTool.literals])

export type CodeHarness = typeof CodeHarness.Type

/**
 * What a session is started on: the host's agent, or one of a machine's agents. The rest of
 * `CodeHarness` ran sessions in a terminal, and are only read.
 */
export const StartedOn = Schema.Literals([HOSTED_HARNESS, "acp"]).annotate({
	message: `A session starts on kira's host (leave harness out) or on one of a machine's coding tools: harness acp, with the tool as agent, such as claude or codex.`,
})
export type StartedOn = typeof StartedOn.Type

/**
 * Where a session runs: on the agents' host, as an agent on a machine, or, as sessions once did, in
 * a terminal there. kira no longer shows terminals, so one of those is over, and only read.
 */
export const whereRuns = ({
	machine,
	harness,
}: {
	readonly machine: string | null
	readonly harness: CodeHarness
}): "host" | "agent" | "terminal" =>
	machine === null ? "host" : harness === "acp" ? "agent" : "terminal"

/** A coding agent's name as people know it. */
export const HARNESS_LABELS: Readonly<Record<CodeHarness, string>> = {
	pi: "Pi",
	"claude-code": "Claude Code",
	codex: "Codex",
	acp: "Agent",
	other: "Other command",
}

/** Said to whoever asks something of a session that is over. */
export const SESSION_ENDED = "This session has ended. Start a new one to go on."

/**
 * What is said where a session or a bot is asked for and this workspace has no host: what is
 * missing and what to set, since on a new board whoever reads it is whoever runs it.
 */
export const NO_HOST =
	"This workspace has no agent service. Whoever runs it sets CHECKFU_URL and CHECKFU_API_KEY and deploys again; the README says how."

/** What leaves kira for the host when a hosted session starts: said wherever one is started or agreed to. */
export const SENT_TO_HOST =
	"What is asked is sent to the agent service, and with a project its description and the titles of up to 200 of its issues."

/**
 * What a session with a repository may do there, said wherever one is started
 * or agreed to: a yes allows it. kira does not know whether the host holds a
 * credential for the repository, so it says no more than that it might.
 */
export const pushesTo = (repo: string): string => {
	const name = repo.slice("https://github.com/".length)
	return `It works on a copy of ${name}, on a branch of its own, and can push that branch if the agent service holds a credential for the repository.`
}

/**
 * What a session in a project with vaults gets, said wherever one is started
 * or agreed to. The host keeps what is in them, so it says how many, and that
 * with a repository a token among them lets the session open a pull request.
 */
export const secretsFrom = (vaults: number, repos: ReadonlyArray<string>): string =>
	`It gets the secrets saved in ${vaults === 1 ? "1 vault" : `${vaults} vaults`} on the agent service${
		repos.length === 0
			? ""
			: `, and with a GitHub token among them it can open a pull request on ${repos.map((repo) => repo.slice("https://github.com/".length)).join(", ")}`
	}.`

/** The branch a session pushes its work to: its own, never the repository's default. */
export const branchOf = (session: string): string => `kira/${session}`

/** The model a hosted session runs on, as the host names it. */
export const CodeModel = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200))

/** The host's run of a session: one session is one run. */
export const HostedRun = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200))

/** Why the host did not start a run: it said no, or it could not be reached in time. */
/**
 * Why a run on the host did not start: the host said no, could not be
 * reached, or the project names an environment or vault the host no longer has.
 */
export const HostedStartFailed = Schema.Literals(["refused", "unreachable", "settings", "asks"])

export type HostedStartFailed = typeof HostedStartFailed.Type

export { TerminalAddress }

/** What the owner may change, one field at a time. */
export const CodeSessionFields = {
	title: CodeTitle,
	project: Schema.NullOr(Id),
}

export const CodeSessionField = Schema.Literals([
	"title",
	"project",
	"archived",
	"reviewed",
	"pinned",
	"spend_limit",
])

export type CodeSessionField = typeof CodeSessionField.Type

/**
 * How a session's coding agent stands in its terminal, as its machine last
 * said: at work, waiting on its person (a question, a permission), idle at
 * its prompt, or ended with its terminal.
 */
export const CodeState = SessionState

export type CodeState = typeof CodeState.Type

/**
 * Why a machine could not start a session: its coding tool is not there, the
 * folder it was to start in is not there, or something else. One word the
 * machine picks; nothing it printed is kept.
 */
export const CodeStartFailed = StartFailed

export type CodeStartFailed = typeof CodeStartFailed.Type

/** The most of the agent service's own words kept of a refused start. */
export const HOST_WORDS_MOST = 300

/**
 * The agent service's own words for a start it refused, made safe to keep and to show: a run of
 * 24 or more letters, digits and the marks of an id, a token or an address is left out (a secret's
 * name is short and stays; a value, an id or an address is not kept), the rest is cut at a word to
 * HOST_WORDS_MOST characters. Null when nothing readable is left.
 */
export const hostWordsOf = (message: string): string | null => {
	const cleaned = message
		.replaceAll(/[\w./:@%+=~?#&-]{24,}/gu, "…")
		.replaceAll(/\s+/gu, " ")
		.trim()
	if (cleaned.replaceAll("…", "").trim() === "") {
		return null
	}
	if (cleaned.length <= HOST_WORDS_MOST) {
		return cleaned
	}
	const cut = cleaned.slice(0, HOST_WORDS_MOST - 1)
	const at = cut.lastIndexOf(" ")
	return `${(at > HOST_WORDS_MOST / 2 ? cut.slice(0, at) : cut).trimEnd()}…`
}

/**
 * Why a session did not start, in sentences its person can act on: the one place that words
 * it, for the session's page and for what its person is told. On the host: the host said no,
 * could not be reached, no longer has what the project names, or can't stop to ask. On a machine (`on` names the
 * tool and the machine): the tool is not there, the folder is not there, or something else.
 */
export const startFailedWords = (
	why: CodeStartFailed | HostedStartFailed | "unknown",
	on: { readonly tool: string; readonly machine: string },
	/** the agent service's own words for it, when it gave some and they were kept (`hostWordsOf`) */
	said: string | null = null,
): string => {
	const there =
		"The kira connector's output on that machine says more. Fix it there, then start a new session."
	switch (why) {
		case "refused": {
			return said === null
				? "The agent service wouldn't start this run. The model may not be available to your keys."
				: `The agent service wouldn't start this run: ${said}`
		}
		case "settings": {
			return "The project's environment or secrets aren't on the agent service any more, or its cloud environment can't be read. Check the project's settings, then try again."
		}
		case "unreachable": {
			return "The agent service could not be reached. Try again in a moment."
		}
		case "unknown": {
			return "The run didn't start. Try again, or start a new session."
		}
		case "asks": {
			return "The agent service can't stop to ask before commands or file changes. Start a new session that doesn't ask, or have the agent service updated."
		}
		case "tool_missing": {
			return `${on.tool} is not installed on ${on.machine}, or the connector there cannot find it. ${there}`
		}
		case "folder_missing": {
			return `The folder this session was to start in is not there on ${on.machine}. ${there}`
		}
		case "machine_too_old": {
			return `The connector on ${on.machine} is too old to run this. ${UPDATE_CONNECTOR}`
		}
		case "other": {
			return `${on.tool} could not start on ${on.machine}. ${there}`
		}
	}
}

/** How a running session's coding agent stands: every word of `CodeState` but the last. */
export const CodeStanding = Schema.Literals(["working", "waiting", "idle"])

export type CodeStanding = typeof CodeStanding.Type

/**
 * Why a session ended, said once when it does and never again: it finished its work, failed
 * (its run went away on the host), was stopped by its owner, ran out of budget, ran out of
 * time, was refused, or (`unanswered`) came to rest on its person's yes, none came, and it
 * ended while it waited.
 */
export const EndedWhy = Schema.Literals([
	"finished",
	"failed",
	"stopped",
	"at_budget",
	"timed_out",
	"refused",
	"unanswered",
])

export type EndedWhy = typeof EndedWhy.Type

/**
 * Why a session ended, as it is read: a reason added since the reader's version reads as null,
 * as one that ended before kira kept why does ("Ended", and told as finished), so a new reason
 * never leaves a page unable to read the session, or the list it is in.
 */
const EndedWhyRead = Schema.NullOr(EndedWhy).pipe(
	Schema.catchDecoding(() => Effect.succeedSome(null)),
)

/**
 * Why a session did not start, as it is read: a reason added since the reader's version reads
 * as "unknown", said in general words, so a new reason never leaves a page unable to read the
 * session. Nothing stores "unknown".
 */
const StartFailedRead = Schema.Union([
	CodeStartFailed,
	HostedStartFailed,
	Schema.Literal("unknown"),
]).pipe(Schema.catchDecoding(() => Effect.succeedSome("unknown" as const)))

/**
 * A session's life as answers have always carried it: one variant for everything on the host,
 * with a boolean and a nullable inside it, and two for the terminals sessions once had on a
 * person's machine. Kept as the shape on the wire so a page and a server of different ages
 * read each other; nothing but `CodeLife` below reads it.
 */
const WireLife = Schema.Union([
	Schema.TaggedStruct("Starting", {}),
	Schema.TaggedStruct("NotStarted", { why: StartFailedRead }),
	Schema.TaggedStruct("Hosted", {
		run: HostedRun,
		ended: Schema.Boolean,
		standing: Schema.NullOr(CodeStanding),
	}),
	Schema.TaggedStruct("Running", {
		terminal: TerminalAddress,
		standing: Schema.NullOr(CodeStanding),
	}),
	Schema.TaggedStruct("Ended", { terminal: TerminalAddress }),
])

type WireLife = typeof WireLife.Type

/**
 * Where a session is in its life, each state its own variant, decided here and nowhere else:
 *
 * - `Starting`: it waits for its run on the agents' host.
 * - `NotStarted`: the host could not start it, and why. Its owner may try again.
 * - `Started`: it has its run; the server has not yet seen how its agent stands.
 * - `Working`, `Waiting`, `Idle`: how its agent stood when the server last saw: at work,
 *   waiting on its person, or at rest. The host alone knows how it stands now.
 * - `Ended`: the host said its run is over. Why is the session's `endedWhy`.
 *
 * One on a person's own machine is `Starting` until its machine gives it a terminal, or
 * `NotStarted` when the machine could not, and then:
 *
 * - `Terminal`: it runs in that terminal; `standing` is how its agent stood when its machine
 *   last said, null before it has said.
 * - `Closed`: its terminal is over, and so is it.
 */
const Life = Schema.Union([
	Schema.TaggedStruct("Starting", {}),
	Schema.TaggedStruct("NotStarted", { why: StartFailedRead }),
	Schema.TaggedStruct("Started", { run: HostedRun }),
	Schema.TaggedStruct("Working", { run: HostedRun }),
	Schema.TaggedStruct("Waiting", { run: HostedRun }),
	Schema.TaggedStruct("Idle", { run: HostedRun }),
	Schema.TaggedStruct("Ended", { run: HostedRun }),
	Schema.TaggedStruct("Terminal", {
		terminal: TerminalAddress,
		standing: Schema.NullOr(CodeStanding),
	}),
	Schema.TaggedStruct("Closed", { terminal: TerminalAddress }),
])

type Life = typeof Life.Type

/** A session with its run, by how its agent stands; `Started` before any standing is seen. */
export const placed = (run: string, standing: CodeStanding | null): Life => {
	switch (standing) {
		case null: {
			return { _tag: "Started", run } as const
		}
		case "working": {
			return { _tag: "Working", run } as const
		}
		case "waiting": {
			return { _tag: "Waiting", run } as const
		}
		case "idle": {
			return { _tag: "Idle", run } as const
		}
	}
}

const fromWire = (wire: WireLife): Life => {
	switch (wire._tag) {
		case "Starting":
		case "NotStarted": {
			return wire
		}
		case "Hosted": {
			return wire.ended ? { _tag: "Ended", run: wire.run } : placed(wire.run, wire.standing)
		}
		case "Running": {
			return { _tag: "Terminal", terminal: wire.terminal, standing: wire.standing }
		}
		case "Ended": {
			return { _tag: "Closed", terminal: wire.terminal }
		}
	}
}

const toWire = (life: Life): WireLife => {
	switch (life._tag) {
		case "Starting":
		case "NotStarted": {
			return life
		}
		case "Started": {
			return { _tag: "Hosted", run: life.run, ended: false, standing: null }
		}
		case "Working": {
			return { _tag: "Hosted", run: life.run, ended: false, standing: "working" }
		}
		case "Waiting": {
			return { _tag: "Hosted", run: life.run, ended: false, standing: "waiting" }
		}
		case "Idle": {
			return { _tag: "Hosted", run: life.run, ended: false, standing: "idle" }
		}
		case "Ended": {
			return { _tag: "Hosted", run: life.run, ended: true, standing: null }
		}
		case "Terminal": {
			return { _tag: "Running", terminal: life.terminal, standing: life.standing }
		}
		case "Closed": {
			return { _tag: "Ended", terminal: life.terminal }
		}
	}
}

export const CodeLife = WireLife.pipe(
	Schema.decodeTo(Life, SchemaTransformation.transform({ decode: fromWire, encode: toWire })),
)

export type CodeLife = Life

/** The run of a session that has one, whether or not it is over; null for one that has none. */
export const runIn = (life: CodeLife): string | null => ("run" in life ? life.run : null)

/** A session's terminal on its machine, once it has one; null for one on the host. */
export const terminalIn = (life: CodeLife): string | null =>
	life._tag === "Terminal" || life._tag === "Closed" ? life.terminal : null

/** How a session's agent stood when last seen or said; null when it is not going or nothing was seen. */
export const standingIn = (life: CodeLife): CodeStanding | null => {
	switch (life._tag) {
		case "Terminal": {
			return life.standing
		}
		case "Working": {
			return "working"
		}
		case "Waiting": {
			return "waiting"
		}
		case "Idle": {
			return "idle"
		}
		case "Starting":
		case "NotStarted":
		case "Started":
		case "Ended":
		case "Closed": {
			return null
		}
	}
}

/** Whether its run is going on the host: started, and not over. Never one on a machine. */
export const isLive = (life: CodeLife): boolean => {
	switch (life._tag) {
		case "Started":
		case "Working":
		case "Waiting":
		case "Idle": {
			return true
		}
		case "Starting":
		case "NotStarted":
		case "Ended":
		case "Terminal":
		case "Closed": {
			return false
		}
	}
}

/** Whether it is going, wherever it runs: its run on the host, or its terminal on its machine. */
export const isGoing = (life: CodeLife): boolean => isLive(life) || life._tag === "Terminal"

/** Its run while that run is going on the host; null before it has one, once it is over, and on a machine. */
export const liveRunIn = (life: CodeLife): string | null => (isLive(life) ? runIn(life) : null)

/** Whether nothing more will happen in it: its run on the host, or its terminal on its machine, is over. */
export const isOver = (life: CodeLife): boolean => life._tag === "Ended" || life._tag === "Closed"

/** Whether no agent is at work in it, nor about to be: it rests between two turns, never started, or is over. */
export const isAtRest = (life: CodeLife): boolean =>
	isOver(life) || life._tag === "NotStarted" || standingIn(life) === "idle"

/** A life in the one word a row keeps for it; null before any is kept. */
export const stateIn = (life: CodeLife): CodeState | null => {
	switch (life._tag) {
		case "Starting":
		case "Started": {
			return null
		}
		case "Working": {
			return "working"
		}
		case "Waiting": {
			return "waiting"
		}
		case "Idle": {
			return "idle"
		}
		case "Terminal": {
			return life.standing
		}
		case "NotStarted":
		case "Ended":
		case "Closed": {
			return "ended"
		}
	}
}

/**
 * The life a row's columns hold. One on the host: `checkfu` is its run, `state` how it stands
 * or that it ended, `failure` why it never got a run. One with `machine` set: `terminal` and
 * `state` as its machine's two reports left them, `start_failed` beside a start that never
 * got its terminal. Nothing writes any other combination; a row found holding one (a state
 * with no terminal) reads as still starting, which is all that can be said of it.
 */
export const lifeOf = (stored: {
	readonly machine: string | null
	readonly terminal: string | null
	readonly state: CodeState | null
	readonly startFailed: CodeStartFailed | null
	readonly checkfu: string | null
	readonly failure: HostedStartFailed | null
}): CodeLife => {
	if (stored.machine !== null) {
		if (stored.terminal === null) {
			return stored.state === "ended"
				? { _tag: "NotStarted", why: stored.startFailed ?? "other" }
				: { _tag: "Starting" }
		}
		return stored.state === "ended"
			? { _tag: "Closed", terminal: stored.terminal }
			: { _tag: "Terminal", terminal: stored.terminal, standing: stored.state }
	}
	if (stored.checkfu === null) {
		return stored.failure === null
			? { _tag: "Starting" }
			: { _tag: "NotStarted", why: stored.failure }
	}
	return stored.state === "ended"
		? { _tag: "Ended", run: stored.checkfu }
		: placed(stored.checkfu, stored.state)
}

/**
 * What a session on the host stops to ask its person before: nothing (its agent runs every tool
 * as it likes), or before each command it runs and each file it writes, edits or deletes. A
 * session on a machine is "never": its own tool asks in its terminal.
 */
export const CodeAsks = Schema.Literals(["never", "commands_and_files"])

export type CodeAsks = typeof CodeAsks.Type

/**
 * A coding session. It runs on the agents' host, or in a terminal on its
 * owner's machine with their own coding tool: then `machine` is set and there
 * is no model. kira holds what it is for and whose it is, never what happened
 * in it. Its prompt, if it has one, is what its agent is asked first.
 */
/** What a session may do: see `CodeSession.mode`. */
export const SessionMode = Schema.Literals(["works", "plans_first", "only_asks"])

export type SessionMode = typeof SessionMode.Type

/**
 * The mode of a session from the two columns that hold it, the one place they are read. Never both
 * at once (the start refuses it); were a row ever to hold both, it reads as the stricter, "only asks".
 */
export const modeOf = (planning: boolean, askOnly: boolean): SessionMode =>
	askOnly ? "only_asks" : planning ? "plans_first" : "works"

/**
 * How much a session on the host may do by itself, as its person picks it: one choice, which its
 * mode and what it stops to ask are kept from. `works` runs everything as it likes; `asks_first`
 * stops before each command and file change; the other two are its mode's own.
 */
export const Leeway = Schema.Literals(["works", "asks_first", "plans_first", "only_asks"])

export type Leeway = typeof Leeway.Type

/**
 * What a running session can be moved to. Not to only answering, and one that only answers moves to
 * nothing: its repository was given it to read alone, for good.
 */
export const LeewayWhileGoing = Leeway.pick(["works", "asks_first", "plans_first"])

export type LeewayWhileGoing = typeof LeewayWhileGoing.Type

/** What each is called, and what it means to the session's person. */
export const LEEWAY_WORDS: Readonly<
	Record<Leeway, { readonly label: string; readonly means: string }>
> = {
	works: { label: "Do the work", means: "Runs commands and changes files without asking" },
	asks_first: {
		label: "Ask first",
		means: "Waits for your yes before each command and file change",
	},
	plans_first: {
		label: "Plan first",
		means: "Proposes a plan and changes nothing until you approve it",
	},
	only_asks: { label: "Only answer", means: "Reads the code and answers. It never changes files" },
}

/** The choice a session stands at. */
export const leewayOf = ({ mode, asks }: Pick<CodeSession, "mode" | "asks">): Leeway =>
	mode !== "works" ? mode : asks === "never" ? "works" : "asks_first"

/** How a session its person moved to this stands. */
export const heldTo = (leeway: LeewayWhileGoing): Pick<CodeSession, "mode" | "asks"> => ({
	mode: leeway === "plans_first" ? "plans_first" : "works",
	asks: leeway === "asks_first" ? "commands_and_files" : "never",
})

/** A choice as a start carries it: nothing for a session that just works. */
export const startsWith = (leeway: Leeway) => {
	switch (leeway) {
		case "works":
			return {}
		case "asks_first":
			return { asks: "commands_and_files" as const }
		case "plans_first":
			return { planFirst: true as const }
		case "only_asks":
			return { askOnly: true as const }
	}
}

/** Where a forked session was made from: the session, and where in its events that turn ended. */
export const ForkedFrom = Schema.Struct({
	session: Id,
	at: Schema.Int.check(Schema.isGreaterThan(0)),
})

export type ForkedFrom = typeof ForkedFrom.Type

/**
 * The session a new one goes on from: another agent, or another place, takes up its work. `here`: on the
 * same machine, so its folder and its branch are the new one's from then on, and the earlier one ends.
 */
export const GoesOn = Schema.Struct({ session: Id, here: Schema.Boolean })
export type GoesOn = typeof GoesOn.Type

export const CodeSession = Schema.Struct({
	id: Id,
	owner: Email,
	...CodeSessionFields,
	/** Null when its terminal was opened bare. */
	prompt: Schema.NullOr(CodePrompt),
	/** what goes with its prompt: set when kira wrote it (SentWith.ts); absent from an older server */
	sentWith: Schema.optionalKey(
		Schema.NullOr(KeptWith).pipe(Schema.catchDecoding(() => Effect.succeedSome(null))),
	),
	harness: CodeHarness,
	/** The machine it runs on; null when it runs on the agents' host. */
	machine: Schema.NullOr(MachineId),
	/** The model it runs on, on the host; null for the host's first, and on a machine, where the person's own tool picks. */
	model: Schema.NullOr(CodeModel),
	/** Where it is in its life. */
	life: CodeLife,
	/** The message that asked for it, when an agent started it for one that named it; null otherwise, or once that message is purged. */
	askedIn: Schema.NullOr(Schema.String),
	/** The issue it works on, when it was started from one; null otherwise. */
	issue: Schema.NullOr(Id),
	/**
	 * The agent that runs it on its machine, by the name its person knew when it started: the
	 * name lives on the machine, so it is kept here too, to say to everyone and while the machine
	 * is away. Null for any other session, and for one that started before this was kept.
	 */
	agentName: Schema.NullOr(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	reviewed: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
	/** Where it starts from when not its project's base branch: a branch, or a pull request's own branch. */
	base: Schema.NullOr(SessionBase).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** The session it was made from and the turn of it, when it was forked; null for every other. */
	forked: Schema.NullOr(ForkedFrom).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** The session it goes on from, when it was started so; null for every other. */
	goesOn: Schema.NullOr(GoesOn).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** Whether its person keeps it at the top of their list. */
	pinned: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
	/**
	 * What it may do: `works`, as a session does; `plans_first`, started to plan first and not yet approved
	 * (it may only read, until its person approves); `only_asks`, started to Ask (it only reads, for the
	 * whole session, and nothing can give it more). One state, read from two columns in one place (`modeOf`).
	 */
	mode: SessionMode.pipe(Schema.withDecodingDefaultKey(Effect.succeed("works" as const))),
	/** Why it ended, once it has; null before, and for one that ended before kira kept why. */
	endedWhy: EndedWhyRead.pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/**
	 * When its owner asked for a session on their machine to end: its machine ends it, at once or
	 * when it is back. Null when nobody has, and always on the host, which ends a run when asked.
	 */
	endAskedAt: Schema.NullOr(Schema.Int).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/**
	 * How far its agent's plan is, as it last set it on the host: steps done, and all of them. Null
	 * until it has made one, and on a machine.
	 */
	planDone: Schema.NullOr(Schema.Int).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	planAll: Schema.NullOr(Schema.Int).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/**
	 * The agent service's own words for the start it refused, cut to a sentence with no id or address in it
	 * (`hostWordsOf`); null where none was kept, and the sentence of its kind stands.
	 */
	startWords: Schema.NullOr(Schema.String).pipe(
		Schema.withDecodingDefaultKey(Effect.succeed(null)),
	),
	/**
	 * On a machine: what its agent waits on, or how it came to rest, where its program says. Null
	 * where it does not, and on the host. Its `message` is null for everyone but the person whose
	 * session and machine it is (see `asksTo`). A kind added since the reader's version reads as none.
	 */
	doing: Schema.NullOr(StandingDetail).pipe(
		Schema.catchDecoding(() => Effect.succeedSome(null)),
		Schema.withDecodingDefaultKey(Effect.succeed(null)),
	),
	/**
	 * What a session that has not started on a machine waits on its owner for: their yes to its
	 * project's setup, or what to do after the setup failed. Null otherwise, also once they answered.
	 */
	setupWaits: Schema.optionalKey(
		Schema.NullOr(Schema.Literals(["asks", "failed"])).pipe(
			Schema.catchDecoding(() => Effect.succeedSome(null)),
		),
	),
	/** Where on its machine it works, once the machine has said; null on the host, and before. */
	place: Schema.NullOr(SessionPlace).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** What it stops to ask its person before; "never" from before it could ask. */
	asks: CodeAsks.pipe(Schema.withDecodingDefaultKey(Effect.succeed("never" as const))),
	/** What its person moved it to while a turn ran: it holds from the next one. Null otherwise. */
	nextLeeway: Schema.NullOr(LeewayWhileGoing).pipe(
		Schema.withDecodingDefaultKey(Effect.succeed(null)),
	),
	/** The model its person moved it to while a turn ran, on the host: it runs on it from the next one. */
	nextModel: Schema.NullOr(CodeModel).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** The most it may spend on the host, in millionths of a dollar; null for no limit (SpendLimits.ts). */
	spend_limit: Schema.NullOr(SpendLimit).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** How hard its agent thinks, set as it starts; null for the model's own. A level added since reads as none. */
	effort: Schema.NullOr(CodeEffort).pipe(
		Schema.catchDecoding(() => Effect.succeedSome(null)),
		Schema.withDecodingDefaultKey(Effect.succeed(null)),
	),
	/** The limit the host was last told: for a moment after its person changed it, not yet the one above. */
	limitSent: Schema.NullOr(Schema.Int).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** Why the host stopped it for its limit, while it is stopped so; null otherwise. */
	limitStop: Schema.NullOr(LimitStop).pipe(
		Schema.catchDecoding(() => Effect.succeedSome(null)),
		Schema.withDecodingDefaultKey(Effect.succeed(null)),
	),
	/**
	 * Stopped at its plan's limit, on a machine: when it goes on by itself, as its person asked
	 * (CodeWaiting.ts). Null for one nobody asked that of.
	 */
	resumesAt: Schema.NullOr(Schema.Int).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** Its repositories, as its project had them when it was started, where it was given several. */
	repos: Schema.optionalKey(Schema.Array(SessionRepo)),
	/** The session that started it, when one did (CodeHelpers.ts); null once that one was deleted. */
	startedBy: Schema.optionalKey(Schema.NullOr(Id)),
	/** Whether a team chat app's channel started it, and kira took it up (ProjectChatApp.ts). */
	fromApp: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
	archived: Schema.Boolean,
	createdAt: Schema.Int,
	updatedAt: Schema.Int,
})

export type CodeSession = typeof CodeSession.Type

/** A session as the Code list shows it: no prompt. */
export const CodeSessionListed = CodeSession.mapFields(
	({ prompt: _, sentWith: __, ...fields }) => ({
		...fields,
		/** Not started yet because its person already has all their runs going: queued for one to end. */
		waitsForSlot: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
	}),
)

export type CodeSessionListed = typeof CodeSessionListed.Type

/** A session to run on one of the caller's own machines, by one of its agents. */
export const NewCodeSession = Schema.Struct({
	id: Id,
	title: CodeTitle,
	project: Schema.optional(Schema.NullOr(Id)),
	machine: MachineId,
	harness: Schema.Literal("acp"),
	/** What to ask its coding agent first, when the person wrote it in kira. */
	prompt: Schema.optional(CodePrompt),
	/** The issue it works on: the issue lists it, and its pull request says it fixes it. */
	issue: Schema.optional(Schema.NullOr(Id)).pipe(Schema.withDecodingDefaultKey(Effect.undefined)),
	/** Where it starts from; left out, its project's base branch. */
	base: Schema.optional(StartFrom),
	/** Which of its machine's agents runs it. */
	agent: Schema.optionalKey(CodeModel),
	/** The name of that agent, as its person knew it when starting the session; an older page sends none. */
	agentName: Schema.optionalKey(CodeModel),
	/** Its person gives it kira's tools: a key of its own, to read kira and comment, until it ends. */
	tools: Schema.optionalKey(Schema.Boolean),
	/** With kira's tools, its person lets it start other sessions of theirs (CodeHelpers.ts). */
	mayStart: Schema.optionalKey(Schema.Boolean),
	/** Its person gives its agent a browser on that machine, where the machine's owner allowed one. */
	browser: Schema.optionalKey(Schema.Boolean),
	/** The project's tool servers its person left out of it (serverKey); left out, none. */
	without: Schema.optionalKey(LeftOut),
	/** The project's repositories its person left out of it; left out, none. Never the first. */
	withoutRepos: Schema.optionalKey(ReposLeftOut),
	/** The session of the caller's own it goes on from. */
	after: Schema.optionalKey(Id),
	/**
	 * The conversation the caller had with that agent on that machine before, in its project's folder:
	 * the session opens it there, and everyone in the workspace can read it from then on.
	 */
	conversation: Schema.optionalKey(ConversationId),
})

export type NewCodeSession = typeof NewCodeSession.Type

/** A session to run on the agents' host. */
export const NewHostedSession = Schema.Struct({
	id: Id,
	title: CodeTitle,
	/** A title explicitly supplied even if it matches the prompt's first line. */
	titleChosen: Schema.optionalKey(Schema.Literal(true)),
	project: Schema.optional(Schema.NullOr(Id)),
	prompt: CodePrompt,
	/** Left out, the host's first model. */
	model: Schema.optional(CodeModel),
	/** The issue it works on: the issue lists it, and its pull request says it fixes it. */
	issue: Schema.optional(Schema.NullOr(Id)).pipe(Schema.withDecodingDefaultKey(Effect.undefined)),
	/** What it stops to ask its person before. Left out, nothing, as before it could ask. */
	asks: Schema.optional(CodeAsks),
	/** Where it starts from; left out, its project's base branch. */
	base: Schema.optional(StartFrom),
	/** Plan first: it may read and search, and proposes a plan; it changes nothing until its person approves it. */
	planFirst: Schema.optional(Schema.Boolean),
	/** Ask: it reads and answers, for the whole session; never with Plan first. */
	askOnly: Schema.optional(Schema.Boolean),
	/** The most it may spend; null for no limit. Left out, its project's. A person's to say. */
	spendLimit: Schema.optional(Schema.NullOr(SpendLimit)),
	/** How hard its agent thinks; null for the model's own. Left out, its project's. A person's to say. */
	effort: Schema.optional(Schema.NullOr(CodeEffort)),
	/** The files sent ahead of it, which its prompt goes with. */
	attached: Schema.optional(SentFiles),
	/** The project's tool servers its person left out of it (serverKey); left out, none. */
	without: Schema.optionalKey(LeftOut),
	/** The project's repositories its person left out of it; left out, none. Never the first. */
	withoutRepos: Schema.optionalKey(ReposLeftOut),
	/** The session of the caller's own it goes on from. */
	after: Schema.optionalKey(Id),
})

export type NewHostedSession = typeof NewHostedSession.Type

/**
 * A session made from a turn of another, to try another way. Nothing else is the caller's to say:
 * its project, its issue, its model and its limits are the first session's.
 */
export const NewFork = Schema.Struct({
	id: Id,
	title: CodeTitle,
	/** what to do from there */
	prompt: CodePrompt,
	from: ForkedFrom,
})

export type NewFork = typeof NewFork.Type

/** The machine a session is spoken to, stopped or ended on, and whether it is over there already. */
export interface Steered {
	readonly machine: string
	readonly over: boolean
}

/** A changed file its person may read, and the machine to ask for it. */
export interface PatchOf {
	readonly machine: string
	readonly file: WorkFile
}

export const CodeSessionFilter = Schema.Struct({
	/** Everyone's sessions, not only the caller's own. */
	everyone: Schema.optional(Schema.Boolean),
	/** Archived sessions too. */
	archived: Schema.optional(Schema.Boolean),
	project: Schema.optional(Schema.NullOr(Id)),
	/** Only the sessions that work on this issue. */
	issue: Schema.optional(Id),
})

export type CodeSessionFilter = typeof CodeSessionFilter.Type
