import {
	MachineTool,
	SessionPlace,
	SessionShown,
	SessionState,
	SessionWork,
	SHOWN_MOST,
	StartFailed,
	TerminalAddress,
	saidBeside,
	StandingDetail,
} from "./MachineWords.ts"
import { FILES_BACK, writeFilesBack } from "./FilesBack.ts"
import type { FilesBack } from "./FilesBack.ts"
import type { WorkFile } from "./MachineWords.ts"
import { Effect, Option, Schema, SchemaTransformation } from "effect"
import { MachineId } from "./Machines.ts"
import type { Machines } from "./Machines.ts"
import { personOnly } from "./People.ts"
import type { RecordType, Records } from "./Records.ts"
import { refusal } from "./Refused.ts"
import { SessionBase } from "./SessionBase.ts"
import { CodeEffort, limitStopAfter, LIMIT_STOPPED, LimitStop, SpendLimit } from "./SpendLimits.ts"
import { startFrom, StartFrom } from "./StartFrom.ts"
import { keepWith, KeptWith, KeptWithColumn, SentFiles } from "./SentWith.ts"
import { any, Flag, rows } from "./Sql.ts"
import type { Bind, Sql, Value } from "./Sql.ts"
import { Email, Id } from "./Values.ts"
import type { Actor, Page } from "./Values.ts"

/** What a session is called: its first words, until someone renames it. */
export const CodeTitle = Schema.String.check(
	Schema.isTrimmed(),
	Schema.isMinLength(1),
	Schema.isMaxLength(200),
)

/** The most files a person gives a session before it begins. */
export const START_FILES_MOST = 20
/** How long a file given to a session that never began is kept: a day. */
export const START_FILES_KEPT = 24 * 60 * 60 * 1000
/**
 * Where a file given to a session waits for its start: on the agents' host, for a session there, or
 * in Kira's own bucket, for one on a machine, which fetches it.
 */
export const FileKept = Schema.Literals(["host", "kira"])
export type FileKept = typeof FileKept.Type
/**
 * The files whose session will not take them any more: it never began. One in Kira's bucket is also
 * over once its machine has started the session, and has it, or could not.
 */
const HELD_OVER = `code_start_files.session NOT IN (SELECT id FROM code_sessions WHERE code_start_files.kept = 'host'
	OR (terminal IS NULL AND state IS NOT 'ended' AND archived = 0))`

/** What its coding agent is asked first, when the person wrote it in Kira. */
export const CodePrompt = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(100_000))

/**
 * The words a machine and Kira say to each other are in MachineWords, which
 * the wire's declaration of a machine's calls is written in: what a machine
 * sends cannot drift from what the board keeps.
 */

/** The coding agents a person runs on their own machine, with their own login. */
export const MachineHarness = MachineTool
export type MachineHarness = typeof MachineHarness.Type

/** The agent that runs a session on the agents' host, on the workspace's model keys. */
export const HOSTED_HARNESS = "pi"

/** Which coding agent runs a session: the host's, or a person's own tool on their machine. */
export const CodeHarness = Schema.Literals([HOSTED_HARNESS, ...MachineHarness.literals])
export type CodeHarness = typeof CodeHarness.Type

/** A coding agent's name as people know it. */
export const HARNESS_LABELS: Readonly<Record<CodeHarness, string>> = {
	pi: "Pi",
	"claude-code": "Claude Code",
	codex: "Codex",
	other: "Other command",
}

/**
 * What is said where a session or a bot is asked for and this workspace has no host: what is
 * missing and what to set, since on a new board whoever reads it is whoever runs it.
 */
export const NO_HOST =
	"This workspace has no agent service. Whoever runs it sets CHECKFU_URL and CHECKFU_API_KEY and deploys again; the README says how."

/** What leaves Kira for the host when a hosted session starts: said wherever one is started or agreed to. */
export const SENT_TO_HOST =
	"What is asked is sent to the agent service, and with a project its description and the titles of up to 200 of its issues."

/**
 * What a session with a repository may do there, said wherever one is started
 * or agreed to: a yes allows it. Kira does not know whether the host holds a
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
export const secretsFrom = (vaults: number, repo: string | null): string =>
	`It gets the secrets saved in ${vaults === 1 ? "1 vault" : `${vaults} vaults`} on the agent service${
		repo === null
			? ""
			: `, and with a GitHub token among them it can open a pull request on ${repo.slice("https://github.com/".length)}`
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
		"The Kira connector's output on that machine says more. Fix it there, then start a new session."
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
 * as one that ended before Kira kept why does ("Ended", and told as finished), so a new reason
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
const placed = (run: string, standing: CodeStanding | null): Life => {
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
const lifeOf = (stored: {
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
 * is no model. Kira holds what it is for and whose it is, never what happened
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

/** Where a forked session was made from: the session, and where in its events that turn ended. */
export const ForkedFrom = Schema.Struct({
	session: Id,
	at: Schema.Int.check(Schema.isGreaterThan(0)),
})
export type ForkedFrom = typeof ForkedFrom.Type

export const CodeSession = Schema.Struct({
	id: Id,
	owner: Email,
	...CodeSessionFields,
	/** Null when its terminal was opened bare. */
	prompt: Schema.NullOr(CodePrompt),
	/** what goes with its prompt: set when Kira wrote it (SentWith.ts); absent from an older server */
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
	/** Whether its person has looked over what it did, once it ended (ReviewedOnlyOnceEnded). */
	reviewed: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
	/** Where it starts from when not its project's base branch: a branch, or a pull request's own branch. */
	base: Schema.NullOr(SessionBase).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** The session it was made from and the turn of it, when it was forked; null for every other. */
	forked: Schema.NullOr(ForkedFrom).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** Whether its person keeps it at the top of their list. */
	pinned: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
	/**
	 * What it may do: `works`, as a session does; `plans_first`, started to plan first and not yet approved
	 * (it may only read, until its person approves); `only_asks`, started to Ask (it only reads, for the
	 * whole session, and nothing can give it more). One state, read from two columns in one place (`modeOf`).
	 */
	mode: SessionMode.pipe(Schema.withDecodingDefaultKey(Effect.succeed("works" as const))),
	/** Why it ended, once it has; null before, and for one that ended before Kira kept why. */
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
	/** The session whose changes it reviews, for one that is a review (CodeReviews.ts); null otherwise. */
	reviews: Schema.NullOr(Id).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** How many findings a review gave; null until it has, and for one that is not a review. */
	reviewFound: Schema.NullOr(Schema.Int).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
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
	/** Whether a team chat app's channel started it, and Kira took it up (ProjectChatApp.ts). */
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
		/** How many terminals it has on its machine besides its agent's; left out where it has none. */
		otherTerminals: Schema.optionalKey(Schema.Int),
	}),
)
export type CodeSessionListed = typeof CodeSessionListed.Type

/** A session to run in a terminal on one of the caller's own machines. */
export const NewCodeSession = Schema.Struct({
	id: Id,
	title: CodeTitle,
	project: Schema.optional(Schema.NullOr(Id)),
	machine: MachineId,
	harness: MachineHarness,
	/** What to ask its coding agent first, when the person wrote it in Kira. Left out, the terminal opens bare. */
	prompt: Schema.optional(CodePrompt),
	/** The issue it works on: the board checks it, tells the session of it and moves it on (Board.ts). */
	issue: Schema.optional(Schema.NullOr(Id)),
	/** Where it starts from; left out, its project's base branch. */
	base: Schema.optional(StartFrom),
})
export type NewCodeSession = typeof NewCodeSession.Type

/** A session to run on the agents' host. */
export const NewHostedSession = Schema.Struct({
	id: Id,
	title: CodeTitle,
	project: Schema.optional(Schema.NullOr(Id)),
	prompt: CodePrompt,
	/** Left out, the host's first model. */
	model: Schema.optional(CodeModel),
	/** The issue it works on: the board checks it and tells the session of it (Board.ts). */
	issue: Schema.optional(Schema.NullOr(Id)),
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
interface Steered {
	readonly machine: string
	readonly over: boolean
}

/** A changed file its person may read, and the machine to ask for it. */
export interface PatchOf {
	readonly machine: string
	readonly file: WorkFile
}

/** How to reach a session's terminal, and whether the caller may type into it. */
export const CodeTerminal = Schema.Struct({
	machine: MachineId,
	terminal: TerminalAddress,
	steer: Schema.Boolean,
})
export type CodeTerminal = typeof CodeTerminal.Type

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

/** A session as its row holds it: its life in three columns, and its mode in two flags. */
const stored = ({ life: _, mode: __, forked: ___, ...fields }: typeof CodeSession.fields) => ({
	...fields,
	terminal: Schema.NullOr(TerminalAddress),
	state: Schema.NullOr(CodeState),
	startFailed: Schema.NullOr(CodeStartFailed),
	checkfu: Schema.NullOr(HostedRun),
	failure: Schema.NullOr(HostedStartFailed),
	startWords: Schema.NullOr(Schema.String),
	archived: Flag,
	reviewed: Flag,
	pinned: Flag,
	fromApp: Flag,
	/** as JSON */
	base: Schema.NullOr(Schema.String),
	planning: Flag,
	askOnly: Flag,
	forkedFrom: Schema.NullOr(Schema.String),
	forkedAt: Schema.NullOr(Schema.Int),
	/** as JSON, both */
	doing: Schema.NullOr(Schema.String),
	place: Schema.NullOr(Schema.String),
})
const Row = Schema.Struct({ ...stored(CodeSession.fields), sentWith: KeptWithColumn })
const ListedRow = Schema.Struct(
	(({ prompt: _, sentWith: __, ...fields }) => fields)(stored(CodeSession.fields)),
)

/**
 * Read from what its machine last said of the setup (CodeSetup.ts), while it has not started and is
 * not to end. One that failed waits until its owner answered for that run; one that asks, until its
 * machine says it goes on.
 */
const SETUP_WAITS = `CASE WHEN terminal IS NULL AND state IS NULL AND end_asked_at IS NULL AND json_valid(setup)
	THEN CASE json_extract(setup, '$._tag')
		WHEN 'Asks' THEN 'asks'
		WHEN 'Failed' THEN CASE WHEN json_valid(setup_answer) AND json_extract(setup_answer, '$.run') = json_extract(setup, '$.run') THEN NULL ELSE 'failed' END
	END END AS setupWaits`

const COLUMNS = `${SETUP_WAITS}, id, owner, title, project, harness, machine, model, checkfu, failure, failure_words AS startWords, terminal, state, start_failed AS startFailed, asked_in AS askedIn, issue, ended_why AS endedWhy, end_asked_at AS endAskedAt, plan_done AS planDone, plan_all AS planAll, standing_detail AS doing, reviewed, pinned, planning, ask_only AS askOnly, forked_from AS forkedFrom, forked_at AS forkedAt, base, place, asks, reviews, review_found AS reviewFound, spend_limit, spend_limit_sent AS limitSent, effort, limit_stop AS limitStop, EXISTS (SELECT 1 FROM chat_app_sessions WHERE session = code_sessions.id) AS fromApp, archived, created_at AS createdAt, updated_at AS updatedAt`

/** Something said to a hosted session that waits for the host. */
const Unsaid = Schema.Struct({
	id: Schema.String,
	session: Schema.String,
	text: Schema.String,
	at: Schema.Int,
})
export type Unsaid = typeof Unsaid.Type

/** How long something said waits for the host before it is dropped: steering goes stale. */
export const SAY_WAITS = 60 * 60 * 1000

const HOUR = 60 * 60 * 1000
const DAY = 24 * HOUR

/**
 * How long a run on the host sits idle before it is said to be asleep. Nothing is written when it
 * does: asleep is idle for this long, and the host keeps its machine and files all the while. It
 * stops taking one of its person's slots, and a message wakes it.
 */
export const ASLEEP_AFTER = HOUR

/** Whether a run that has stood this way since `since` is asleep at `now`: idle for ASLEEP_AFTER. */
export const isAsleep = (standing: CodeStanding | null, since: number, now: number): boolean =>
	standing === "idle" && now - since >= ASLEEP_AFTER

/**
 * How long a run on the host may stand one way before it is ended (ActiveHasADeadline): an hour
 * at work, a day waiting on its person, 14 days idle (asleep after the first hour, and woken by a
 * message). At work or waiting it ran out of time; idle, it had finished. A run not seen to stand
 * any way yet counts as at work.
 */
export const DEADLINES: Readonly<
	Record<CodeStanding, { readonly after: number; readonly why: EndedWhy }>
> = {
	working: { after: HOUR, why: "timed_out" },
	waiting: { after: 24 * HOUR, why: "timed_out" },
	idle: { after: 14 * DAY, why: "finished" },
}

/**
 * How long a hosted turn that stopped to ask for a yes waits for its person to allow or deny it,
 * from when it stopped: it waits, and tells them it needs them. Unanswered by then, it is stopped.
 */
export const ASK_WAITS = HOUR

/** The deadline of a run standing this way since `since`: when it is due, and why it would end. */
export const deadlineOf = (
	standing: CodeStanding | null,
	since: number,
	/** its project's hours for a run at work, when it sets them: one otherwise */
	hours: number | null = null,
) => {
	const rule = DEADLINES[standing ?? "working"]
	const after = (standing ?? "working") === "working" ? (hours ?? 1) * HOUR : rule.after
	return { due: since + after, why: rule.why }
}

/** How many runs one person may have going on the host at once: more wait for one to end. */
export const HOSTED_SLOTS = 3
/** How many waiting sessions one look reads, the oldest first, to share out the free slots. */
const WAITING_LOOKED_AT = 200
/** A hosted session asked for, whose run the host has not been asked to start yet, nor failed to. */
const WAITS_TO_START =
	"bot IS NULL AND machine IS NULL AND checkfu IS NULL AND failure IS NULL AND archived = 0 AND prompt IS NOT NULL"

/** A run on the host that has not ended, whose deadline the clock checks with the host. */
const RUNS_ON_THE_HOST = `bot IS NULL AND machine IS NULL AND checkfu IS NOT NULL AND state IS NOT 'ended'`
/** When such a run is due, in SQL: since its row last moved, by how it stands. */
const DUE_SQL = `updated_at + CASE state WHEN 'waiting' THEN ${DEADLINES.waiting.after} WHEN 'idle' THEN ${DEADLINES.idle.after} ELSE COALESCE((SELECT session_hours FROM projects WHERE projects.id = code_sessions.project), 1) * ${HOUR} END`

/** Whom a change is for: the person, or the person an agent acts for. */
const personOf = (actor: Actor): string => actor.for ?? actor.by

/**
 * A session's seat, when a bot started it from a message: that bot, the thread the message is in
 * (its first message), and the person it is for. Null for a person's own, and for one asked in no
 * message.
 */
const seatOf = (
	sql: Sql,
	actor: Actor,
	askedIn: string | null,
): { readonly askedBy: string; readonly thread: string } | null => {
	if (askedIn === null || actor.kind !== "agent") {
		return null
	}
	const [found] = rows(
		sql,
		Schema.Struct({ thread: Schema.String }),
		"SELECT COALESCE(parent, id) AS thread FROM messages WHERE id = ?",
		askedIn,
	)
	return found === undefined ? null : { askedBy: actor.by, thread: found.thread }
}

/** Only the person who started a session, or an agent acting for them, may change it. */
const ownedBy = (owner: Value, actor: Actor) => {
	if (owner !== personOf(actor)) {
		throw refusal("NotYours")
	}
}

export const codeSessionType = (sql: Sql): RecordType => ({
	name: "code_session",
	table: "code_sessions",
	fields: {
		...CodeSessionFields,
		reviewed: Schema.Boolean,
		pinned: Schema.Boolean,
		main: Schema.Boolean,
		spend_limit: Schema.NullOr(SpendLimit),
	},
	facts: ["terminal", "checkfu", "failure", "said", "unsent", "ended_why", "asked_by", "thread"],
	check: (field, value, back = false) => {
		if (
			field === "project" &&
			typeof value === "string" &&
			!any(sql, "SELECT 1 FROM projects WHERE id = ? AND (archived = 0 OR ?)", value, back ? 1 : 0)
		) {
			throw refusal("NotFound", "There is no project like that to put this in.")
		}
	},
	mayChange: (record, actor, field) => {
		ownedBy(record["owner"] ?? null, actor)
		// what a person looked over is theirs to say: not a bot's, even for them
		if (field === "reviewed" && actor.kind !== "person") {
			throw refusal("PeopleOnly", "Only its person says they have looked a session over.")
		}
		// what is kept at the top of their list is theirs to say, not a bot's, even for them
		if (field === "pinned" && actor.kind !== "person") {
			throw refusal("PeopleOnly", "Only its person pins a session.")
		}
		// its person's money: no bot gives itself more of it, even for them
		if (field === "spend_limit" && actor.kind !== "person") {
			throw refusal("PeopleOnly", "Only its person sets how much a session may spend.")
		}
	},
	// looked over only once it is over: a session that ran, and ended
	checkChange: (before, field, to) => {
		// the agent service holds a session to its limit: one on a machine spends its person's own plan
		if (
			field === "spend_limit" &&
			(before["machine"] !== null || before["bot"] !== null || before["state"] === "ended")
		) {
			throw refusal(
				"BadInput",
				"Only a session on the agent service that is still going has a spending limit.",
			)
		}
		// a bot's conversation with a person is put away by Reset, which a new one then replaces: it
		// comes back only while none has been started since
		if (
			field === "main" &&
			to === true &&
			any(
				sql,
				"SELECT 1 FROM code_sessions WHERE bot = ? AND owner = ? AND main = 1 AND id <> ?",
				before["bot"] ?? null,
				before["owner"] ?? null,
				before["id"] ?? null,
			)
		) {
			throw refusal(
				"IdTaken",
				"A new conversation with this bot was started since, so this one stays among the earlier ones.",
			)
		}
		if (field === "archived" && to === true && before["main"] === 1) {
			throw refusal(
				"NotAllowedHere",
				"Reset the conversation instead: it is the bot's one conversation with you.",
			)
		}
		if (
			field === "reviewed" &&
			to === true &&
			!(before["state"] === "ended" && (before["checkfu"] !== null || before["terminal"] !== null))
		) {
			throw refusal("BadInput", "A session is looked over once it has ended.")
		}
	},
})

/** An archived session that still has something on its machine to end: its agent, a terminal, a run, its setup. */
const STILL_THERE = `(
	(end_asked_at IS NOT NULL AND terminal IS NOT NULL AND state IS NOT 'ended')
	OR EXISTS (SELECT 1 FROM code_terminals t WHERE t.session = code_sessions.id)
	OR EXISTS (SELECT 1 FROM code_script_runs r WHERE r.session = code_sessions.id
		AND CASE WHEN json_valid(r.state) THEN json_extract(r.state, '$._tag') END IS NOT 'Over')
	OR (terminal IS NULL AND state IS NOT 'ended' AND CASE WHEN json_valid(setup) THEN json_extract(setup, '$._tag') END IS 'Running')
)`

/** A row as a session: every row has a life. */
const readPlace = Schema.decodeUnknownOption(Schema.fromJsonString(SessionPlace))
const writePlace = Schema.encodeSync(Schema.fromJsonString(SessionPlace))
/** The place a row keeps; one that cannot be read as a place is none. */
const placeIn = (kept: string | null): SessionPlace | null =>
	kept === null ? null : Option.getOrNull(readPlace(kept))

const readDetail = Schema.decodeUnknownOption(Schema.fromJsonString(StandingDetail))
const writeDetail = Schema.encodeSync(Schema.fromJsonString(StandingDetail))
/** What a row keeps of how its agent stands, what it asks with it; one that cannot be read is none. */
const detailIn = (kept: string | null): StandingDetail | null =>
	kept === null ? null : Option.getOrNull(readDetail(kept))

const readBase = Schema.decodeUnknownOption(Schema.fromJsonString(SessionBase))
const writeBase = Schema.encodeSync(Schema.fromJsonString(SessionBase))
/** Where a row says it starts from; one that cannot be read is none: the project's base branch. */
const baseIn = (kept: string | null): SessionBase | null =>
	kept === null ? null : Option.getOrNull(readBase(kept))

const readWork = Schema.decodeUnknownOption(Schema.fromJsonString(SessionWork))
const writeWork = Schema.encodeSync(Schema.fromJsonString(SessionWork))
const readShown = Schema.decodeUnknownOption(Schema.fromJsonString(SessionShown))
const writeShown = Schema.encodeSync(Schema.fromJsonString(SessionShown))

export { SHOWN_MOST }

/**
 * Where in the workspace's bucket what a session's terminal showed is kept: one key a
 * session, so a later reading replaces the one before. It never leaves the server.
 */
export const shownKey = (id: string) => `terminals/${id}`

const sessionOf = <R extends typeof ListedRow.Type>({
	terminal,
	state,
	startFailed,
	checkfu,
	failure,
	planning,
	askOnly,
	forkedFrom,
	forkedAt,
	...row
}: R) => {
	const life = lifeOf({ machine: row.machine, terminal, state, startFailed, checkfu, failure })
	const doing = detailIn(row.doing)
	return [
		{
			...row,
			life,
			archived: row.archived === 1,
			fromApp: row.fromApp === 1,
			reviewed: row.reviewed === 1,
			pinned: row.pinned === 1,
			base: baseIn(row.base),
			forked:
				forkedFrom === null || forkedAt === null ? null : { session: forkedFrom, at: forkedAt },
			mode: modeOf(planning === 1, askOnly === 1),
			place: placeIn(row.place),
			// what it asks is never in a session as it is read: only `asksTo` puts it there
			doing: doing === null ? null : { ...doing, message: null },
		},
	]
}
export const makeCodeSessions = (
	sql: Sql,
	records: Records,
	machines: Machines,
	said: (line: string) => void = () => {},
) => {
	const type = codeSessionType(sql)
	const read = (id: string): CodeSession | undefined => {
		const [row] = rows(
			sql,
			Row,
			`SELECT ${COLUMNS}, prompt, sent_with AS sentWith FROM code_sessions WHERE id = ? AND bot IS NULL`,
			id,
		)
		return row === undefined ? undefined : sessionOf(row)[0]
	}
	/** How a session's agent stands as its row keeps it, with what it asks. */
	const detailKept = (id: string): string | null =>
		rows(
			sql,
			Schema.Struct({ detail: Schema.NullOr(Schema.String) }),
			"SELECT standing_detail AS detail FROM code_sessions WHERE id = ? AND bot IS NULL",
			id,
		)[0]?.detail ?? null
	const existing = (id: string): CodeSession => {
		const session = read(id)
		if (session === undefined) {
			throw refusal("NotFound")
		}
		return session
	}
	/**
	 * The hosted sessions waiting to start, oldest first, shared out by free slots: a person
	 * has HOSTED_SLOTS runs going at most, and theirs past that are queued until one ends.
	 * Tending starts the ready ones; screens say which are queued. One walk, so both agree.
	 */
	const allot = (now?: number) => {
		const free = new Map<string, number>()
		const ready: Array<typeof Row.Type> = []
		const queued = new Set<string>()
		for (const row of rows(
			sql,
			Row,
			`SELECT ${COLUMNS}, prompt, sent_with AS sentWith FROM code_sessions WHERE ${WAITS_TO_START}
			ORDER BY created_at, id LIMIT ?`,
			WAITING_LOOKED_AT,
		)) {
			const left = free.get(row.owner) ?? HOSTED_SLOTS - slotsTaken(row.owner, now)
			free.set(row.owner, left - 1)
			if (left > 0) {
				ready.push(row)
			} else {
				queued.add(row.id)
			}
		}
		return { ready, queued }
	}

	/**
	 * How many of a person's runs are going on the host: ended or not yet started ones are not,
	 * and, given the time, nor is one asleep (idle for ASLEEP_AFTER). Without it none sleeps.
	 */
	const slotsTaken = (owner: string, now?: number): number =>
		rows(
			sql,
			Schema.Struct({ taken: Schema.Int }),
			`SELECT COUNT(*) AS taken FROM code_sessions WHERE owner = ? AND ${RUNS_ON_THE_HOST}
			AND (state IS NOT 'idle' OR updated_at > ?)`,
			owner,
			// no time given: nothing is old enough to be asleep
			now === undefined ? -1 : now - ASLEEP_AFTER,
		)[0]?.taken ?? 0
	/**
	 * The session holding a seat now: not archived, not ended, not refused its start. A seat holds
	 * one session at a time (OneSessionPerSeat): asked again there, the bot reaches that one.
	 */
	const seated = (actor: Actor, askedIn: string | null): CodeSession | undefined => {
		const seat = seatOf(sql, actor, askedIn)
		if (seat === null) {
			return undefined
		}
		const [found] = rows(
			sql,
			Schema.Struct({ id: Schema.String }),
			`SELECT id FROM code_sessions
			WHERE thread = ? AND asked_by = ? AND owner = ? AND bot IS NULL AND archived = 0
				AND state IS NOT 'ended' AND failure IS NULL AND start_failed IS NULL
			ORDER BY created_at DESC, id DESC LIMIT 1`,
			seat.thread,
			seat.askedBy,
			personOf(actor),
		)
		return found === undefined ? undefined : read(found.id)
	}
	/** What a project gives its new sessions: a limit on what each spends, and how hard its agent thinks. */
	const givenBy = (project: string | null) =>
		rows(
			sql,
			Schema.Struct({ limit: Schema.NullOr(SpendLimit), effort: Schema.NullOr(CodeEffort) }),
			'SELECT spend_limit AS "limit", effort FROM projects WHERE id = ?',
			project,
		)[0] ?? { limit: null, effort: null }
	/**
	 * Whether something may be said to a session now, refused in words if not:
	 * only by its owner or their bot, only to a run on the host that has started
	 * and not ended.
	 */
	const sayable = (id: string, actor: Actor): void => {
		const found = existing(id)
		if (found.owner !== personOf(actor)) {
			throw refusal(
				"NotYours",
				"Only the person who started this session, or their bots, say anything to it.",
			)
		}
		if (found.archived) {
			throw refusal("Archived")
		}
		if (found.machine !== null) {
			throw refusal(
				"BadInput",
				"This session runs on a machine: only its person types in its terminal.",
			)
		}
		if (runIn(found.life) === null) {
			throw refusal("BadInput", "This session has no run yet. Say it once it has started.")
		}
		if (found.life._tag === "Ended") {
			throw refusal("BadInput", "This session has ended.")
		}
		if (found.limitStop !== null) {
			throw refusal("NotAllowedHere", LIMIT_STOPPED[found.limitStop])
		}
	}
	/** A fact about a hosted session's run, recorded once: what the host said. */
	const learned = (
		id: string,
		field: "checkfu" | "failure",
		to: string,
		actor: Actor,
		key: string,
	) =>
		existing(
			records.once(key, () => {
				const session = existing(id)
				ownedBy(session.owner, actor)
				if (session.archived) {
					throw refusal("Archived")
				}
				if (session.machine !== null) {
					throw refusal("BadInput")
				}
				const run = runIn(session.life)
				if (run !== null) {
					if (field === "checkfu" && run === to) {
						return id
					}
					throw refusal("IdTaken", "This session's run has already started.")
				}
				// Every failed start is recorded, the same reason again too: each is an attempt.
				records.set("code_session", id, field, to, actor, key)
				if (field === "checkfu" && session.life._tag === "NotStarted") {
					records.set("code_session", id, "failure", null, actor, `${key}:cleared`)
				}
				return id
			}),
		)

	return {
		/** The session a bot asked in this message's thread for its person already holds, if any. */
		seated,
		/**
		 * Starts a session in a terminal on one of the person's own machines.
		 * Only a person, and only on a machine that is theirs and still stands.
		 * The machine then starts its terminal and says which (see `placed`).
		 */
		start: (
			session: NewCodeSession,
			actor: Actor,
			key: string,
			/** The message that asked for it: the door's to say, having checked it; never a caller's word. */
			askedIn: string | null = null,
		): CodeSession =>
			existing(
				records.once(key, () => {
					if (!Schema.is(NewCodeSession)(session)) {
						throw refusal("BadInput")
					}
					// a person's own machine; or, for an agent, a standing machine of the person it acts for
					const mine =
						actor.kind === "agent"
							? machines.of(personOf(actor)).some((machine) => machine.id === session.machine)
							: machines.open(session.machine, actor).steer
					if (!mine) {
						throw refusal("NotYours", "A session runs on your own machine, not someone else's.")
					}
					const before = read(session.id)
					if (before !== undefined) {
						ownedBy(before.owner, actor)
						return before.id
					}
					// asked again in a seat that holds a session: that one, not a second
					const sitting = seated(actor, askedIn)
					if (sitting !== undefined) {
						return sitting.id
					}
					const seat = seatOf(sql, actor, askedIn)
					const project = session.project ?? null
					const prompt = session.prompt ?? null
					type.check?.("project", project)
					const base = startFrom(sql, project, session.base)
					sql.run(
						`INSERT INTO code_sessions (id, owner, title, prompt, project, harness, machine, asked_in, asked_by, thread, issue, base, created_at, updated_at)
						VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
						session.id,
						// an agent's session is its person's: it runs on their machine, with their tools
						personOf(actor),
						session.title,
						prompt,
						project,
						session.harness,
						session.machine,
						askedIn,
						seat?.askedBy ?? null,
						seat?.thread ?? null,
						session.issue ?? null,
						base === undefined ? null : writeBase(base),
						actor.at,
						actor.at,
					)
					records.created(
						"code_session",
						session.id,
						{
							title: session.title,
							project,
							harness: session.harness,
							machine: session.machine,
							...(base === undefined ? {} : { base: writeBase(base) }),
							...(session.issue === undefined || session.issue === null
								? {}
								: { issue: session.issue }),
						},
						actor,
						key,
					)
					return session.id
				}),
			),

		/**
		 * Starts a session on the agents' host, for the caller's person. Started
		 * again with the same id, it answers with the session; someone else's id
		 * is refused. The server then asks the host for a run and records what it
		 * answered (see `attach` and `fail`).
		 */
		host: (
			session: NewHostedSession,
			actor: Actor,
			key: string,
			/** The message that asked for it: the door's to say, having checked it; never a caller's word. */
			askedIn: string | null = null,
			/** The session whose changes it reviews: `review`'s to say, having checked it. */
			reviews: string | null = null,
		): CodeSession =>
			existing(
				records.once(key, () => {
					if (!Schema.is(NewHostedSession)(session)) {
						throw refusal("BadInput")
					}
					// asking is no work to plan, and a plan is never to be approved in a session that only reads
					if (session.askOnly === true && session.planFirst === true) {
						throw refusal("BadInput", "A session that only answers has no plan to approve.")
					}
					const before = read(session.id)
					if (before !== undefined) {
						ownedBy(before.owner, actor)
						return before.id
					}
					// asked again in a seat that holds a session: that one, not a second
					const sitting = seated(actor, askedIn)
					if (sitting !== undefined) {
						return sitting.id
					}
					const seat = seatOf(sql, actor, askedIn)
					const project = session.project ?? null
					type.check?.("project", project)
					const asks = session.asks ?? "never"
					if (
						actor.kind !== "person" &&
						(session.spendLimit !== undefined || session.effort !== undefined)
					) {
						throw refusal("PeopleOnly", "Only a person sets how much a session may spend.")
					}
					// what its person said, else what its project gives every session
					const given = givenBy(project)
					const limit = session.spendLimit === undefined ? given.limit : session.spendLimit
					const effort = session.effort === undefined ? given.effort : session.effort
					const base = startFrom(sql, project, session.base)
					sql.run(
						`INSERT INTO code_sessions (id, owner, title, prompt, project, harness, model, asked_in, asked_by, thread, issue, asks, base, planning, ask_only, reviews, spend_limit, effort, created_at, updated_at)
						VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
						session.id,
						personOf(actor),
						session.title,
						session.prompt,
						project,
						HOSTED_HARNESS,
						session.model ?? null,
						askedIn,
						seat?.askedBy ?? null,
						seat?.thread ?? null,
						session.issue ?? null,
						asks,
						base === undefined ? null : writeBase(base),
						session.planFirst === true ? 1 : 0,
						session.askOnly === true ? 1 : 0,
						reviews,
						limit,
						effort,
						actor.at,
						actor.at,
					)
					if (session.attached !== undefined && session.attached.length > 0) {
						keepWith(sql, session.id, { files: session.attached })
					}
					records.created(
						"code_session",
						session.id,
						{
							title: session.title,
							project,
							harness: HOSTED_HARNESS,
							model: session.model ?? null,
							...(session.issue === undefined || session.issue === null
								? {}
								: { issue: session.issue }),
							...(asks === "never" ? {} : { asks }),
							...(base === undefined ? {} : { base: writeBase(base) }),
							...(reviews === null ? {} : { reviews }),
							...(limit === null ? {} : { spend_limit: limit }),
							...(effort === null ? {} : { effort }),
						},
						actor,
						key,
					)
					return session.id
				}),
			),

		/**
		 * Makes a session from a turn of one of the caller's own on the host, to try another way: the
		 * first is left as it is. Its project, issue, model, base and limits (what it asks, plan first,
		 * Ask) are the first session's as they stand, never the caller's to choose. It starts, and
		 * waits for a free slot, as every session on the host does. A person's alone.
		 */
		fork: (fork: NewFork, actor: Actor, key: string): CodeSession =>
			existing(
				records.once(key, () => {
					if (!Schema.is(NewFork)(fork)) {
						throw refusal("BadInput")
					}
					if (actor.kind !== "person") {
						throw refusal("PeopleOnly", "Only its person forks a session.")
					}
					const before = read(fork.id)
					if (before !== undefined) {
						ownedBy(before.owner, actor)
						return before.id
					}
					const first = existing(fork.from.session)
					ownedBy(first.owner, actor)
					if (first.archived) {
						throw refusal("Archived")
					}
					if (first.machine !== null) {
						throw refusal("BadInput", "A session on a machine can't be forked.")
					}
					// a review has tools and rules of its own, which a fork of it would not be held to
					if (first.reviews !== null) {
						throw refusal("BadInput", "A review can't be forked. Ask for another one instead.")
					}
					if (runIn(first.life) === null) {
						throw refusal("BadInput", "This session has no run yet. Fork it once a turn has ended.")
					}
					type.check?.("project", first.project)
					sql.run(
						`INSERT INTO code_sessions (id, owner, title, prompt, project, harness, model, issue, asks, base, planning, ask_only, forked_from, forked_at, spend_limit, spend_limit_sent, effort, created_at, updated_at)
						VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
						fork.id,
						first.owner,
						fork.title,
						fork.prompt,
						first.project,
						HOSTED_HARNESS,
						first.model,
						first.issue,
						first.asks,
						first.base === null ? null : writeBase(first.base),
						first.mode === "plans_first" ? 1 : 0,
						first.mode === "only_asks" ? 1 : 0,
						first.id,
						fork.from.at,
						// the service copies the limit it holds: one changed since it was told is sent again
						first.spend_limit,
						first.limitSent,
						first.effort,
						actor.at,
						actor.at,
					)
					records.created(
						"code_session",
						fork.id,
						{
							title: fork.title,
							project: first.project,
							harness: HOSTED_HARNESS,
							model: first.model,
							forked_from: first.id,
							...(first.issue === null ? {} : { issue: first.issue }),
							...(first.asks === "never" ? {} : { asks: first.asks }),
							...(first.base === null ? {} : { base: writeBase(first.base) }),
							...(first.spend_limit === null ? {} : { spend_limit: first.spend_limit }),
							...(first.effort === null ? {} : { effort: first.effort }),
						},
						actor,
						key,
					)
					return fork.id
				}),
			),

		/**
		 * A session a chat app started on the host, taken up for the member whose channel it came by: with
		 * its run already named (the host made it), no prompt of Kira's, and nothing for Kira to start.
		 * Taken up again, it answers with the session it made. The server has checked whose channel it is.
		 */
		adopted: (
			session: {
				readonly id: string
				readonly title: string
				readonly project: string | null
				readonly run: string
				readonly model: string | null
			},
			actor: Actor,
			key: string,
		): CodeSession =>
			existing(
				records.once(key, () => {
					const before = rows(
						sql,
						Schema.Struct({ id: Schema.String }),
						"SELECT id FROM code_sessions WHERE checkfu = ?",
						session.run,
					)[0]
					if (before !== undefined) {
						return before.id
					}
					type.check?.("project", session.project)
					sql.run(
						`INSERT INTO code_sessions (id, owner, title, prompt, project, harness, model, checkfu, created_at, updated_at)
						VALUES (?, ?, ?, NULL, ?, ?, ?, ?, ?, ?)`,
						session.id,
						personOf(actor),
						session.title,
						session.project,
						HOSTED_HARNESS,
						session.model,
						session.run,
						actor.at,
						actor.at,
					)
					records.created(
						"code_session",
						session.id,
						{
							title: session.title,
							project: session.project,
							harness: HOSTED_HARNESS,
							model: session.model,
							checkfu: session.run,
						},
						actor,
						key,
					)
					return session.id
				}),
			),

		/**
		 * Keeps a file a person gave a session that has not begun: already where it waits, to be placed
		 * with it when it starts. Only a person, only for an id that belongs to no session yet, a
		 * file held once, and not too many.
		 */
		holdFile: (
			input: {
				readonly session: string
				readonly file: string
				readonly path: string
				readonly name: string
				readonly kept: FileKept
			},
			actor: Actor,
		): void =>
			sql.atomically(() => {
				if (actor.kind !== "person") {
					throw refusal("PeopleOnly")
				}
				if (read(input.session) !== undefined) {
					throw refusal("BadInput", "That session has begun: send the file in it.")
				}
				const person = personOf(actor)
				const [{ held = 0 } = {}] = rows(
					sql,
					Schema.Struct({ held: Schema.Int }),
					"SELECT count(*) AS held FROM code_start_files WHERE session = ? AND person = ?",
					input.session,
					person,
				)
				if (held >= START_FILES_MOST) {
					throw refusal("BadInput", `A session starts with ${START_FILES_MOST} files at most.`)
				}
				if (any(sql, "SELECT 1 FROM code_start_files WHERE file = ?", input.file)) {
					throw refusal("BadInput", "That file is already held.")
				}
				sql.run(
					"INSERT INTO code_start_files (session, person, file, path, name, kept, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
					input.session,
					person,
					input.file,
					input.path,
					input.name,
					input.kept,
					actor.at,
				)
			}),

		/** The files held in one place for a session by the person who starts it, in the order they came: nobody else's. */
		heldFiles: (
			session: string,
			person: string,
			kept: FileKept,
		): ReadonlyArray<{ readonly file: string; readonly path: string; readonly name: string }> =>
			rows(
				sql,
				Schema.Struct({ file: Schema.String, path: Schema.String, name: Schema.String }),
				"SELECT file, path, name FROM code_start_files WHERE session = ? AND person = ? AND kept = ? ORDER BY created_at, rowid",
				session,
				person,
				kept,
			),

		/**
		 * When files no session will take any more are next to go: a day after the oldest was given;
		 * null with none.
		 */
		nextHeldDue: (): number | null => {
			const [oldest] = rows(
				sql,
				Schema.Struct({ at: Schema.NullOr(Schema.Int) }),
				`SELECT MIN(created_at) AS at FROM code_start_files WHERE ${HELD_OVER}`,
			)
			return oldest === undefined || oldest.at === null ? null : oldest.at + START_FILES_KEPT
		},

		/** The held files no session will take any more that are a day old: to be removed from where they are. */
		staleHeldFiles: (
			now: number,
		): ReadonlyArray<{ readonly file: string; readonly kept: FileKept }> =>
			rows(
				sql,
				Schema.Struct({ file: Schema.String, kept: FileKept }),
				`SELECT file, kept FROM code_start_files WHERE created_at <= ? AND ${HELD_OVER} ORDER BY created_at LIMIT 100`,
				now - START_FILES_KEPT,
			),

		/** A held file is gone from where it was kept: it is forgotten here. */
		forgetHeld: (file: string): void => {
			sql.run("DELETE FROM code_start_files WHERE file = ?", file)
		},

		/**
		 * Its person approved the plan its agent proposed: it is no longer to plan first. The only way
		 * the flag clears (a message, a wake, a carry-on, a restart leave it as it is), once, for a session
		 * that has not yet been approved; a reading kept on the session, no line of history.
		 */
		planApproved: (id: string, at: number): CodeSession => {
			const session = existing(id)
			if (session.mode === "plans_first") {
				records.beat()
				sql.run("UPDATE code_sessions SET planning = 0, updated_at = ? WHERE id = ?", at, id)
			}
			return existing(id)
		},

		/**
		 * Its plan was turned down after it had been given its tools (an approval whose answer did not
		 * go): it is planning again, with the reading tools alone. Once more only a Approve ends it.
		 */
		planTurnedDown: (id: string, at: number): CodeSession => {
			const session = existing(id)
			// only a session that works can be set to plan again, and never one that only asks
			if (session.mode === "works") {
				records.beat()
				sql.run("UPDATE code_sessions SET planning = 1, updated_at = ? WHERE id = ?", at, id)
			}
			return existing(id)
		},

		/** Its run started on the host: one run, never another. */
		attach: (id: string, run: string, actor: Actor, key: string): CodeSession =>
			learned(id, "checkfu", run, actor, key),

		/** Its run did not start. Each failed attempt is a line of history; the session may be started again. */
		fail: (
			id: string,
			failure: HostedStartFailed,
			actor: Actor,
			key: string,
			/** the agent service's own words for a refusal, as `hostWordsOf` left them */
			words: string | null = null,
		): CodeSession => {
			const failed = learned(id, "failure", failure, actor, key)
			sql.run("UPDATE code_sessions SET failure_words = ? WHERE id = ?", words, id)
			return { ...failed, startWords: words }
		},

		/**
		 * The host said a session's run is over. A reading, as a machine's word
		 * on its terminal is: kept on the session, no line of history. Said
		 * again it changes nothing. Only of a hosted session that has its run.
		 */
		finished: (id: string, at: number, why: EndedWhy): CodeSession => {
			const session = existing(id)
			if (runIn(session.life) === null) {
				throw refusal(
					"BadInput",
					"Only a session with a run on the host can be said to have ended.",
				)
			}
			if (session.life._tag !== "Ended") {
				records.beat()
				// why it ended is said this once: ended, it stays ended for the reason it first gave
				sql.run(
					"UPDATE code_sessions SET state = 'ended', ended_why = ?, updated_at = ? WHERE id = ?",
					why,
					at,
					id,
				)
			}
			return existing(id)
		},

		/**
		 * How a hosted session's agent stands, as the server saw it on the host:
		 * a reading, as `finished` is. Kept on the session with its time, no
		 * line of history; said again it changes nothing. Only the server says
		 * it, and only of a hosted session whose run has not ended.
		 */
		/**
		 * The soonest a run on the host may be past its deadline, by when its row last moved; null
		 * with none running. The host then says how its run truly stands (see `overdue`).
		 */
		nextDeadline: (): number | null =>
			rows(
				sql,
				Schema.Struct({ due: Schema.NullOr(Schema.Int) }),
				`SELECT MIN(${DUE_SQL}) AS due FROM code_sessions WHERE ${RUNS_ON_THE_HOST}`,
			)[0]?.due ?? null,

		/** Runs on the host whose deadline has come by `now`, as far as the board knows: the oldest first. */
		overdue: (now: number, take: number): ReadonlyArray<CodeSession> =>
			rows(
				sql,
				Row,
				`SELECT ${COLUMNS}, prompt, sent_with AS sentWith FROM code_sessions
				WHERE ${RUNS_ON_THE_HOST} AND ${DUE_SQL} <= ?
				ORDER BY updated_at, id LIMIT ?`,
				now,
				take,
			).flatMap(sessionOf),

		/**
		 * The host said its run last moved at `at`: its deadline counts from then. A reading, as
		 * `stood` is; never earlier than the row already says.
		 */
		heard: (id: string, at: number): void => {
			sql.run(
				`UPDATE code_sessions SET updated_at = ? WHERE id = ? AND ${RUNS_ON_THE_HOST} AND updated_at < ?`,
				at,
				id,
				at,
			)
		},

		/**
		 * How far the agent's plan is: written only when the numbers change, and without moving the
		 * row's time, which counts from when its run last moved.
		 */
		planned: (id: string, done: number, all: number): void => {
			const changed = sql.all(
				"SELECT 1 AS yes FROM code_sessions WHERE id = ? AND (plan_done IS NOT ? OR plan_all IS NOT ?)",
				id,
				done,
				all,
			)
			if (changed.length > 0) {
				records.beat()
				sql.run("UPDATE code_sessions SET plan_done = ?, plan_all = ? WHERE id = ?", done, all, id)
			}
		},

		stood: (
			id: string,
			standing: CodeStanding,
			at: number,
			/** at rest: what the host said its turn ended for, and when it said so */
			ended?: { readonly stop: LimitStop | null; readonly at: number },
		): CodeSession => {
			const session = existing(id)
			if (!isLive(session.life)) {
				throw refusal(
					"BadInput",
					"Only a session with a run on the host that has not ended stands some way.",
				)
			}
			const stop = limitStopAfter(session, {
				standing,
				hasLimit: session.spend_limit !== null,
				ended:
					ended === undefined
						? undefined
						: { stop: ended.stop, since: ended.at > session.updatedAt },
			})
			if (standingIn(session.life) !== standing || stop !== session.limitStop) {
				records.beat()
				sql.run(
					"UPDATE code_sessions SET state = ?, limit_stop = ?, updated_at = ? WHERE id = ?",
					standing,
					stop,
					at,
					id,
				)
			}
			return existing(id)
		},

		/**
		 * The hosted sessions that wait for a run: started, with no run and no
		 * failed start, the oldest first. Whoever holds the board asks the host
		 * for each one's run; one whose start failed waits for `retry` instead.
		 */
		unstarted: (take: number, now?: number): ReadonlyArray<CodeSession> =>
			allot(now).ready.slice(0, take).flatMap(sessionOf),

		/**
		 * The sessions whose run is going on the host, the longest unmoved first: what whoever
		 * holds the board asks the host about, to keep how each stands.
		 */
		live: (take: number): ReadonlyArray<CodeSession> =>
			rows(
				sql,
				Row,
				`SELECT ${COLUMNS}, prompt, sent_with AS sentWith FROM code_sessions
				WHERE ${RUNS_ON_THE_HOST} ORDER BY updated_at, id LIMIT ?`,
				take,
			).flatMap(sessionOf),

		/** The session whose run on the host is this one, while that run is going on: what a call from the host names. */
		onRun: (run: string): CodeSession | undefined =>
			rows(
				sql,
				Row,
				`SELECT ${COLUMNS}, prompt, sent_with AS sentWith FROM code_sessions WHERE ${RUNS_ON_THE_HOST} AND checkfu = ?`,
				run,
			).flatMap(sessionOf)[0],

		/** Whether Kira holds a session for this run on the host, live or over: a run it has no row for is not its own. */
		heldRun: (run: string): boolean =>
			rows(
				sql,
				Schema.Struct({ one: Schema.Int }),
				"SELECT 1 AS one FROM code_sessions WHERE checkfu = ?",
				run,
			).length > 0,

		/** Whether a session waits to start because its person already has all their runs going. */
		waitsForSlot: (id: string, now?: number): boolean => allot(now).queued.has(id),

		/** How many of a person's runs are going on the host now: of HOSTED_SLOTS. */
		slotsTaken: (owner: string, now?: number): number => slotsTaken(owner, now),

		/**
		 * Something said to a hosted session's agent after it started, by its
		 * owner's bot: kept only until whoever holds the board sends it to the
		 * host. Its history says who said something and when, never what.
		 */
		say: (
			session: string,
			say: { readonly id: string; readonly text: string },
			actor: Actor,
			key: string,
		): CodeSession =>
			existing(
				records.once(key, () => {
					sayable(session, actor)
					sql.run(
						"INSERT INTO code_says (id, session, text, at) VALUES (?, ?, ?, ?)",
						say.id,
						session,
						say.text,
						actor.at,
					)
					records.set("code_session", session, "said", actor.at, actor, key)
					return session
				}),
			),

		sayable,

		/**
		 * Its files were put back to before a turn on the host, or that was undone: kept in its
		 * history alone. Its person's own doing, never an agent's.
		 */
		filesPutBack: (session: string, done: FilesBack, actor: Actor, key: string): CodeSession =>
			existing(
				records.once(key, () => {
					if (actor.kind !== "person") {
						throw refusal("PeopleOnly", "Only its person puts a session's files back.")
					}
					ownedBy(existing(session).owner, actor)
					records.noted("code_session", session, FILES_BACK, null, writeFilesBack(done), actor, key)
					return session
				}),
			),

		/** What waits to be sent to the host, the oldest first, with when it was said. */
		unsaid: (take: number): ReadonlyArray<Unsaid> =>
			rows(
				sql,
				Unsaid,
				"SELECT id, session, text, at FROM code_says ORDER BY at, id LIMIT ?",
				take,
			),

		/** The host took it: it is gone from the board. */
		sent: (say: string): void => {
			sql.run("DELETE FROM code_says WHERE id = ?", say)
		},

		/**
		 * It will not be sent: it waited too long for the host, or its session
		 * ended or went. Gone from the board, with a line in the session's
		 * history that something said was not sent, if the session is still there.
		 */
		dropped: (say: string, actor: Actor): void => {
			const [row] = rows(
				sql,
				Unsaid,
				"SELECT id, session, text, at FROM code_says WHERE id = ?",
				say,
			)
			if (row === undefined) {
				return
			}
			records.once(`unsent:${say}`, () => {
				sql.run("DELETE FROM code_says WHERE id = ?", say)
				if (read(row.session) !== undefined) {
					records.set("code_session", row.session, "unsent", actor.at, actor, `unsent:${say}`)
				}
				return say
			})
		},

		/**
		 * Its owner starts its run again after a failed start: the failure is
		 * put away, so the session waits for a run as a new one does.
		 */
		retry: (id: string, actor: Actor, key: string): CodeSession => {
			const session = existing(id)
			ownedBy(session.owner, actor)
			if (session.archived) {
				throw refusal("Archived")
			}
			if (session.machine !== null) {
				throw refusal("BadInput", "A session on a machine is started by its machine.")
			}
			if (runIn(session.life) !== null) {
				throw refusal("IdTaken", "This session's run has already started.")
			}
			if (session.life._tag !== "NotStarted" || session.prompt === null) {
				throw refusal("BadInput", "This session is still starting.")
			}
			records.once(key, () => {
				records.set("code_session", id, "failure", null, actor, key)
				sql.run("UPDATE code_sessions SET failure_words = NULL WHERE id = ?", id)
				return id
			})
			return existing(id)
		},

		/** Its machine started its terminal: one terminal, never another. */
		placed: (id: string, terminal: string, actor: Actor, key: string): CodeSession =>
			existing(
				records.once(key, () => {
					const session = existing(id)
					ownedBy(session.owner, actor)
					// a session on the host has no machine to give it a terminal
					if (session.machine === null || !Schema.is(TerminalAddress)(terminal)) {
						throw refusal("BadInput")
					}
					switch (session.life._tag) {
						case "Starting":
							records.set("code_session", id, "terminal", terminal, actor, key)
							return id
						// said not to have started: there is no terminal to give it now. One on the
						// host was refused above, having no machine.
						case "NotStarted":
						case "Started":
						case "Working":
						case "Waiting":
						case "Idle":
						case "Ended":
							throw refusal("BadInput")
						case "Terminal":
						case "Closed":
							if (session.life.terminal !== terminal) {
								throw refusal("IdTaken", "This session already has its terminal.")
							}
							return id
					}
				}),
			),

		/**
		 * Its machine says how its coding agent stands. A reading, not a change
		 * anyone made: it is kept on the session and writes no history. Once a
		 * session has ended it stays ended.
		 */
		told: (
			id: string,
			state: CodeState,
			actor: Actor,
			at: number,
			/** Why it could not start, said with "ended" before there is a terminal; a machine that says none means "other". */
			why?: CodeStartFailed,
			/** What the standing alone does not say; a machine that says none leaves none. */
			detail?: StandingDetail,
		): CodeSession => {
			const session = existing(id)
			ownedBy(session.owner, actor)
			// a session on the host has no machine to say how it stands
			if (session.machine === null || !Schema.is(CodeState)(state)) {
				throw refusal("BadInput")
			}
			if (
				detail !== undefined &&
				(!Schema.is(StandingDetail)(detail) || !saidBeside(state, detail))
			) {
				throw refusal("BadInput")
			}
			const kept = detail === undefined ? null : writeDetail(detail)
			// only a state that differs is written, and only then do pages read again
			const say = (startFailed: CodeStartFailed | null) => {
				records.beat()
				sql.run(
					"UPDATE code_sessions SET state = ?, standing_detail = ?, start_failed = ?, ended_why = ?, updated_at = ? WHERE id = ?",
					state,
					kept,
					startFailed,
					// its machine says only that its terminal is over: that its owner asked for it is known here
					state === "ended" && session.endAskedAt !== null ? "stopped" : session.endedWhy,
					at,
					id,
				)
			}
			switch (session.life._tag) {
				// before its terminal, the one thing a machine can say is that it could not start it
				case "Starting":
					if (state !== "ended") {
						throw refusal("BadInput")
					}
					say(why ?? "other")
					break
				case "NotStarted":
					if (state !== "ended") {
						throw refusal("BadInput")
					}
					break
				case "Terminal":
					if (state !== session.life.standing || kept !== detailKept(id)) {
						say(null)
					}
					break
				// once closed it stays closed; one on the host was refused above, having no machine
				case "Closed":
				case "Started":
				case "Working":
				case "Waiting":
				case "Idle":
				case "Ended":
					break
			}
			return existing(id)
		},

		/**
		 * Sessions as one reader is answered them: what the agent of each one that is theirs asks is
		 * put with it. It may quote a command or a path from its person's computer, so nobody else
		 * is answered it, and never an agent: the rule of `patchOf`.
		 */
		asksTo: <S extends Pick<CodeSession, "id" | "owner" | "doing">>(session: S, actor: Actor): S =>
			session.doing === null || actor.kind !== "person" || actor.by !== session.owner
				? session
				: { ...session, doing: detailIn(detailKept(session.id)) },

		/**
		 * Its machine says where on its disk it works: the folder, a worktree of its own, or
		 * that its empty worktree was removed. A reading, as `told` is: kept on the session,
		 * no history. Said at any time in its life, since what is kept is known only at its end.
		 */
		housed: (id: string, place: SessionPlace, actor: Actor): CodeSession => {
			const session = existing(id)
			ownedBy(session.owner, actor)
			// a session on the host has no machine to say where it works
			if (session.machine === null || !Schema.is(SessionPlace)(place)) {
				throw refusal("BadInput")
			}
			const kept = writePlace(place)
			if (session.place === null || writePlace(session.place) !== kept) {
				records.beat()
				sql.run("UPDATE code_sessions SET place = ? WHERE id = ?", kept, id)
			}
			return existing(id)
		},

		/**
		 * Its machine says what its work changed in its worktree: files and line counts, never
		 * what a file holds. A reading, as `housed` is: the latest is kept, no history. Kept
		 * apart from the session itself, so a list of sessions never carries two hundred files.
		 */
		worked: (id: string, work: SessionWork, actor: Actor): SessionWork => {
			const session = existing(id)
			ownedBy(session.owner, actor)
			// a session on the host has no machine to say what it changed: its feed does
			if (session.machine === null || !Schema.is(SessionWork)(work)) {
				throw refusal("BadInput")
			}
			const kept = writeWork(work)
			const [row] = rows(
				sql,
				Schema.Struct({ work: Schema.NullOr(Schema.String) }),
				"SELECT work FROM code_sessions WHERE id = ? AND bot IS NULL",
				id,
			)
			if (row?.work !== kept) {
				records.beat()
				sql.run("UPDATE code_sessions SET work = ? WHERE id = ? AND bot IS NULL", kept, id)
			}
			return work
		},

		/**
		 * Its machine sent what its terminal showed: the board says under which key the bytes
		 * are kept, and keeps how many and when. Never the text. A reading, as `worked` is: the
		 * latest replaces the one before. Nothing more is kept of a session put away.
		 */
		showed: (id: string, size: number, at: number, actor: Actor) => {
			const session = existing(id)
			ownedBy(session.owner, actor)
			if (session.archived) {
				throw refusal("NotFound")
			}
			// a session on the host has no terminal: its feed is what it showed
			if (session.machine === null || !Number.isInteger(size) || size < 1 || size > SHOWN_MOST) {
				throw refusal("BadInput")
			}
			const [row] = rows(
				sql,
				Schema.Struct({ shown: Schema.NullOr(Schema.String) }),
				"SELECT shown FROM code_sessions WHERE id = ? AND bot IS NULL",
				id,
			)
			const before =
				row === undefined || row.shown === null ? null : Option.getOrNull(readShown(row.shown))
			// pages hear of it when there is something where there was nothing, or more of it
			if (before?.size !== size) {
				records.beat()
			}
			sql.run(
				"UPDATE code_sessions SET shown = ? WHERE id = ? AND bot IS NULL",
				writeShown({ size, at }),
				id,
			)
			return { key: shownKey(id), size, at }
		},

		/** What is kept of what a session's terminal showed; null when nothing is, and on the host. */
		shown: (id: string): SessionShown | null => {
			const [row] = rows(
				sql,
				Schema.Struct({ shown: Schema.NullOr(Schema.String) }),
				"SELECT shown FROM code_sessions WHERE id = ? AND bot IS NULL",
				id,
			)
			return row === undefined || row.shown === null ? null : Option.getOrNull(readShown(row.shown))
		},

		/**
		 * Where to read what a session's terminal showed, for whoever may watch its terminal:
		 * anyone in the workspace, never an agent, and nobody once the session is put away or
		 * its machine was revoked. The same gate as `terminalOf`.
		 */
		shownOf: (id: string, actor: Actor) => {
			personOnly("Machine", actor)
			const session = read(id)
			if (session === undefined || session.machine === null || session.archived) {
				throw refusal("NotFound")
			}
			// kept until its session is archived, whatever became of its machine: one since
			// disconnected has no terminal to open, and what its sessions showed is still read
			const [row] = rows(
				sql,
				Schema.Struct({ shown: Schema.NullOr(Schema.String) }),
				"SELECT shown FROM code_sessions WHERE id = ? AND bot IS NULL",
				id,
			)
			const kept =
				row === undefined || row.shown === null ? null : Option.getOrNull(readShown(row.shown))
			if (kept === null) {
				throw refusal("NotFound", "Nothing this session's terminal showed was kept.")
			}
			return { key: shownKey(id), size: kept.size }
		},

		/**
		 * The sessions put away that still have bytes in the bucket: what a terminal showed is
		 * kept until its session is archived. The server deletes the bytes, then says so.
		 */
		shownGone: (): ReadonlyArray<{ readonly id: string; readonly key: string }> =>
			rows(
				sql,
				Schema.Struct({ id: Schema.String }),
				"SELECT id FROM code_sessions WHERE archived = 1 AND shown IS NOT NULL AND bot IS NULL ORDER BY id",
			).map(({ id }) => ({ id, key: shownKey(id) })),

		/** Their bytes are deleted: the board forgets it kept any. */
		shownSwept: (ids: ReadonlyArray<string>): void => {
			for (const id of ids) {
				sql.run(
					"UPDATE code_sessions SET shown = NULL WHERE id = ? AND archived = 1 AND bot IS NULL",
					id,
				)
			}
		},

		/** What a session on a machine changed, as its machine last said; null before it has, and on the host. */
		work: (id: string): SessionWork | null => {
			const [row] = rows(
				sql,
				Schema.Struct({ work: Schema.NullOr(Schema.String) }),
				"SELECT work FROM code_sessions WHERE id = ? AND bot IS NULL",
				id,
			)
			return row === undefined || row.work === null ? null : Option.getOrNull(readWork(row.work))
		},

		/**
		 * Whether this person may read one changed file of a session from its machine, and
		 * which machine to ask: only the person who owns both the session and the machine,
		 * since it reads a file off a person's own computer. Never an agent, never once the
		 * session is put away or its machine revoked, and only a file its machine itself said
		 * the session's work changed: a path is no way to read anything else there.
		 */
		patchOf: (id: string, path: string, actor: Actor): PatchOf => {
			personOnly("Machine", actor)
			const session = read(id)
			if (session === undefined || session.machine === null || session.archived) {
				throw refusal("NotFound")
			}
			const { machine, steer } = machines.open(session.machine, actor)
			if (!steer || session.owner !== actor.by) {
				throw refusal(
					"NotYours",
					"Only the person whose session and machine this is reads a file from that machine.",
				)
			}
			if (session.place?._tag !== "Worktree") {
				throw refusal("Unavailable", "This session has no worktree of its own to read from.")
			}
			const [row] = rows(
				sql,
				Schema.Struct({ work: Schema.NullOr(Schema.String) }),
				"SELECT work FROM code_sessions WHERE id = ? AND bot IS NULL",
				id,
			)
			const work =
				row === undefined || row.work === null ? null : Option.getOrNull(readWork(row.work))
			const file = work?.files.find((each) => each.path === path)
			if (file === undefined) {
				throw refusal("NotFound", "That file is not among what this session's work changed.")
			}
			return { machine: machine.id, file }
		},

		/**
		 * The one way to a terminal: through its session. Anyone in the
		 * workspace may watch; only the person who owns both the session and
		 * its machine may type. A terminal that is no session's has no way in,
		 * and a session whose machine was revoked is closed to everyone.
		 */
		terminalOf: (id: string, actor: Actor): CodeTerminal => {
			// a person's to ask, never an agent's: refused before anything is said of the session
			personOnly("Machine", actor)
			const session = read(id)
			// an archived session is put away: nobody looks at its terminal
			if (session === undefined || session.machine === null || session.archived) {
				throw refusal("NotFound")
			}
			const { machine, steer } = machines.open(session.machine, actor)
			const terminal = terminalIn(session.life)
			if (terminal === null) {
				throw refusal("Unavailable", "This session's terminal is still starting.")
			}
			return {
				machine: machine.id,
				terminal,
				steer: steer && session.owner === actor.by,
			}
		},

		/**
		 * A session on the caller's own machine, to speak to, stop or end: only the person who owns
		 * both. Its terminal is running, or over; one still waiting for it has nothing to stop.
		 */
		steered: (
			id: string,
			actor: Actor,
			/** what is said of one that has no terminal yet */
			unplaced = "This session has no terminal yet. Archive it instead.",
		): Steered => {
			personOnly("Machine", actor)
			const session = read(id)
			if (session === undefined || session.machine === null || session.archived) {
				throw refusal("NotFound")
			}
			if (session.owner !== actor.by || !machines.open(session.machine, actor).steer) {
				throw refusal(
					"NotYours",
					"Only the person whose session and machine this is speaks to it, stops it or ends it.",
				)
			}
			if (session.life._tag !== "Terminal" && session.life._tag !== "Closed") {
				throw refusal("Unavailable", unplaced)
			}
			return { machine: session.machine, over: isOver(session.life) }
		},

		/**
		 * Its owner asks for it to end. Kept on the session until its machine says it is over, so a
		 * machine that is away hears it when it is back; asked again it changes nothing.
		 */
		askEnd: (id: string, at: number): void => {
			records.beat()
			sql.run(
				"UPDATE code_sessions SET end_asked_at = ? WHERE id = ? AND machine IS NOT NULL AND end_asked_at IS NULL AND state IS NOT 'ended'",
				at,
				id,
			)
		},

		/**
		 * The live sessions on a machine, oldest first, for the machine's own line:
		 * the terminals it is to start, and the ones it may show. One archived while its
		 * terminals were open, or its setup script ran, is among them until its machine has closed them all.
		 */
		onMachine: (machine: string): ReadonlyArray<CodeSession> =>
			rows(
				sql,
				Row,
				`SELECT ${COLUMNS}, prompt, sent_with AS sentWith FROM code_sessions WHERE machine = ? AND bot IS NULL
					AND (archived = 0 OR ${STILL_THERE})
				ORDER BY created_at, id`,
				machine,
			).flatMap(sessionOf),

		/**
		 * The archived sessions with a worktree still on this machine, and nothing running there: for
		 * it to save and remove. One it has put away is said so in its place, and leaves this list.
		 */
		archivedOn: (machine: string): ReadonlyArray<string> =>
			rows(
				sql,
				Schema.Struct({ id: Schema.String }),
				`SELECT id FROM code_sessions WHERE machine = ? AND archived = 1 AND bot IS NULL
					AND (terminal IS NULL OR state = 'ended')
					AND NOT ${STILL_THERE}
					AND CASE WHEN json_valid(place) THEN json_extract(place, '$._tag') END = 'Worktree'
				ORDER BY id`,
				machine,
			).map(({ id }) => id),

		/**
		 * The sessions asked for in these messages, oldest first, each with
		 * the message it was asked in: what a thread shows under that message.
		 * Archived sessions are left out, as they are from every list.
		 */
		askedIn: (
			messages: ReadonlyArray<string>,
		): ReadonlyArray<{ readonly message: string; readonly session: string }> =>
			rows(
				sql,
				Schema.Struct({ message: Schema.String, session: Schema.String }),
				`SELECT asked_in AS message, id AS session FROM code_sessions
				WHERE archived = 0 AND bot IS NULL
					AND asked_in IN (SELECT value FROM json_each(?))
				ORDER BY created_at, id`,
				JSON.stringify(messages),
			),

		/**
		 * Every live session on a machine that still stands, with its terminal
		 * once it has one. What the server reads after each change: a session with
		 * no terminal is owed one, and a line to a session no longer here is closed.
		 */
		liveOnMachines: (): ReadonlyArray<{
			readonly session: string
			readonly machine: string
			readonly terminal: string | null
		}> =>
			rows(
				sql,
				Schema.Struct({
					session: Schema.String,
					machine: Schema.String,
					terminal: Schema.NullOr(Schema.String),
				}),
				`SELECT s.id AS session, s.machine, s.terminal FROM code_sessions s
				JOIN machines m ON m.id = s.machine AND m.revoked_at IS NULL
				WHERE s.archived = 0 AND s.bot IS NULL ORDER BY s.created_at, s.id`,
			),

		/** Renames, moves, archives or restores; see `Records.edit`. Only its owner. */
		edit: (
			id: string,
			field: CodeSessionField,
			was: Value,
			to: Value,
			actor: Actor,
			key: string,
		): CodeSession =>
			existing(
				records.once(key, () => {
					records.edit("code_session", id, field, was, to, actor, key)
					return id
				}),
			),

		get: (id: string) => read(id),

		/** A page of sessions, newest first: one person's, or everyone's when `owner` is null. */
		list: (
			owner: string | null,
			filter: CodeSessionFilter,
			page: { readonly after?: string; readonly take: number },
			/** the time, to tell which runs are asleep: those do not hold a slot */
			now?: number,
		): Page<CodeSessionListed> => {
			// a chat with a bot is a session too, shown with its bot rather than among Code's
			const where: Array<string> = ["bot IS NULL"]
			const binds: Array<Bind> = []
			if (owner !== null) {
				where.push("owner = ?")
				binds.push(owner)
			}
			if (filter.archived !== true) {
				where.push("archived = 0")
			}
			if (filter.project === null) {
				where.push("project IS NULL")
			} else if (filter.project !== undefined) {
				where.push("project = ?")
				binds.push(filter.project)
			}
			if (filter.issue !== undefined) {
				where.push("issue = ?")
				binds.push(filter.issue)
			}
			if (page.after !== undefined) {
				const [at, ...id] = page.after.split(":")
				where.push("(created_at, id) < (?, ?)")
				binds.push(Number(at), id.join(":"))
			}
			const listed = rows(
				sql,
				ListedRow,
				`SELECT ${COLUMNS} FROM code_sessions WHERE ${where.join(" AND ")}
				ORDER BY created_at DESC, id DESC LIMIT ?`,
				...binds,
				page.take + 1,
			)
			const held = listed.slice(0, page.take)
			const last = held.at(-1)
			const { queued } = allot(now)
			const sessions: ReadonlyArray<Omit<CodeSessionListed, "waitsForSlot">> =
				held.flatMap(sessionOf)
			return {
				entries: sessions.map((session) => ({ ...session, waitsForSlot: queued.has(session.id) })),
				cursor:
					listed.length > page.take && last !== undefined ? `${last.createdAt}:${last.id}` : null,
			}
		},
	}
}
export type CodeSessions = ReturnType<typeof makeCodeSessions>
