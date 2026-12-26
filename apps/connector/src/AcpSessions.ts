import type { Attempt, NotGiven } from "./Deliveries.ts"
import { AttachedItem, KiraNote } from "@kira/wire/Machine"
import type { ModeOutcome } from "@kira/wire/Machine"
import type {
	AgentOptions,
	BotHeld,
	MachineSession,
	PlanLimit,
	SessionState,
} from "@kira/wire/MachineApi"
import {
	NEVER_BEGUN,
	CodeEvent,
	isHeldBack,
	MACHINE_EVENTS_MOST,
	MACHINE_BODY_MOST,
} from "@kira/wire/MachineApi"
import type * as Cause from "effect/Cause"
import * as Clock from "effect/Clock"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Fiber from "effect/Fiber"
import * as FileSystem from "effect/FileSystem"
import type * as Option from "effect/Option"
import * as Queue from "effect/Queue"
import * as Ref from "effect/Ref"
import * as Schema from "effect/Schema"
import type { Scope } from "effect/Scope"
import * as Semaphore from "effect/Semaphore"
import * as Stream from "effect/Stream"
import type { PlatformError } from "effect/PlatformError"
import { dirname, join } from "node:path"
import type { AgentServer } from "./ToolServers.ts"
import type { AcpError, AcpFactory, KiraTools, PermissionAsk, Update } from "./Acp.ts"
import { AcpRefused, PLAN_USED_UP, wantsSignIn } from "./Acp.ts"
import { fromBefore, make as makeFeed } from "./AcpFeed.ts"
import { BOT_SESSION, opensApart } from "./Agents.ts"
import { withoutSecrets } from "./Secrets.ts"
import { keptPath } from "./SignIn.ts"
import { botNote } from "./TurnNotes.ts"

// An agent session that is not in a terminal: the agent speaks the protocol
// over its stdio, and this carries its words to kira as feed events, and the
// person's words and their answers to it.
//
// One turn at a time. The person's words wait in a queue that one consumer
// turns into prompts, in order; "sent" never waits for a turn. What the agent
// says is gathered and said on a short beat, and always before an ask, a turn's
// end, or a death: nothing is discarded, and events are said in the order they
// were counted. Where the agent's session went, and how far the feed counts,
// are kept in the connector's config dir, never in the worktree. So are the words
// that wait: they were answered "sent", and go on waiting when it is started again.

/** A person's words as they are written down. */
const KeptWords = Schema.Struct({
	text: Schema.String,
	attached: Schema.Array(AttachedItem),
	paths: Schema.optionalKey(Schema.Array(Schema.String)),
	before: Schema.optionalKey(Schema.String),
	kira: Schema.optionalKey(KiraNote),
})

/** The acp state beside the connector's sign-in, one file a session: where the agent's session
 * went, whether it can be asked for again, and how far the feed has counted. */
export const SessionKept = Schema.Struct({
	/**
	 * the person's words that no turn has begun on, in order, the session's first among them. Those
	 * with a name are kept by kira, which sends them again
	 */
	waits: Schema.optionalKey(Schema.Array(KeptWords)),
	/** those that waited as the session was ended or put away: never begun on, and kept until kira has them */
	unbegun: Schema.optionalKey(Schema.Array(KeptWords)),
	/** the names of kira's messages a turn was begun on, and when: one sent again is not begun again */
	begun: Schema.optionalKey(Schema.Array(Schema.Struct({ id: Schema.String, at: Schema.Finite }))),
	sessionId: Schema.NullOr(Schema.String),
	loadSession: Schema.Boolean,
	lastSeq: Schema.NullOr(Schema.Finite),
	/** a turn was under way: one still kept so when the session is picked back up was cut off */
	turning: Schema.optionalKey(Schema.Boolean),
	/**
	 * what the agent had written of a reply that the feed has not said yet, as the live page shows it:
	 * a turn cut off is said with it. Of the place `lastSeq` says, and no other
	 */
	reply: Schema.optionalKey(Schema.String),
	/** how the agent worked last, where it has ways: it works so again when it is started again */
	mode: Schema.optionalKey(Schema.String),
	/** what its person set, by the agent's own ids: it is set so again, as `mode` is */
	set: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
	/** the agent's session was told which bot it is: told once, and again to a session begun anew */
	knowsItself: Schema.optionalKey(Schema.Boolean),
	/** the kira it is a session of: one computer may have been connected to more than one */
	door: Schema.optionalKey(Schema.String),
})
export type SessionKept = typeof SessionKept.Type

const isModel = ({ options }: AgentOptions, id: string) =>
	options.some((each) => each.id === id && each.kind === "model")

/** Where a session's kept state is: `sessions/<id>.json`, beside the sign-in and never in the worktree. */
const keptFile = (session: string) => join(dirname(keptPath()), "sessions", `${session}.json`)

/**
 * What a previous run kept of a session: null for none, and for one that cannot be read, so a
 * half-written or older file never stops the session starting.
 */
export const readKept = (
	session: string,
): Effect.Effect<SessionKept | null, never, FileSystem.FileSystem> =>
	FileSystem.FileSystem.pipe(
		Effect.flatMap((files) => files.readFileString(keptFile(session))),
		Effect.flatMap(Schema.decodeUnknownEffect(Schema.fromJsonString(SessionKept))),
		Effect.orElseSucceed(() => null),
	)

/** Keeps what a run kept of a session, for the next one. */
export const writeKept = (
	session: string,
	kept: SessionKept,
): Effect.Effect<void, PlatformError, FileSystem.FileSystem> =>
	Effect.scoped(
		Effect.gen(function* () {
			const files = yield* FileSystem.FileSystem
			const file = keptFile(session)
			const directory = dirname(file)
			yield* files.makeDirectory(directory, { recursive: true, mode: 0o700 })
			const pending = join(yield* files.makeTempDirectoryScoped({ directory }), "checkpoint")
			yield* files
				.writeFileString(pending, `${JSON.stringify(kept)}\n`, { mode: 0o600 })
				.pipe(Effect.uninterruptible)
			yield* files.rename(pending, file)
		}),
	)

const hasCode = Schema.is(Schema.Struct({ code: Schema.String }))
const FULL: ReadonlySet<string> = new Set(["ENOSPC", "EDQUOT"])

/**
 * Why words were not given to the agent, where it could not be written down that they were: given all
 * the same, a connector started again would not know of it, and could give them a second time.
 */
const notGiven = ({ reason }: PlatformError): NotGiven => {
	const { cause } = reason
	const [what, todo] =
		hasCode(cause) && FULL.has(cause.code)
			? ["Its machine's disk is full", "Free some space there"]
			: reason._tag === "PermissionDenied" || (hasCode(cause) && cause.code === "EROFS")
				? [
						"The connector on its machine may not write to its own folder",
						"Let it write there (its log names the folder)",
					]
				: [
						"The connector on its machine could not write to its own folder",
						"Look at its log there",
					]
	return {
		_tag: "NotGiven",
		why: `${what}, so this was not given to the agent. ${todo}, then send it again.`,
	}
}

/** Lets what a run kept of a session go, as its session was deleted. Nothing there, nothing done. */
export const forgetKept = (
	session: string,
): Effect.Effect<void, PlatformError, FileSystem.FileSystem> =>
	Effect.flatMap(FileSystem.FileSystem, (files) => files.remove(keptFile(session), { force: true }))

/**
 * Sets aside the words that waited in sessions kira no longer names: archived, or taken off this
 * machine. No turn ever begins on them. One that is restored says them, as not begun. `gone` holds
 * those looked at already, so each is read once.
 */
export const setWaitsAside = (
	door: string | undefined,
	named: ReadonlySet<string>,
	gone: Set<string>,
): Effect.Effect<void, PlatformError, FileSystem.FileSystem> =>
	Effect.gen(function* () {
		const files = yield* FileSystem.FileSystem
		const names = yield* (
			files
				.readDirectory(dirname(keptFile("any")))
				// none was ever kept
				.pipe(Effect.orElseSucceed((): ReadonlyArray<string> => []))
		)
		for (const name of names) {
			const session = name.endsWith(".json") ? name.slice(0, -".json".length) : undefined
			if (session === undefined || gone.has(session) || named.has(session)) {
				continue
			}
			const kept = yield* readKept(session)
			if (kept?.waits !== undefined && kept.door === door) {
				const { waits, unbegun = [], ...rest } = kept
				yield* writeKept(session, { ...rest, unbegun: [...unbegun, ...waits] })
			}
			gone.add(session)
		}
		for (const session of named) {
			gone.delete(session)
		}
	})

/** How a session stands, as one case at a time; a session that has ended stays ended. */
type Phase =
	| { readonly _tag: "Idle" }
	| { readonly _tag: "Turning" }
	| { readonly _tag: "Asking"; readonly asks: ReadonlyMap<string, PermissionAsk> }
	| { readonly _tag: "Stopping" }
	| { readonly _tag: "Ended"; readonly failure: string | null }

export interface AcpRunner {
	readonly session: string
	/** The person said something: it waits its turn, or answers an ask by its name. Returns at once. */
	readonly say: (
		text: string,
		attached?: ReadonlyArray<AttachedItem>,
		paths?: ReadonlyArray<string>,
		attempt?: Attempt,
		/** told to the agent ahead of the words, and not shown as said */
		before?: string,
		/** set when kira put the words together: what its feed shows in their place */
		kira?: KiraNote,
	) => Effect.Effect<boolean | "asks" | "busy" | NotGiven>
	/** The person answered an ask of the agent: the gate goes on the call it belongs to. False for one it does not ask now. */
	readonly pick: (askId: string, option: string | null) => Effect.Effect<boolean>
	/** Stop the turn under way: the agent stays for the next words. */
	readonly stop: Effect.Effect<void>
	/** does something to its files between two turns: none while a turn goes, and none begins meanwhile */
	readonly atRest: <A>(work: Effect.Effect<A>) => Effect.Effect<Option.Option<A>>
	/** Have the agent work in one of its ways from now on. */
	readonly setMode: (mode: string) => Effect.Effect<ModeOutcome>
	/** Sets one of the things the agent lets its person set: its model, how hard it thinks. */
	readonly setOption: (option: string, value: string) => Effect.Effect<ModeOutcome>
	/** What the agent lets its person choose, as it stands. */
	readonly options: Effect.Effect<AgentOptions>
	/** The session is asked to end: the agent is stopped, kindly first. */
	readonly end: Effect.Effect<void>
	/** When the runner is over, and why it stopped. */
	readonly exited: Effect.Effect<"ended" | "died", never>
}

/** What the runner needs from its world. */
interface AcpRunnerOptions {
	readonly session: string
	readonly title: string
	/** the start command, looked up from the machine's agents by the session's agent; null when the machine has no such agent */
	readonly command: string | null
	/** what this machine's owner set for that agent: given to it as it starts, and said nowhere */
	readonly env?: Readonly<Record<string, string>> | undefined
	/** the agent's own id, for the words when it is missing */
	readonly agentName: string | null
	/** why the session may not start here at all: said in its chat, and it ends; null when it may */
	readonly refusal?: string | null
	readonly cwd: string
	/** the conversation its person had with the agent before, by the agent's own name for it, that it opens */
	readonly conversation?: string | undefined
	/** the words the session was started with: the first turn of a new session */
	readonly prompt: string | null
	/** what kira read of what the first words name, for the agent (Attached.ts) */
	readonly attached?: ReadonlyArray<AttachedItem> | undefined
	/** said to the agent ahead of the first words, and never shown: what it is told of an earlier session */
	readonly before?: string | undefined
	/** what a bot is told of itself, ahead of the first words of each session of its agent; left out for a coding session */
	readonly about?: string | undefined
	/** what a bot's person said no to beforehand, as kira last said it; undefined for a coding session */
	readonly held?: () => BotHeld | undefined
	/** what a previous run kept: the agent's session, its resume word, and the feed's last place */
	readonly kept: SessionKept | null
	/** kira last heard that a turn was under way: what says so where a connector of v0.0.2 kept the rest */
	readonly wasAtWork?: boolean | undefined
	readonly lastSeq?: number | undefined
	/** how it is to work from its first word, or not run: another session, which works so, started it */
	readonly begins?: MachineSession["begins"] | undefined
	/** kira's tools, asked for once the agent says it takes them; left out for a session not given them */
	readonly tools?: Effect.Effect<KiraTools | null> | undefined
	/** the project's tool servers this agent is given, and why each other one is not; `http`: it takes those over HTTP */
	readonly servers?: (http: boolean) => Effect.Effect<{
		readonly given: ReadonlyArray<AgentServer>
		readonly left: ReadonlyArray<string>
	}>
	/** says feed events to kira, in batches */
	readonly said: (
		events: ReadonlyArray<CodeEvent>,
	) => Effect.Effect<void, { readonly message: string }>
	/** says a reply being written, before it is done: not stored, for the live page only */
	readonly preview: (text: string) => Effect.Effect<void>
	readonly previewClear: () => Effect.Effect<void>
	/**
	 * keeps the session's files as they are before the turn of the message at that place of the feed;
	 * answers what its agent is to be told ahead of it (TurnNotes.ts)
	 */
	readonly turnBegins: (said: number) => Effect.Effect<ReadonlyArray<string>>
	/** says how the session stands, as the machine always has */
	readonly told: (state: SessionState) => Effect.Effect<void>
	/** what the agent lets its person choose changed; how it was as it began is the runner's `options` */
	readonly offers: (options: AgentOptions) => Effect.Effect<void>
	/** what is used of the plan its agent runs on, whenever the agent says it */
	readonly limits: (limits: ReadonlyArray<PlanLimit>) => Effect.Effect<void>
	/** writes the session's kept state in the connector's config dir, and says in the log where it can't */
	readonly keptWrite: (kept: SessionKept) => Effect.Effect<void, PlatformError>
	/** a line for this machine's own output */
	readonly log: (line: string) => Effect.Effect<void>
	readonly run: AcpFactory
}

const encodeEvent = Schema.encodeEffect(Schema.fromJsonString(CodeEvent))
const utf8 = new TextEncoder()

/** Keep only the acknowledged prefix. The wire uses compact JSON with a comma between events. */
export const uploadFeed = (
	session: string,
	events: ReadonlyArray<CodeEvent>,
	send: AcpRunnerOptions["said"],
	acknowledge: (seq: number) => Effect.Effect<void>,
) =>
	Effect.gen(function* () {
		const envelope = utf8.encode(JSON.stringify({ session, events: [] })).byteLength
		let chunk: Array<CodeEvent> = []
		let bytes = envelope
		const flush = () =>
			Effect.gen(function* () {
				const last = chunk.at(-1)
				if (last !== undefined) {
					yield* send(chunk)
					yield* acknowledge(last.seq)
					chunk = []
					bytes = envelope
				}
			})
		for (const event of events) {
			const json = yield* encodeEvent(event).pipe(
				Effect.mapError(() => ({ message: `Could not encode feed event ${event.seq}.` })),
			)
			const size = utf8.encode(json).byteLength
			if (chunk.length === MACHINE_EVENTS_MOST || bytes + size + 1 > MACHINE_BODY_MOST) {
				yield* flush()
			}
			if (envelope + size > MACHINE_BODY_MOST) {
				return yield* Effect.fail({
					message: `Feed event ${event.seq} exceeds the machine request size limit.`,
				})
			}
			bytes += size + (chunk.length === 0 ? 0 : 1)
			chunk.push(event)
		}
		yield* flush()
	})

/** How often what the agent said is gathered into kira's feed. */
const BEAT = "150 millis"

/** How long an agent asked to stop has to leave its turn before it is said to be still at work. */
const STOPS_WITHIN = "3 seconds"

/** How long an agent whose session ends has to say the last of its turn before its process is ended. */
const LAST_WORDS = "2 seconds"

/** How often a reply being written is written down: the most of it that a computer's sudden end takes. */
const REPLY_KEPT = "1 second"

/** What an agent says only as it works on a prompt. */
const WORK: ReadonlySet<Update["_tag"]> = new Set(["message", "thinking", "tool_call", "plan"])

// Complete a possible long token, URL login or quoted value locally. Only the common
// prefix is safe to preview until another chunk resolves the unfinished span.
const previewOf = (text: string): string => {
	const visible = withoutSecrets(text)
	const completed = withoutSecrets(`${text}xxxxxxxxxxxx@"'`)
	if (completed.startsWith(visible)) {
		return visible
	}
	let end = 0
	while (end < visible.length && visible[end] === completed[end]) {
		end += 1
	}
	return visible.slice(0, end)
}

/** Whether a turn is under way after an event: one that rests on an ask still is. */
const turningAfter = (turning: boolean, { type, text }: CodeEvent): boolean =>
	type === "session.status_running" ||
	(turning &&
		type !== "session.status_terminated" &&
		(type !== "session.status_idle" || text === "requires_action"))

/** The reply being written, after one more thing the agent said: a call or a plan ends it. */
const writingAfter = (text: string, update: Update): string =>
	update._tag === "message"
		? `${text}${update.text}`
		: update._tag === "tool_call" || update._tag === "plan"
			? ""
			: text

/** The person's words that wait, and what kira read of what they name. */
interface Said {
	readonly attempt?: Attempt | undefined
	readonly paths?: ReadonlyArray<string>
	readonly text: string
	readonly attached: ReadonlyArray<AttachedItem>
	/** told to the agent ahead of them, and not shown as said */
	readonly before?: string
	/** set when kira put them together */
	readonly kira?: KiraNote
}

/** What a person sees of their words: a picture is only counted. */
const shownOf = ({ text, paths = [] }: Said): string =>
	paths.length === 0
		? text
		: [text, paths.length === 1 ? "[1 picture]" : `[${paths.length} pictures]`]
				.filter(Boolean)
				.join("\n")

/** Said under words that waited as their session ended. */
const NOT_BEGUN =
	"The agent never read this: the conversation was ended or archived while it waited."

/** A tool of kira's door, by its own name: all that is left of the title, so no command passes for one. */
const KIRA_TOOL = /^[a-z_]{1,40}$/u

/**
 * The way to say yes, once, to an ask that is only for a tool of the bot's own door, by either title an
 * agent gives one of that server's; none for any other ask, nor for another server of kira's: one its
 * person set up is signed in as them. The title alone is not enough: a command's may be words the model
 * wrote. A command, a file's change or a fetch has a kind of its own in the protocol, and an ask with no
 * kind goes to the person.
 */
const kiraToolYes = (server: string, { title, kind, options }: PermissionAsk): string | undefined =>
	kind === "other" &&
	[`mcp__${server}__`, `${server}: `].some(
		(own) => title.startsWith(own) && KIRA_TOOL.test(title.slice(own.length)),
	)
		? options.find(({ kind }) => kind === "allow_once")?.id
		: undefined

/**
 * The way of working in which an agent asks before it runs or changes anything, by the id it has
 * there. A bot reads words others wrote, so it works in no other, and an agent without it can't run
 * one: left to itself an agent may begin in a way that asks nothing. A way that is only read-only is
 * not it: it runs the commands that read, anywhere on the machine, with no ask.
 *
 * An adapter may still begin in the way its person's own settings name, whatever a session is told to
 * read of them. Beside the rules to ask (`BOT_SESSION`), setting this is all that keeps a bot out of a
 * way that accepts what it does: once the session is open, and again before each turn.
 */
const ASKS_FIRST = "default"

/** A bot's person says yes to one call at a time: a yes kept for later would answer for words not read yet. */
const onceOnly = (ask: PermissionAsk): PermissionAsk => ({
	...ask,
	options: ask.options.filter(({ kind }) => kind !== undefined && kind !== "allow_always"),
})

/** The way to say no, this once: a no the agent keeps would outlast what its person set. */
const noOnce = ({ options }: PermissionAsk): string | null =>
	options.find(({ kind }) => kind === "reject_once")?.id ?? null

/** How long such a name is kept. It must outlast the time kira asks again for one: `NAME_KNOWN`, 20 hours. */
const BEGUN_KEPT = 24 * 60 * 60_000

/** The most of the person's words that wait for the turn under way. */
const WAITING_MOST = 64

/** What the person is told of an agent that could not do what was asked, with the one thing to do. */
const wordsOf = (error: AcpError, agent: string): string => {
	switch (error._tag) {
		case "AcpGone":
			return error.exit === 127
				? `${agent} is not installed on this machine: its command was not found. Install it, then start a new session.`
				: `${error.message}${error.tail.trim() === "" ? "" : ` ${error.tail.trim().slice(-300)}`}`
		case "AcpRefused":
			return wantsSignIn(error.message)
				? `${error.message} Sign in to ${agent} on this machine, then start a new session.`
				: error.message
		case "AcpLost":
			return `${agent} did not answer. Is it installed on this machine?`
	}
}

/** Runs one agent session that is not in a terminal, until it is ended or dies. */
export const runAcpSession = (
	options: AcpRunnerOptions,
): Effect.Effect<AcpRunner, AcpError, Scope> =>
	Effect.gen(function* () {
		const log = (line: string) => options.log(`"${options.title}": ${line}`)
		const agent = options.agentName ?? "The agent"
		const clock = yield* Clock.Clock
		const now = () => new Date(clock.currentTimeMillisUnsafe()).toISOString()
		// the feed continues where the last run of this session stopped: a restart never
		// restarts the count, or the server would drop everything said after it
		const stood = options.lastSeq ?? options.kept?.lastSeq ?? 0
		/** what a turn cut off had come to: nothing where kira has heard more since it was written down */
		const cutReply =
			options.kept?.turning === true && stood <= (options.kept.lastSeq ?? 0)
				? (options.kept.reply ?? "")
				: ""

		const scope = yield* Effect.scope
		const phase = yield* Ref.make<Phase>({ _tag: "Idle" })
		/** the reply being written now, for the live page */
		const writing = yield* Ref.make("")
		const previewed = yield* Ref.make({ raw: "", visible: "" })
		/** the one place that counts: events are placed and said in the same order */
		const counting = yield* Semaphore.make(1)

		/** moves a session on, unless it has ended: an ended session stays ended */
		const move = (to: (from: Phase) => Phase) =>
			Ref.update(phase, (from) => (from._tag === "Ended" ? from : to(from)))
		/** Ends the phase: true for whoever ended it, so what an end says is said once. */
		const markEnded = (failure: string | null = null) =>
			Ref.modify(phase, (from): readonly [boolean, Phase] =>
				from._tag === "Ended" ? [false, from] : [true, { _tag: "Ended", failure }],
			)

		/** the last place of the feed that kira has: past the conversation from before once that is said */
		const has = yield* Ref.make(stood)
		const startupFailure = (words: string) =>
			Effect.flatMap(Ref.get(has), (last) => {
				const ending = makeFeed({ seq: last + 1, id: options.session }, now)
				return uploadFeed(
					options.session,
					[...ending.update({ _tag: "message", text: cutReply }), ...ending.died(words)],
					options.said,
					(lastSeq) => {
						// said to have stopped, so no turn is under way; all else is as it was, for the next try
						const none: SessionKept = { sessionId: null, loadSession: false, lastSeq }
						const { turning: _, reply: __, ...was } = options.kept ?? none
						return Effect.ignore(options.keptWrite({ ...was, lastSeq }))
					},
				)
			}).pipe(Effect.catch((error) => log(error.message)))
		// a session that may not start, or no command for the agent it names: it ends with why
		if ((options.refusal ?? null) !== null || options.command === null || options.command === "") {
			const words =
				options.refusal ??
				`The agent '${options.agentName ?? "chosen"}' isn't set up on this machine. Add it on the machine's page, then start a new session.`
			yield* startupFailure(words)
			yield* options.told("ended")
			yield* log(words)
			const none: AcpRunner = {
				session: options.session,
				say: () => Effect.succeed(false),
				pick: () => Effect.succeed(false),
				stop: Effect.void,
				atRest: (work) => Effect.asSome(work),
				setMode: () => Effect.succeed("not_running"),
				setOption: () => Effect.succeed("not_running"),
				options: Effect.succeed({ modes: null, options: [], commands: [] }),
				end: Effect.void,
				exited: Effect.succeed("ended" as const),
			}
			return none
		}
		/** the agent could not do what was asked: its person is told in words with one thing to do, and the runner fails */
		const failed = (error: AcpError) =>
			Effect.gen(function* () {
				const words = wordsOf(error, agent)
				yield* markEnded()
				yield* startupFailure(words)
				yield* options.told("ended")
				yield* log(`${error._tag}: ${error.message}`)
				return yield* error
			})
		// one whose folder is gone, say, is over, or kira would have it started again at each look
		const connection = yield* options.run
			.run({
				command: options.command,
				cwd: options.cwd,
				env: { ...options.env, KIRA_SESSION: options.session },
			})
			.pipe(Effect.catch(failed))

		const about = yield* connection.initialize.pipe(
			Effect.tap((hello) => log(`the agent is ${hello.name ?? "unnamed"} ${hello.version ?? ""}`)),
			Effect.catch(failed),
		)

		if (options.about !== undefined && !opensApart(about.version)) {
			return yield* failed(
				new AcpRefused({
					message: `${agent}'s adapter on this machine is too old to run a bot: it may let it do what your own settings allow. Update it, then try again.`,
					tail: "",
				}),
			)
		}

		// where the agent's session is, before anything reads from it: a kept one is loaded where the
		// agent can, and begun again where it refuses (its own word); a lost or dead agent is not a refusal
		const kept = options.kept
		/** no agent's session was ever made for it, though an earlier try may have kept that it failed */
		const isNew = kept === null || kept.sessionId === null
		const tools =
			options.tools === undefined
				? null
				: about.mcpHttp
					? yield* options.tools
					: yield* log(
							`${agent} takes no MCP server over HTTP, so it was not given kira's tools.`,
						).pipe(Effect.as(null))
		// without them it would not be the bot, only an agent told that it is
		if (options.about !== undefined && tools === null) {
			return yield* failed(
				new AcpRefused({
					message: about.mcpHttp
						? "This machine got no key to kira for this bot, so it was not started."
						: `${agent} can't be given kira's tools, so it can't run a bot.`,
					tail: "",
				}),
			)
		}
		const servers = yield* (
			options.servers?.(about.mcpHttp) ?? Effect.succeed({ given: [], left: [] })
		)
		/** said with the first turn, and not again as the agent is started again */
		let left = isNew ? servers.left : []
		const meta = options.about === undefined ? undefined : BOT_SESSION
		const keptId = about.loadSession ? (kept?.sessionId ?? null) : null
		const loaded =
			keptId === null
				? null
				: yield* connection
						.loadSession(keptId, options.cwd, tools, servers.given, meta)
						.pipe(Effect.catch(failed))
		// a conversation from before is opened once, with all that was said in it: nothing is kept of the
		// session until kira has that, so one cut off on the way opens it again
		const conversation = keptId === null ? options.conversation : undefined
		const earlier =
			conversation === undefined || !about.loadSession
				? null
				: yield* connection
						.openConversation(conversation, options.cwd, tools, servers.given, meta)
						.pipe(Effect.catch(failed))
		if (conversation !== undefined && earlier === null) {
			return yield* failed(
				new AcpRefused({
					message: `${agent} could not open that conversation again. It is still there in ${agent} itself.`,
					tail: "",
				}),
			)
		}
		const history = earlier === null ? [] : fromBefore(options.session, earlier.said, now)
		yield* uploadFeed(options.session, history, options.said, (seq) =>
			Ref.update(has, (last) => Math.max(last, seq)),
		).pipe(Effect.catch(({ message }) => failed(new AcpRefused({ message, tail: "" }))))
		const seed = yield* Ref.get(has)
		const feed = makeFeed({ seq: seed + 1, id: options.session }, now)
		const opened =
			loaded ??
			earlier?.opened ??
			(yield* connection
				.newSession(options.cwd, tools, servers.given, meta)
				.pipe(Effect.catch(failed)))
		const { sessionId } = opened
		const offered = yield* Ref.make(opened.options)
		if (about.saysLimits) {
			yield* Effect.forkScoped(connection.askLimits)
		}
		/** the agent works in another of its ways: true where that is news */
		const modeIs = (mode: string) =>
			Ref.modify(offered, (from): readonly [boolean, AgentOptions] =>
				from.modes === null || from.modes.current === mode
					? [false, from]
					: [true, { ...from, modes: { ...from.modes, current: mode } }],
			)
		const asksFirst = options.about === undefined ? undefined : ASKS_FIRST
		// an agent need not say its ways when it loads a session: the one it was kept in stands
		if (
			asksFirst !== undefined &&
			(opened.options.modes === null
				? kept?.mode !== asksFirst
				: !opened.options.modes.offered.some(({ id }) => id === asksFirst))
		) {
			return yield* failed(
				new AcpRefused({
					message: `${agent} can't be told to ask you before it runs something, so it can't run a bot.`,
					tail: "",
				}),
			)
		}
		// started again, it stands as it begins anew: it is put back to how it last worked, or an agent
		// that was only planning would go on to change files. An agent need not say its ways when it
		// loads a session, so it is asked all the same, and one that refuses does not run
		const begins = isNew ? options.begins : undefined
		const before = asksFirst ?? kept?.mode ?? begins?.mode
		if (before !== undefined && opened.options.modes?.current !== before) {
			yield* connection.setMode(sessionId, before).pipe(Effect.catch(failed))
			yield* modeIs(before)
		}
		/** what its person set of the agent's options: what it stands at now, where the agent moved it since */
		const set = new Map(Object.entries(kept?.set ?? begins?.set ?? {}))
		const optionsAre = (settings: AgentOptions["options"]) => {
			for (const { id, current } of settings) {
				if (set.has(id)) {
					set.set(id, current)
				}
			}
			return Ref.update(offered, (from) => ({ ...from, options: settings }))
		}
		// what it was set to holds again too. The model goes first, as what else can be set hangs on it. One
		// the agent no longer has leaves it as it is: it still does its work, unlike a mode that it lost
		const toSet = [...set].toSorted(
			([one], [other]) =>
				Number(isModel(opened.options, other)) - Number(isModel(opened.options, one)),
		)
		for (const [option, value] of toSet) {
			const { options: settings } = yield* Ref.get(offered)
			if (settings.find((each) => each.id === option)?.current !== value) {
				yield* connection.setOption(sessionId, option, value).pipe(
					Effect.flatMap((after) => Ref.update(offered, (from) => ({ ...from, options: after }))),
					Effect.catchTag("AcpRefused", (error) =>
						// one another session started never works otherwise than that one does
						begins === undefined
							? log(`The agent was not set as it was before. ${error.message}`)
							: Effect.fail(error),
					),
					Effect.catch(failed),
				)
			}
		}
		const itself =
			options.about === undefined || tools === null
				? options.about
				: `${options.about}\n\nYour own tools of kira are the ones of the server "${tools.name}". Any other server of kira's here is your person's, signed in as them: never use it.`
		/** what it is still to be told of itself, until a turn that said it was taken */
		let untold = loaded !== null && kept?.knowsItself === true ? undefined : itself
		const wasTurning = !isNew && (kept?.turning ?? options.wasAtWork === true)
		let turning = wasTurning
		// the words the session was started with are its first turn
		const first =
			options.prompt !== null && options.prompt.trim() !== "" && isNew ? options.prompt : null
		/** the words no turn has begun on: written down before they are answered for, gone as theirs begins */
		let waits: ReadonlyArray<Said> =
			first === null
				? (kept?.waits ?? [])
				: [
						{
							text: first,
							attached: options.attached ?? [],
							...(options.before === undefined ? {} : { before: options.before }),
						},
					]
		/** those that waited as it was ended: never begun on, and here until kira has them */
		let unbegun: ReadonlyArray<Said> = kept?.unbegun ?? []
		/** where in the feed each of them was said */
		const saidAt = new Map<Said, number>()
		let begun = kept?.begun ?? []
		let counted = seed
		let reply = cutReply
		/** one at a time, each as things stand then, so an older one is never the last written */
		const keeping = yield* Semaphore.make(1)
		const written = keeping.withPermits(1)(
			Effect.flatMap(Ref.get(offered), ({ modes }) => {
				const works = modes === null ? before : modes.current
				return options.keptWrite({
					sessionId,
					loadSession: about.loadSession,
					lastSeq: counted,
					turning,
					...(reply === "" ? {} : { reply }),
					...(waits.length === 0 ? {} : { waits: waits.map(({ attempt: _, ...words }) => words) }),
					...(unbegun.length === 0
						? {}
						: { unbegun: unbegun.map(({ attempt: _, ...words }) => words) }),
					...(begun.length === 0 ? {} : { begun }),
					...(works === undefined ? {} : { mode: works }),
					...(set.size === 0 ? {} : { set: Object.fromEntries(set) }),
					...(options.about === undefined ? {} : { knowsItself: untold === undefined }),
				})
			}),
		)
		/** Where a write that fails loses only a place in the feed: the next one says it all again. */
		const keep = Effect.ignore(written)
		/** Why words can't be given to the agent now, if how things stand can't be written down. */
		const unwritten = Effect.match(written, {
			onSuccess: () => undefined,
			onFailure: notGiven,
		})
		const checkpoint = (seq: number) =>
			Effect.suspend(() => {
				if (seq > counted) {
					reply = ""
				}
				counted = seq
				unbegun = unbegun.filter((words) => (saidAt.get(words) ?? Infinity) > seq)
				return keep
			})
		yield* checkpoint(seed)
		let refused = false
		const sendEvents = (events: ReadonlyArray<CodeEvent>) => {
			if (refused || events.length === 0) {
				return Effect.void
			}
			const was = turning
			turning = events.reduce(turningAfter, turning)
			return uploadFeed(options.session, events, options.said, checkpoint).pipe(
				Effect.catch((error) =>
					Effect.gen(function* () {
						refused = true
						// kira took no word of how it ended: that is still to be said, and what it had come to
						turning = was
						yield* log(`Could not deliver the session feed. ${error.message}`)
						if (yield* markEnded(error.message)) {
							yield* connection.kill
						}
					}),
				),
			)
		}
		/** Says what waited as the session was ended, after the end of the turn at work: each a turn that never began. */
		const sayUnbegun = (): ReadonlyArray<CodeEvent> =>
			unbegun.flatMap((words) => {
				const events = [
					feed.userSaid(shownOf(words), words.attached, words.kira),
					...feed.notBegun(NOT_BEGUN, NEVER_BEGUN),
				]
				saidAt.set(words, feed.nextSeq() - 1)
				return events
			})
		if (wasTurning) {
			yield* sendEvents([
				...feed.update({ _tag: "message", text: cutReply }),
				...feed.ended("interrupted", null),
			])
		}
		yield* sendEvents(sayUnbegun())
		if (kept !== null && kept.sessionId !== null && loaded === null) {
			yield* sendEvents(feed.startedOver())
		}
		/** The agent works in another of its ways: kept for when it is started again, and said to kira. */
		const worksAs = (mode: string) =>
			Effect.gen(function* () {
				if (yield* modeIs(mode)) {
					yield* checkpoint(feed.nextSeq() - 1)
					yield* options.offers(yield* Ref.get(offered))
				}
			})
		/** What the agent lets be set stands so now: kept and said to kira, as `worksAs` is. */
		const standsAt = (settings: AgentOptions["options"]) =>
			Effect.gen(function* () {
				yield* optionsAre(settings)
				yield* checkpoint(feed.nextSeq() - 1)
				yield* options.offers(yield* Ref.get(offered))
			})
		/**
		 * Says what the agent said since the last time, then what `make` adds, in one batch and in the
		 * order counted. It is taken from the connection here and nowhere else, so what the agent said
		 * before an ask or a turn's end is always said before it.
		 * The count and the saying are one step: two sayings never cross.
		 */
		const ordered = Semaphore.withPermits(counting, 1)
		/**
		 * The message the turn was begun with, until the agent is heard at work on it. The protocol says
		 * nothing of a prompt until its turn is over, which is long after its person could be told.
		 */
		const asked = yield* Ref.make<Attempt | null>(null)
		const taken = Effect.flatMap(
			Ref.getAndSet(asked, null),
			(attempt) => attempt?.confirm ?? Effect.void,
		)
		const publish = (make: () => ReadonlyArray<CodeEvent> = () => []) =>
			Effect.gen(function* () {
				const batch = yield* connection.updates
				for (const update of batch) {
					if (update._tag === "mode") {
						yield* worksAs(update.mode)
					}
					if (update._tag === "options") {
						yield* standsAt(update.options)
					}
					if (update._tag === "commands") {
						const { commands } = update
						yield* options.offers(
							yield* Ref.updateAndGet(offered, (from) => ({ ...from, commands })),
						)
					}
					if (update._tag === "limits") {
						yield* options.limits(update.limits)
					}
				}
				if (batch.some(({ _tag }) => WORK.has(_tag))) {
					yield* taken
				}
				yield* Ref.update(writing, (text) => batch.reduce(writingAfter, text))
				const events = [...batch.flatMap((update) => feed.update(update)), ...make()]
				yield* sendEvents(events)
			})
		const said = (make?: () => ReadonlyArray<CodeEvent>) => ordered(publish(make))
		/**
		 * kira took no turn on these: put away meanwhile, a conversation begins none, and is told that they
		 * never began. Where it takes not that either, they wait on as they did. One with a name is kept by
		 * kira, which sends it again: said or written down here as well, it would be begun on twice.
		 */
		const notTaken = (words: Said) =>
			ordered(
				Effect.suspend(() => {
					const left = words.attempt === undefined ? [words, ...waits] : waits
					const before = unbegun
					waits = []
					unbegun = [...before, ...left]
					return uploadFeed(options.session, sayUnbegun(), options.said, checkpoint).pipe(
						Effect.catch(() => {
							waits = left
							unbegun = before
							return keep
						}),
					)
				}),
			)
		/** the reply being written is said to the live page when it changed since last said */
		const showWriting = Effect.gen(function* () {
			const raw = yield* Ref.get(writing)
			const previous = yield* Ref.get(previewed)
			if (raw === previous.raw) {
				return
			}
			const text = previewOf(raw)
			yield* Ref.set(previewed, { raw, visible: text })
			if (text === previous.visible) {
				return
			}
			yield* text === "" ? options.previewClear() : options.preview(text)
		})
		/** Writes down what the agent has written of its reply. In order: none of it is on its way to kira. */
		const keepReply = ordered(
			Effect.suspend(() => {
				const written = previewOf(feed.unsaid())
				if (refused || written === reply) {
					return Effect.void
				}
				reply = written
				return keep
			}),
		)
		const clearWriting = Effect.gen(function* () {
			yield* Ref.set(writing, "")
			yield* showWriting
		})

		/** the person's words that wait, and the one consumer that turns them into prompts */
		const waiting = yield* Queue.bounded<Said, Cause.Done>(WAITING_MOST)

		const rest = ordered(
			Effect.gen(function* () {
				yield* move(() => (Queue.sizeUnsafe(waiting) > 0 ? { _tag: "Turning" } : { _tag: "Idle" }))
				yield* options.told("idle")
			}),
		)
		/**
		 * An agent asked to stop is shown at rest at once. One that goes on with its turn all the same
		 * is said to be at work again, so its person sees it and can stop it or end the session.
		 */
		const stillAtWork = (stopping: Phase) =>
			Effect.andThen(
				Effect.sleep(STOPS_WITHIN),
				ordered(
					Effect.flatMap(Ref.get(phase), (current) =>
						current === stopping ? options.told("working") : Effect.void,
					),
				),
			)
		/** the turn: asked for, read while it goes, said when it ends */
		const turn = (words: Said) =>
			Effect.gen(function* () {
				const { text, attached, paths = [], attempt, before, kira } = words
				if ((yield* Ref.get(phase))._tag === "Ended") {
					return
				}
				let opened = 0
				yield* said(() => {
					const message = feed.userSaid(shownOf(words), attached, kira)
					opened = message.seq
					// it begins: cut off from here on it is a turn that was interrupted, and is not begun again
					waits = waits.filter((each) => each !== words)
					unbegun = unbegun.filter((each) => each !== words)
					// each is numbered as it is made: made in the order they are said, or the later is dropped
					const events = [message, feed.running(), ...(left.length === 0 ? [] : feed.leftOut(left))]
					left = []
					return events
				})
				if (refused) {
					return yield* notTaken(words)
				}
				yield* move(() => ({ _tag: "Turning" }))
				yield* options.told("working")
				// Only the local agent receives the private file paths.
				const prompt =
					paths.length === 0
						? text
						: [text, "Attached pictures:", ...paths.map((path) => "- " + path)]
								.filter(Boolean)
								.join("\n")
				// written down before the agent hears it: a connector that stops here leaves a turn cut off
				if (attempt !== undefined) {
					const at = yield* Clock.currentTimeMillis
					begun = [...begun.filter((each) => at - each.at < BEGUN_KEPT), { id: attempt.id, at }]
				}
				const not = yield* unwritten
				if (not !== undefined || (attempt !== undefined && !(yield* attempt.dispatch))) {
					begun = begun.filter(({ id }) => id !== attempt?.id)
					yield* keep
					if (not !== undefined) {
						yield* attempt?.refuse(not) ?? Effect.void
						yield* said(() => feed.notBegun(not.why))
					}
					yield* rest
					return
				}
				// said ahead of every turn of a bot, as an agent may have moved and not told
				if (asksFirst !== undefined) {
					const asks = yield* connection.setMode(sessionId, asksFirst).pipe(Effect.result)
					if (asks._tag === "Failure") {
						if (
							(yield* markEnded(wordsOf(asks.failure, agent))) &&
							asks.failure._tag !== "AcpGone"
						) {
							yield* connection.kill
						}
						return
					}
					yield* ordered(worksAs(asksFirst))
				}
				const notes = yield* options.turnBegins(opened)
				// stopped while its files were kept: the agent was never asked, so it has nothing to cancel
				if ((yield* Ref.get(phase))._tag === "Stopping") {
					if (attempt !== undefined) {
						yield* attempt.confirm
					}
					yield* said(() => feed.ended("cancelled", null))
					yield* rest
					return
				}
				yield* Ref.set(asked, attempt ?? null)
				const how = yield* connection
					.prompt(
						sessionId,
						[
							...(untold === undefined ? [] : [botNote(untold)]),
							...(before === undefined ? [] : [before]),
							...notes,
							prompt,
						].join("\n\n"),
						attached,
					)
					.pipe(Effect.result)
				// its person's plan has nothing left for now: the agent stays, for when it has again
				if (
					how._tag === "Failure" &&
					how.failure._tag === "AcpRefused" &&
					how.failure.code === PLAN_USED_UP
				) {
					const { message } = how.failure
					if (attempt !== undefined) {
						yield* attempt.confirm
					}
					yield* said(() => feed.usedUp(message))
					yield* clearWriting
					if (!refused && (yield* Ref.get(phase))._tag !== "Ended") {
						yield* rest
					}
					return
				}
				if (how._tag === "Failure") {
					// what the agent says it could not do is the person's to read, not a hidden state
					if ((yield* markEnded(wordsOf(how.failure, agent))) && how.failure._tag !== "AcpGone") {
						yield* connection.kill
					}
					return
				}
				if (attempt !== undefined) {
					yield* attempt.confirm
				}
				untold = undefined
				// everything the agent said in the turn is said before the end, never after
				// one ended by its person was cut short, whatever its agent calls that
				const over = (yield* Ref.get(phase))._tag === "Ended"
				yield* said(() => [
					...feed.ended(over ? "interrupted" : how.success.why, how.success.spent),
					// in one with the end: of a chat put away kira takes no more after that
					...(over ? sayUnbegun() : []),
				])
				yield* clearWriting
				if (refused) {
					return
				}
				if ((yield* Ref.get(phase))._tag !== "Ended") {
					yield* rest
				}
			})

		/** held for all of a turn, so nothing else changes its files meanwhile */
		const resting = yield* Semaphore.make(1)
		const turns = yield* Effect.forkScoped(
			// with no turn to begin on it waits for its person, and kira is told so
			(waits.length === 0 ? options.told("idle") : Effect.void).pipe(
				Effect.andThen(
					Stream.runForEach(Stream.fromEffectRepeat(Queue.take(waiting)), (message) =>
						resting
							.withPermits(1)(turn(message))
							.pipe(Effect.ensuring(message.attempt?.ended ?? Effect.void)),
					),
				),
			),
		)

		// a beat says what the agent said, and the live page sees the reply grow
		yield* Effect.forkScoped(
			Stream.runForEach(Stream.tick(BEAT), () =>
				said().pipe(Effect.andThen(showWriting), Effect.ignore({ log: true })),
			),
		)

		yield* Effect.forkScoped(Stream.runForEach(Stream.tick(REPLY_KEPT), () => keepReply))
		// a connector that is stopped writes down the last of it
		yield* Effect.addFinalizer(() => Effect.ignore(Effect.timeout(keepReply, REPLY_KEPT)))

		// the agent's asks: said at once, with nothing gathered thrown away
		yield* Effect.forkScoped(
			Stream.runForEach(connection.permissionAsks, (wanted) => {
				const ask = options.about === undefined ? wanted : onceOnly(wanted)
				// what a bot may do in kira is kira's to decide at its door, which asks its person where it must
				const yes =
					options.about === undefined || tools === null ? undefined : kiraToolYes(tools.name, ask)
				if (yes !== undefined) {
					return connection.answerPermission(ask.id, yes)
				}
				const held = options.held?.()
				if (held !== undefined && isHeldBack(held, { kind: ask.kind, input: ask.rawInput ?? "" })) {
					return connection.answerPermission(ask.id, noOnce(ask))
				}
				return ordered(
					Effect.gen(function* () {
						const current = yield* Ref.get(phase)
						if (current._tag === "Ended" || current._tag === "Stopping") {
							return
						}
						const asks = new Map(current._tag === "Asking" ? current.asks : [])
						if (Array.from(asks.values()).some((open) => open.id === ask.id)) {
							return
						}
						// named by its place in the session's feed, not by the agent's own number: an agent started
						// again counts from the same one, and a yes to what it asked before would be one to this
						const key = `asked_${feed.nextSeq()}`
						asks.set(key, ask)
						yield* move(() => ({ _tag: "Asking", asks }))
						yield* taken
						yield* publish(() => feed.ask({ ...ask, id: key }))
						if (!refused) {
							yield* options.told("waiting")
						}
					}),
				)
			}),
		)
		// the agent's own end settles the runner's end, in the words the board reads
		const exited = yield* Deferred.make<"ended" | "died">()
		yield* Effect.forkScoped(
			connection.ended.pipe(
				Effect.flatMap((how) =>
					Effect.gen(function* () {
						yield* Queue.shutdown(waiting)
						yield* Fiber.await(turns)
						if (how === "died") {
							const tail = (yield* connection.whatItSaid).trim().slice(-300)
							yield* markEnded(
								tail === ""
									? "The agent stopped unexpectedly."
									: `The agent stopped unexpectedly. ${tail}`,
							)
						} else {
							yield* markEnded()
						}
						const last = yield* Ref.get(phase)
						const failure = last._tag === "Ended" ? last.failure : null
						// ended at work by its person, and it did not say the end of its turn itself
						yield* said(() => [
							...(failure !== null
								? feed.died(failure)
								: turning
									? feed.ended("interrupted", null)
									: []),
							...sayUnbegun(),
						])
						yield* clearWriting
						yield* options.told("ended")
						yield* Deferred.succeed(
							exited,
							failure === null ? ("ended" as const) : ("died" as const),
						)
					}),
				),
				Effect.ignore({ log: true }),
			),
		)

		type Pick = { readonly key: string; readonly option: string | null }
		type Claim = Pick & {
			readonly ask: PermissionAsk
			readonly last: boolean
			readonly kind: string | undefined
		}
		const answer = (choice: Pick | { readonly label: string }) =>
			ordered(
				Effect.gen(function* () {
					const claimed = yield* Ref.modify(
						phase,
						(from): readonly [Claim | false | undefined, Phase] => {
							if (from._tag !== "Asking") {
								return [undefined, from]
							}
							let pick: Pick | undefined
							if ("label" in choice) {
								const matching = Array.from(from.asks).flatMap(([key, ask]) =>
									ask.options
										.filter((each) => each.name === choice.label)
										.map((each) => ({ key, option: each.id })),
								)
								if (matching.length > 1) {
									return [false, from]
								}
								pick = matching[0]
							} else {
								pick = choice
							}
							if (pick === undefined) {
								return [undefined, from]
							}
							const ask = from.asks.get(pick.key)
							if (ask === undefined) {
								return [undefined, from]
							}
							const found = ask.options.find((each) => each.id === pick.option)
							if (pick.option !== null && found === undefined) {
								return [undefined, from]
							}
							const asks = new Map(from.asks)
							asks.delete(pick.key)
							const last = asks.size === 0
							return [
								{ ...pick, ask, last, kind: found?.kind },
								last ? { _tag: "Turning" } : { _tag: "Asking", asks },
							]
						},
					)
					if (claimed === undefined || claimed === false) {
						return claimed
					}
					const { ask, key, option, last, kind } = claimed
					yield* publish(() => feed.answered(key, option, kind))
					yield* connection.answerPermission(ask.id, option)
					if (last && !refused) {
						yield* options.told("working")
					}
					return true
				}),
			)

		const cancelled = (end: boolean) =>
			ordered(
				Effect.gen(function* () {
					const current = yield* Ref.get(phase)
					if (current._tag === "Ended" || (!end && current._tag === "Idle")) {
						return
					}
					if (end) {
						yield* markEnded()
						yield* Queue.end(waiting)
						// ended by its person, with what still waited: no turn begins on that, now or later
						unbegun = [...unbegun, ...waits]
						waits = []
						yield* keep
					} else {
						const stopping: Phase = { _tag: "Stopping" }
						yield* move(() => stopping)
						yield* Effect.forkIn(stillAtWork(stopping), scope)
					}
					if (current._tag === "Asking") {
						yield* publish(() =>
							Array.from(current.asks.keys()).flatMap((key) => feed.answered(key, null)),
						)
					}
					// asked again when its person presses Stop again: it may not have heard the first
					yield* connection.cancel(sessionId)
				}),
			)
		// outside of the order of what is said, as the end of its turn is said in it
		const end = cancelled(true).pipe(
			Effect.andThen(
				// written down first, for where kira takes none of it. Neither holds up the end of the process
				keepReply.pipe(
					Effect.andThen(Fiber.await(turns)),
					Effect.timeout(LAST_WORDS),
					Effect.ignore,
				),
			),
			Effect.andThen(connection.kill),
		)
		if (waits.length > 0) {
			yield* move(() => ({ _tag: "Turning" }))
			yield* Queue.offerAll(waiting, waits)
		}

		const runner: AcpRunner = {
			session: options.session,
			say: (text, attached = [], paths = [], attempt, before, kira) =>
				Effect.gen(function* () {
					// begun on before the connector was started again: its words are in the conversation, and
					// the turn if it was cut off is said to be. It came, and is not begun on twice
					if (attempt !== undefined && begun.some(({ id }) => id === attempt.id)) {
						yield* attempt.dispatch
						yield* attempt.confirm
						return true
					}
					if (
						attempt === undefined &&
						paths.length === 0 &&
						(yield* Ref.get(phase))._tag === "Asking"
					) {
						const answered = yield* answer({ label: text.trim() })
						if (answered !== undefined) {
							return answered
						}
					}
					const message: Said = {
						text,
						attached,
						paths,
						attempt,
						...(before === undefined ? {} : { before }),
						...(kira === undefined ? {} : { kira }),
					}
					if (attempt === undefined) {
						waits = [...waits, message]
					}
					// before it is answered for, and before anything of it is shown
					const not = yield* unwritten
					if (not !== undefined) {
						waits = waits.filter((each) => each !== message)
						return not
					}
					const admission = yield* Ref.modify(
						phase,
						(from): readonly [boolean | "asks" | "busy" | "queue", Phase] => {
							if (from._tag === "Ended") {
								return [false, from]
							}
							if (from._tag === "Idle") {
								// Reserve the empty runner and publish the message in one step.
								return Queue.offerUnsafe(waiting, message)
									? [true, { _tag: "Turning" }]
									: [false, from]
							}
							if (attempt !== undefined) {
								return [from._tag === "Asking" ? "asks" : "busy", from]
							}
							return ["queue", from]
						},
					)
					const came = admission === "queue" ? yield* Queue.offer(waiting, message) : admission
					if (attempt === undefined && came !== true) {
						waits = waits.filter((each) => each !== message)
						yield* keep
					}
					return came
				}),
			pick: (key, option) => Effect.map(answer({ key, option }), (taken) => taken === true),
			stop: cancelled(false),
			atRest: (work) => resting.withPermitsIfAvailable(1)(work),
			setMode: (mode) =>
				asksFirst !== undefined && mode !== asksFirst
					? Effect.succeed("refused" as const)
					: connection.setMode(sessionId, mode).pipe(
							Effect.andThen(ordered(worksAs(mode))),
							Effect.as("set" as const),
							Effect.catch((error) =>
								Effect.as(
									log(`The agent was not put in another mode. ${error.message}`),
									error._tag === "AcpGone" ? ("not_running" as const) : ("refused" as const),
								),
							),
						),
			setOption: (option, value) =>
				Effect.gen(function* () {
					// how it works is an option too to some agents, which `options` leaves out
					const { options: settings } = yield* Ref.get(offered)
					if (asksFirst !== undefined && !settings.some(({ id }) => id === option)) {
						return "refused" as const
					}
					const after = yield* connection.setOption(sessionId, option, value)
					yield* ordered(
						Effect.suspend(() => {
							set.set(option, value)
							return standsAt(after)
						}),
					)
					return "set" as const
				}).pipe(
					Effect.catch((error) =>
						Effect.as(
							log(`The agent was not set otherwise. ${error.message}`),
							error._tag === "AcpGone" ? ("not_running" as const) : ("refused" as const),
						),
					),
				),
			options: Ref.get(offered),
			end,
			exited: Deferred.await(exited),
		}

		return runner
	})
