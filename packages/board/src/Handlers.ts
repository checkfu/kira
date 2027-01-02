import { cautionsOf } from "./SkillImport.ts"
import { READY_BOTS } from "./ReadyBots.ts"
import { LINES_A_PAGE } from "./Activity.ts"
import { asksMoreNow } from "./AsksMore.ts"
import { hostsFrom } from "./Attached.ts"
import { attachedOrRefuse } from "./AttachedRead.ts"
import { cantBeginWords, monthOf } from "./BotBudgets.ts"
import { MEMORY_NOTE } from "./BotNotes.ts"
import type { Connection } from "./Connections.ts"
import { cellsOf } from "./DataTables.ts"
import { admitRpc, REACH } from "./Gate.ts"
import type { Rpc } from "./Gate.ts"
import { allConditionsOf, outwardOf, startingPolicies } from "./AutomationDefinition.ts"
import type { Trigger } from "./AutomationDefinition.ts"
import { graphOf } from "./AutomationGraph.ts"
import type { Graph } from "./AutomationGraph.ts"
import type { TraceStep } from "./Automations.ts"
import { traceShown } from "./AutomationTrace.ts"
import { Clock, Effect, Layer, Option } from "effect"
import type { Schema } from "effect"
import { Headers } from "effect/http"
import type { RpcMiddleware } from "effect/rpc"
import { actorOf } from "./Bots.ts"
import {
	Api,
	AutomationCalls,
	Caller,
	Gated,
	PageCalls,
	PeopleCalls,
	TalkCalls,
	WorkCalls,
} from "./Api.ts"
import type { ActionsOf, ApiOperation, StepTested } from "./ApiAutomation.ts"
import type { Board } from "./Board.ts"
import { personsOwn } from "./Approvals.ts"
import { makeDoor } from "./Door.ts"
import { GUEST_PATH } from "./PublicLinks.ts"
import { SCRIPT_KEY_STARTS } from "./Connect.ts"
import { automationHookPath, digestOf, newHookSecret, newMailSecret } from "./HookSecret.ts"
import { forFiling } from "./IssueTemplates.ts"
import { emailOf, personOnly } from "./People.ts"
import { reposOf } from "./ProjectRepos.ts"
import { ADDED_WITH } from "./Records.ts"
import { RUNS_AT_ONCE } from "./RunList.ts"
import { asking, isRefused, refusal } from "./Refused.ts"
import type { Refused } from "./Refused.ts"
import type { OwnProgram, ServerTried } from "./ToolServers.ts"
import type { Message } from "./Messages.ts"
import type { Actor, Change } from "./Values.ts"
import type { CodeEvent } from "./CodeFeed.ts"
import { NO_HOST, runIn } from "./CodeSessions.ts"
import type { NewCodeSession } from "./CodeSessions.ts"
import { soFar } from "./SoFar.ts"
import { personFor } from "./Values.ts"
import { ANYONE, vouches } from "./Vouching.ts"
import type { Vouching } from "./Vouching.ts"

/**
 * The headers that say who is calling. Only the server may set them, and a
 * caller must not be able to: an RPC message can carry headers of its own,
 * which the library adds to the request's. So the server passes names no
 * caller can know (`callerHeaders`), and these plain names are only what its
 * gate uses between its own workers, and what tests use.
 */
/** Each value these triggers' conditions compare with, once: what a page names them by. */
const conditionValues = (triggers: ReadonlyArray<Trigger>): ReadonlyArray<string> => [
	...new Set(
		triggers.flatMap((trigger) =>
			trigger.kind === "event"
				? allConditionsOf(trigger).flatMap((condition) =>
						Object.entries(condition).flatMap(([part, value]) =>
							part === "field"
								? []
								: typeof value === "string"
									? [value]
									: Array.isArray(value)
										? value.filter((each): each is string => typeof each === "string")
										: [],
						),
					)
				: [],
		),
	),
]

export const ACTOR_HEADER = "x-kira-actor"
export const AGENT_HEADER = "x-kira-agent"
/** The coding session whose own key a call to the door came with. */
const CODE_HEADER = "x-kira-code"
/** Set where the key is of a bot's chat that somebody else than its person woke. */
const BARE_HEADER = "x-kira-bare"
export interface CallerHeaders {
	readonly actor: string
	readonly bot: string
	readonly code: string
	readonly bare: string
}

/** The header the door's worker names the app's origin in, so a bot's links open in the app. */
export const APP_URL_HEADER = "x-kira-app-url"
/**
 * Where the door is, as the screens' worker knows it from its own address: set by that worker
 * only (every x-kira- header a caller sends is dropped first). A bot made in kira is given it.
 */
export const DOOR_URL_HEADER = "x-kira-door-url"
/**
 * The key a bot that lives in kira opens the door with, passed on by the door's worker for the
 * server to check. Never a caller's word: the door drops every x-kira- header it is sent.
 */
export const BOT_KEY_HEADER = "x-kira-bot-key"
/**
 * On a 401 from the workspace to the door's worker: the app's sign-in has
 * ended (disconnected, or its person removed), so the worker ends its grant.
 */
export const SIGNED_OUT_HEADER = "x-kira-signed-out"

/** Whether a call's name is one the gate knows: every call of the Api is. */
const isRpc = (name: string): name is Rpc => name in REACH

/** The plain names, as a test's caller sets them. The server never passes these. */
export const PLAIN_HEADERS: CallerHeaders = {
	actor: ACTOR_HEADER,
	bot: AGENT_HEADER,
	code: CODE_HEADER,
	bare: BARE_HEADER,
}

/** Names for the caller's headers that nothing outside this process can guess. */
export const callerHeaders = (secret: string): CallerHeaders => ({
	actor: `${ACTOR_HEADER}-${secret}`,
	bot: `${AGENT_HEADER}-${secret}`,
	code: `${CODE_HEADER}-${secret}`,
	bare: `${BARE_HEADER}-${secret}`,
})

/**
 * A read that failed for a reason the board didn't give (a database that
 * can't answer): logged under the call's name, as the bug it is, and
 * answered as Unavailable, a refusal the screen and the door can word and
 * try again, not a defect that fails the reader.
 */
export const unavailable =
	(name: string) =>
	<A, E>(read: Effect.Effect<A, E>): Effect.Effect<A, E | Refused> =>
		Effect.catchDefect(read, (defect) =>
			Effect.andThen(logUnreadable(name, defect), Effect.fail(refusal("Unavailable"))),
		)

/** The log line for a read that failed: its name, to find it by, and the defect. */
export const logUnreadable = (name: string, defect: unknown) =>
	Effect.logError(`${name} could not be read`, defect).pipe(Effect.annotateLogs({ read: name }))

const found = <A>(record: A | undefined): A => {
	if (record === undefined) {
		throw refusal("NotFound")
	}
	return record
}
/** What a step's try said, as the host answers it: the verdict, and the tool call it would make. */
interface StepSaid {
	readonly verdict: string
	readonly action?:
		| {
				readonly type: "tool"
				readonly node: string
				readonly name: string
				readonly arguments: Schema.Json | null
		  }
		| undefined
}

/**
 * What whoever holds the board gives its answers, each left out where there is nothing to give.
 */
export interface HandlerOptions {
	/** An import was confirmed or stopped: its job may have work, or a key to erase. */
	readonly importMoved?: (id: string) => Effect.Effect<void>
	/**
	 * Which of these machines have their line up. The board does not know: a
	 * line is held outside it, by whoever holds the board. Unsaid, none is up.
	 */
	readonly linesUp?: (machines: ReadonlyArray<string>) => Effect.Effect<ReadonlySet<string>>
	/**
	 * What a session that goes on from another needs and the board does not hold: whether a machine is
	 * connected and its connector can take one up, and what was said in one on the agent service.
	 * Unsaid, neither can be had.
	 */
	readonly goingOn?: {
		readonly takesUp: (machine: string) => Effect.Effect<boolean>
		/** the same, of a conversation had there before kira */
		readonly opens: (machine: string) => Effect.Effect<boolean>
		readonly saidIn: (run: string) => Effect.Effect<ReadonlyArray<CodeEvent>, Refused>
	}
	/** A session was purged: its machine's leftovers go (the worktree, the branch). Said with
	 * the machine that held it, when the board knew one. */
	readonly purged?: (id: string, machine: string | null) => Effect.Effect<void>
	/**
	 * Whether this workspace has an agents' host. Whoever holds the board
	 * starts the runs of the sessions that wait for one; without a host,
	 * hosted sessions are refused in words.
	 */
	readonly hosted?: boolean
	/** Whether a tracker's address is set, to import from. */
	readonly tracker?: boolean
	/**
	 * A Checkfu run's steps as Checkfu ran them, each output already shown as a trace shows it; what
	 * each step's version wrote is put beside it here. Whoever holds the board reads Checkfu; unsaid,
	 * there is none to read.
	 */
	readonly stepsOf?: (checkfuRun: string) => Effect.Effect<ReadonlyArray<TraceStep>, Refused>
	/**
	 * A step of a graph tried without a run: what the host resolved of it and would call, as its
	 * test answers. Whoever holds the board reads the agents' host; unsaid, there is none to ask.
	 */
	readonly testStep?: (
		graph: Graph,
		step: string,
		samples: Record<string, Schema.Json>,
	) => Effect.Effect<StepSaid, Refused>
	/**
	 * Whether the agent service can call a tool of a connection by its name, with the credential it
	 * holds for the server: null when it can, else why not, in words. Unsaid, nothing can be checked.
	 */
	readonly checkTool?: (connection: Connection, tool: string) => Effect.Effect<string | null>
	/**
	 * A machine that runs its owner's bots: asked to start a program they allowed there and list its
	 * tools, and to look again now at what kira names. Whoever holds the board reaches the machines;
	 * unsaid, none can be.
	 */
	readonly botMachine?: {
		readonly attempt: (machine: string, program: OwnProgram) => Effect.Effect<ServerTried, Refused>
		readonly look: (machine: string) => Effect.Effect<void>
	}
	/**
	/**
	 * An API app's operations, from the document its host keeps for its catalogue entry. Whoever
	 * holds the board reads the agents' host; unsaid, there is none to ask.
	 */
	readonly catalogActions?: (entry: string) => Effect.Effect<ReadonlyArray<ApiOperation>, Refused>
	/**
	 * Whom the deployment vouches for: an address nobody here has seen is let in, to start the
	 * workspace or to join it without an invitation, only when it says so. A deployment always says;
	 * left out, here, it is anyone (a test, a tool, a local run).
	 */
	readonly vouching?: Vouching
}

/** Refused where a machine is away, or its connector is too old for what a start asks of it. */
const ableTo = (can: Effect.Effect<boolean>) =>
	Effect.flatMap(can, (able) =>
		able
			? Effect.void
			: Effect.fail(
					refusal(
						"Unavailable",
						"That machine can't go on from that right now: it isn't connected, or its connector needs an update.",
					),
				),
	)

/**
 * The answers to everything in `Api`, from one board. Reading needs a
 * member; changing needs one too, and writes who it was into history.
 */
export const handlers = (
	board: Board,
	names: CallerHeaders,
	{
		importMoved = () => Effect.void,
		linesUp = () => Effect.succeed(new Set()),
		purged = () => Effect.void,
		hosted = false,
		tracker = false,
		goingOn = {
			takesUp: () => Effect.succeed(false),
			opens: () => Effect.succeed(false),
			saidIn: () => Effect.fail(refusal("Unavailable", "What was said there can't be read here.")),
		},
		stepsOf = () => Effect.fail(refusal("Unavailable", "Runs' steps can't be read here.")),
		testStep,
		catalogActions,
		checkTool = () => Effect.succeed("Tools can't be checked here: there is no agent service."),
		botMachine = {
			attempt: () => Effect.fail(refusal("Unavailable", "No machine can be reached here.")),
			look: () => Effect.void,
		},
		vouching = ANYONE,
	}: HandlerOptions = {},
) => {
	/** Whether the deployment vouches for this address. */
	const vouched = (email: string) => vouches(vouching, email)
	/**
	 * Whether this address may come in as a new face: the board already knows it (invited, or a
	 * person before), or the deployment vouches for it. The board's own rules go on from there:
	 * a removed person stays out, an invited one joins by accepting.
	 */
	const mayCome = (email: string) => board.people.get(email) !== undefined || vouched(email)
	/** A refusal in words where there is no host: the caller is a member already, the gate saw to it. */
	const hosting = hosted ? Effect.void : Effect.fail(refusal("NotAllowedHere", NO_HOST))
	// a person's yes runs the held command through the door it came in by
	const door = makeDoor(board, hosted)
	/** What a doc's home names, for a page to link to: an issue by number, a row or a doc by id. */
	const underOf = (home: string | null) => {
		if (home === null) {
			return null
		}
		const id = home.slice(home.indexOf(":") + 1)
		if (home.startsWith("issue:")) {
			const issue = board.issues.get(id)
			return issue === undefined
				? null
				: {
						type: "issue" as const,
						number: issue.number,
						title: issue.title,
						project: issue.project,
					}
		}
		if (home.startsWith("row:")) {
			const [row] = board.tables.cardsOf([id])
			return row === undefined
				? null
				: { type: "row" as const, id, title: row.name || "Untitled row" }
		}
		const doc = board.docs.get(id)
		return doc === undefined ? null : { type: "doc" as const, id: doc.id, title: doc.title }
	}
	const signedIn = (headers: Headers.Headers) =>
		Effect.mapError(Effect.fromOption(Headers.get(headers, names.actor)), () =>
			refusal("SignedOut"),
		)
	/** The member calling, and the bot acting for them if one is. */
	const member = (headers: Headers.Headers) =>
		Effect.gen(function* () {
			const email = yield* signedIn(headers)
			const bot = Option.getOrNull(Headers.get(headers, names.bot))
			const at = yield* Clock.currentTimeMillis
			return yield* asking(() => board.bots.admit(email, bot, bot === null ? "screen" : "mcp", at))
		})
	/**
	 * The gate (Gate.ts), which every RPC but Me and Join passes: a member, then
	 * whether this one may send it. A refusal of its own is noted in the gate log.
	 */
	const gate = (name: Rpc, headers: Headers.Headers) =>
		Effect.tap(member(headers), (actor) =>
			Effect.tapError(
				asking(() => admitRpc(name, actor, board)),
				(refused) => Effect.sync(() => board.refusals.note(name, refused.tag, actor)),
			),
		)
	/**
	 * A read: for members only. Someone not let in is refused, as an answer
	 * the screen can word, not a defect.
	 */
	/** A message that still stands: not retracted, not purged. Anyone in the workspace reads it. */
	const standingMessage = (id: string) => {
		const message = board.messages.get(id)
		if (message === undefined || message.archived) {
			throw refusal("NotFound", "That message is gone.")
		}
		return message
	}
	/** The issues a history's lines name as what one duplicated or was under, now or before. */
	const issuesNamed = (history: ReadonlyArray<Change>) => {
		const ids = new Set(
			history.flatMap((line) =>
				line.type === "issue" && (line.field === "original" || line.field === "parent")
					? [line.was, line.now].filter((value) => typeof value === "string")
					: [],
			),
		)
		return [...ids].flatMap((id) => {
			const one = board.issues.get(id)
			return one === undefined ? [] : [{ id, number: one.number, title: one.title }]
		})
	}
	/** Messages with what each carries: files, emoji, sessions, its pin, and whether its words are outside's. */
	const carried = (messages: ReadonlyArray<Message>) => {
		const ids = messages.map((message) => message.id)
		const outside = board.outsideAmong("message", ids)
		const runs = board.madeInRuns("message", ids)
		const files = Map.groupBy(board.files.onMessages(ids), (file) => file.home)
		const emoji = Map.groupBy(board.emoji.on(ids), (each) => each.message)
		const asked = Map.groupBy(board.code.askedIn(ids), (each) => each.message)
		const pinned = board.pins.pinnedAmong(ids)
		return messages.map((message) => {
			const outsideWhy = !outside.has(message.id)
				? null
				: message.by === message.author
					? "read"
					: board.bots.outsideWhy(message.by, message.author, message.createdAt)
			return {
				...message,
				pinned: pinned.has(message.id),
				...(pinned.get(message.id) === undefined ? {} : { pinnedBy: pinned.get(message.id) }),
				sessions: (asked.get(message.id) ?? []).map((each) => each.session),
				outside: outside.has(message.id),
				outsideWhy,
				outsideRead:
					outsideWhy === "read" ? (board.bots.marked(message.by, message.createdAt) ?? null) : null,
				run: runs.get(message.id) ?? null,
				files: files.get(message.id) ?? [],
				emoji: (emoji.get(message.id) ?? []).map(({ emoji: mark, members }) => ({
					emoji: mark,
					members,
				})),
			}
		})
	}
	/**
	 * A home the caller may read, or NotFound: a direct conversation is nothing to anyone but its
	 * members, not even there. The one rule, `board.mayReadHome`.
	 */
	const inReach = (homeType: string, home: string, actor: Actor): void => {
		if (!board.mayReadHome(homeType, home, board.readerOf(actor))) {
			throw refusal("NotFound")
		}
	}
	/**
	 * A message a Code session may start from, or the refusal. A session is the workspace's to
	 * see, so one started from a direct conversation would show it. The one rule for every way a
	 * session starts.
	 */
	const startable = (askedIn: string, actor: Actor): void => {
		inReach("message", askedIn, actor)
		const home = board.channels.get(standingMessage(askedIn).home)
		if (home?.direct === true) {
			throw refusal(
				"BadInput",
				"A session can't start from a direct conversation: start it from a channel or an issue.",
			)
		}
	}
	/**
	 * The caller the gate admitted. Asked for as an option, so a handler needs nothing in its type (the
	 * group's layers would each ask for `Caller` of the handlers that are not theirs): a call that reached
	 * a handler without the gate has no caller, and is refused as a signed-out one is.
	 */
	const caller = Effect.flatMap(
		Effect.serviceOption(Caller),
		Option.match({
			onNone: () => Effect.fail(refusal("SignedOut")),
			onSome: (actor) => Effect.succeed(actor),
		}),
	)
	/**
	 * A piece of the board, done for the caller the gate admitted (`Gated`): a refusal of the board's is
	 * the call's failure, anything else a defect. Whether a read that cannot be answered is Unavailable,
	 * and a refusal noted in the gate's log, is the gate's, once, by the call's name.
	 */
	// the door says its own address on every request it brings: the workspace keeps the last,
	// so an automation with no bot of its own has an address to reach kira by
	const seenDoor = (headers: Headers.Headers): void => {
		const url = Option.getOrNull(Headers.get(headers, DOOR_URL_HEADER))
		if (url !== null) {
			board.hosted.seenDoor(url)
		}
	}

	/** What a start's words name of kira, read for the one who starts it, on the host they came to. */
	const namedBy = (actor: Actor, prompt: string, headers: Headers.Headers) =>
		attachedOrRefuse(
			board,
			personFor(actor),
			actor.at,
			prompt,
			hostsFrom((name) => Option.getOrUndefined(Headers.get(headers, name))),
		)
	const acting = <A>(work: (actor: Actor) => A) =>
		Effect.flatMap(caller, (actor) => asking(() => work(actor)))
	/** What a start needs first that opens a conversation from before kira: a machine that can. */
	const opensIt = ({ id, machine, conversation }: NewCodeSession) =>
		conversation === undefined
			? Effect.void
			: Effect.flatMap(
					acting(() => board.code.get(id) !== undefined),
					(isMade) => (isMade ? Effect.void : ableTo(goingOn.opens(machine))),
				)
	/**
	 * What a start needs first where it goes on from another session: a machine that can take it up, and
	 * the words of one the agent service holds. Null for those the board holds itself, and for a start
	 * asked for again, which is there already.
	 */
	const wordsBefore = (
		{ id, after }: { readonly id: string; readonly after?: string },
		machine: string | null,
	): Effect.Effect<string | null, Refused> =>
		after === undefined
			? Effect.succeed(null)
			: Effect.gen(function* () {
					const { isMade, run } = yield* acting((actor) => {
						const first = found(board.code.get(after))
						return {
							isMade: board.code.get(id) !== undefined,
							// someone else's is refused as it starts, and not read for it
							run: first.owner === personFor(actor) ? runIn(first.life) : null,
						}
					})
					if (isMade) {
						return null
					}
					if (machine !== null) {
						yield* ableTo(goingOn.takesUp(machine))
					}
					return run === null ? null : soFar(yield* goingOn.saidIn(run))
				})
	const answers = Api.of({
		// Read under the same guard as every other read: a database that can't answer is
		// Unavailable, which the screen words and tries again, where a throw here failed the
		// first call every page makes.
		Me: (_, { headers }) =>
			Effect.flatMap(Effect.zip(signedIn(headers), Clock.currentTimeMillis), ([email, at]) => {
				seenDoor(headers)
				return unavailable("Me")(
					asking(() => ({
						email,
						// a name only once they have joined: an invited person's row holds their address as a
						// placeholder, and a screen that took it for a name would never offer them Join
						name: ((known) => (known?.state === "active" ? known.name : null))(
							board.people.get(email),
						),
						prefix: board.settings.prefix(),
						formerPrefixes: board.prefixes.former(),
						mayJoin: mayCome(email) && board.people.mayJoin(email, at, vouched(email)),
						claiming: board.people.claiming(),
						agentService: hosted,
						tracker,
					})),
				)
			}),
		Join: ({ name, prefix }, { headers }) =>
			Effect.gen(function* () {
				const email = yield* signedIn(headers)
				const bot = Option.getOrNull(Headers.get(headers, names.bot))
				const at = yield* Clock.currentTimeMillis
				const actor = actorOf(email, bot, bot === null ? "screen" : "mcp", at)
				yield* asking(() => {
					if (!mayCome(email)) {
						throw refusal("NotInvited")
					}
					return prefix === undefined
						? board.people.join(email, name, actor, vouched(email))
						: board.claim(prefix, email, name, actor)
				})
			}),
		// everyone the workspace knows, each with their state: the invited and the removed too,
		// since history still names them
		People: (_) => acting((actor) => board.people.everyone(actor.at)),
		// you rename yourself: the payload names no one, the signed-in person is who is renamed
		PersonRename: ({ name }) => acting((actor) => board.people.rename(actor.by, name, actor)),
		PersonInvite: ({ email, role }) => acting((actor) => board.people.invite(email, actor, role)),
		PersonWithdraw: ({ email }) => acting((actor) => board.people.withdraw(email, actor)),
		PersonSetRole: ({ email, role }) => acting((actor) => board.setRole(email, role, actor)),
		PersonEndSignIns: ({ email }) => acting((actor) => board.endSignIns(email, actor)),
		PersonRemove: ({ email, key, automationsTo }) =>
			acting((actor) => board.removePerson(email, actor, key, automationsTo)),
		Bots: (_) =>
			acting((actor) =>
				board.bots
					.of(personFor(actor))
					.map((bot) => ({ ...bot, memory: board.docs.memory(bot.id)?.id ?? null })),
			),
		BotNames: (_) => acting(() => board.bots.names()),
		BotDisconnect: ({ id }) => acting((actor) => board.disconnectBot(id, actor)),
		ScriptKeyMake: ({ name }) =>
			Effect.gen(function* () {
				const id = `agent_${(yield* newHookSecret).secret.slice(0, 32)}`
				const key = `${SCRIPT_KEY_STARTS}${(yield* newHookSecret).secret}`
				const digest = yield* digestOf(key)
				return yield* acting((actor) => ({
					bot: board.scriptKeys.make(id, name, digest, actor),
					key,
				}))
			}),
		Pulse: (_) => acting(() => board.pulse()),
		HostedBots: (_) =>
			acting((actor) =>
				board.hosted.of(personFor(actor)).map((bot) => {
					const more = asksMoreNow(board, bot, actor.at)
					return more === undefined ? bot : { ...bot, asksMore: more }
				}),
			),
		HostedBotsShared: (_) => acting((actor) => board.hosted.sharedWith(personFor(actor))),
		// a bot is refused as a bot first; a person, where there is no host to make it on
		HostedBotMake: ({ bot }, { headers }) =>
			acting((actor) => {
				personOnly("MakeBot", actor)
				if (!hosted) {
					throw refusal("NotAllowedHere", NO_HOST)
				}
				return board.hosted.make(
					bot,
					actor,
					Option.getOrNull(Headers.get(headers, DOOR_URL_HEADER)),
				)
			}),
		HostedBotCopy: ({ from, id, zone, first }, { headers }) =>
			acting((actor) => {
				personOnly("MakeBot", actor)
				if (!hosted) {
					throw refusal("NotAllowedHere", NO_HOST)
				}
				const had = first === true ? board.hosted.firstOf(personFor(actor)) : undefined
				if (had !== undefined) {
					return { bot: had, left: [] }
				}
				return board.copyBot(
					from,
					id,
					zone,
					actor,
					Option.getOrNull(Headers.get(headers, DOOR_URL_HEADER)),
				)
			}),
		BotFileGet: ({ of }) => acting((actor) => board.botFiles.of(of, actor)),
		BotFileLook: ({ file, zone }) => acting((actor) => board.botFiles.look(file, zone, actor)),
		BotFileBring: ({ file, ...options }, { headers }) =>
			acting((actor) => {
				if (!hosted) {
					throw refusal("NotAllowedHere", NO_HOST)
				}
				return board.botFiles.bring(
					file,
					options,
					actor,
					Option.getOrNull(Headers.get(headers, DOOR_URL_HEADER)),
				)
			}),
		HostedBotEdit: ({ id, edit }) => acting((actor) => board.hosted.edit(id, edit, actor)),
		HostedBotRemove: ({ id }) =>
			acting((actor) => {
				board.hosted.own(id, actor)
				return board.disconnectBot(id, actor)
			}),
		HostedBotVersions: ({ id }) => acting((actor) => board.botVersions(id, actor)),
		HostedBotsRetired: (_) => acting((actor) => board.hosted.retired(personFor(actor))),
		HostedBotRestore: ({ id }) => acting((actor) => board.restoreBot(id, actor)),
		HostedBotDelete: ({ id }) => acting((actor) => board.deleteBot(id, actor)),
		HostedBotRetry: ({ id }, { headers }) =>
			acting((actor) =>
				board.hosted.retry(id, actor, Option.getOrNull(Headers.get(headers, DOOR_URL_HEADER))),
			),
		BotChatsMine: (_) => acting((actor) => board.hosted.chatsOf(personFor(actor))),
		BotChats: ({ bot }) => acting((actor) => board.hosted.chats(bot, personFor(actor))),
		BotReplyPins: (_) => acting((actor) => board.hosted.replyPins(actor)),
		BotReplyPin: ({ chat, turn, pinned }) =>
			acting((actor) => board.hosted.pinReply(chat, turn, pinned, actor)),
		BotReplyReactions: ({ chat }) => acting((actor) => board.botReactions.of(chat, actor)),
		BotReplyReact: (mark) => acting((actor) => board.botReactions.set(mark, actor)),
		BotChatGet: ({ id }) => acting((actor) => board.hosted.readChat(id, actor)),
		BotChatCosts: ({ id }) =>
			acting((actor) => {
				board.hosted.readChat(id, actor)
				return board.costs.turns(id)
			}),
		BotSpend: ({ bot }) =>
			acting((actor) => {
				const { owner } = found(board.hosted.get(bot))
				const person = emailOf(personFor(actor))
				const own = owner === person
				if (!board.hosted.reaches(bot, person)) {
					throw refusal("NotFound")
				}
				return {
					month: board.costs.ofBot(bot, monthOf(actor.at).from),
					standing: board.botBudgets.standing(bot, actor.at),
					tasks: own ? board.costs.ofTasks(bot) : [],
				}
			}),
		BotChatMade: ({ id, asked }) => acting((actor) => board.chatMade(id, asked, actor)),
		BotChatHandoffs: ({ id }) =>
			acting((actor) => {
				board.hosted.readChat(id, actor)
				return board.handoffs.ofChat(id)
			}),
		BotChatHelpers: ({ id }) =>
			acting((actor) => {
				board.hosted.readChat(id, actor)
				return board.helpers.ofChat(id)
			}),
		BotHelpersStop: ({ set }) => acting((actor) => board.helpers.stop(set, actor)),
		BotKeysForget: ({ bot }) => acting((actor) => board.botMachines.forgetKeys(bot, actor)),
		BotPrograms: ({ bot }) => acting((actor) => board.botPrograms.list(bot, actor)),
		BotProgramAdd: ({ program }) => acting((actor) => board.botPrograms.add(program, actor)),
		BotProgramCheck: ({ id }) =>
			Effect.flatMap(
				acting((actor) => board.botPrograms.toCheck(id, actor)),
				({ machine, program }) =>
					Effect.flatMap(botMachine.attempt(machine, program), (result) =>
						acting((actor) => board.botPrograms.tried(id, result, actor)),
					),
			),
		// its agents that run now have what was confirmed, and no more what was taken away, at once
		BotProgramConfirm: ({ id, tools }) =>
			Effect.tap(
				acting((actor) => board.botPrograms.confirm(id, tools, actor)),
				({ machine }) => botMachine.look(machine),
			),
		BotProgramRemove: ({ bot, id }) =>
			Effect.flatMap(
				acting((actor) => board.botPrograms.remove(id, bot, actor)),
				(machine) => (machine === null ? Effect.void : botMachine.look(machine)),
			),
		BotChatStart: ({ chat }) =>
			acting((actor) => {
				personOnly("ChatWithBot", actor)
				board.opened.mark(personFor(actor), chat.id, actor.at)
				if (!hosted) {
					throw refusal("NotAllowedHere", NO_HOST)
				}
				const at =
					board.hosted.chat(chat.id) === undefined &&
					// what runs on its person's own machine is on their own plan, and in no limit of kira's
					(chat.asideOf !== undefined || board.botMachines.engine(chat.bot) === null)
						? board.botBudgets.atLimit(chat.bot, actor.by, actor.at)
						: null
				if (at !== null) {
					throw refusal("BadInput", cantBeginWords(at))
				}
				return board.hosted.startChat(chat, actor)
			}),
		BotNotes: ({ bot }) =>
			acting((actor) => {
				const person = personFor(actor)
				const notes = board.botNotes.list(bot, person)
				// its old memory doc held words that are in no note: too long to be one, or not moved yet
				const unmoved =
					board.docs.memoryText(bot).trim() !== "" &&
					!notes.some((each) => each.path === MEMORY_NOTE) &&
					board.botNotes.history(bot, MEMORY_NOTE, actor).length === 0
				return { notes, unmoved }
			}),
		BotNoteSearch: ({ bot, query }) =>
			acting((actor) => board.botNotes.search(bot, personFor(actor), query)),
		BotNoteGet: ({ bot, path }) =>
			acting((actor) => board.botNotes.get(bot, personFor(actor), path) ?? null),
		BotNoteHistory: ({ bot, path }) => acting((actor) => board.botNotes.history(bot, path, actor)),
		BotNoteSave: ({ bot, path, text, base }) =>
			acting((actor) => board.botNotes.save(bot, path, text, base, actor)),
		BotNoteDrop: ({ bot, path }) => acting((actor) => board.botNotes.drop(bot, path, actor)),
		BotNoteProposals: ({ bot }) => acting((actor) => board.noteProposals.of(bot, actor)),
		BotNoteProposalAnswer: ({ id, add }) =>
			acting((actor) => board.noteProposals.answer(id, add, actor)),
		BotSuggestions: ({ bot }) => acting((actor) => board.botSuggestions.of(bot, actor)),
		BotSuggestionAnswer: ({ id, answer }) =>
			acting((actor) => board.botSuggestions.answer(id, answer, actor)),
		MachineActPutBack: ({ act }) => acting((actor) => board.machineActs.putBack(act, actor)),
		BotCheckIn: ({ bot }) => acting((actor) => board.botSuggestions.checkIn(bot, actor)),
		BotCheckInSet: ({ bot, on, timezone }) =>
			acting((actor) => board.botSuggestions.setCheckIn(bot, on, timezone, actor)),
		BotLearning: ({ bot }) => acting((actor) => board.botLearning.get(bot, actor)),
		BotLearningSet: ({ bot, on }) => acting((actor) => board.botLearning.set(bot, on, actor)),
		SkillList: ({ archived }) => acting((actor) => board.skills.list(archived, personFor(actor))),
		SkillGet: ({ id }) =>
			acting((actor) => {
				const skill = board.skills.seenBy(id, personFor(actor))
				if (skill === undefined) {
					throw refusal("NotFound")
				}
				return {
					skill,
					history: board.records.withUndo(board.history("skill", id)),
					over: board.skills.over(skill) ?? null,
					cautions:
						skill.source === null
							? []
							: cautionsOf(skill, board.skills.filesHeld(skill.files.map(({ digest }) => digest))),
				}
			}),
		SkillFileGet: ({ id, digest }) =>
			acting((actor) => {
				const skill = board.skills.seenBy(id, personFor(actor))
				const [file] =
					skill?.files.some((each) => each.digest === digest) === true
						? board.skills.filesHeld([digest])
						: []
				if (file === undefined) {
					throw refusal("NotFound")
				}
				return file.encoding === "utf8" ? file.content : null
			}),
		SharedNotesGet: () => acting((actor) => board.sharedNotes.page(personFor(actor))),
		SharedNoteGet: ({ id }) =>
			acting(() => {
				const note = board.sharedNotes.get(id)
				if (note === undefined) {
					throw refusal("NotFound")
				}
				return { note, history: board.records.withUndo(board.history("shared_note", id)) }
			}),
		SharedNoteMake: ({ note, key }) => acting((actor) => board.sharedNotes.make(note, actor, key)),
		SharedNoteEdit: ({ change: edit, key }) =>
			acting((actor) => board.sharedNotes.save(edit, actor, key)),
		SharedNoteArchive: ({ id, archived, key }) =>
			acting((actor) => board.sharedNotes.archive(id, archived, actor, key)),
		SharedNotePropose: ({ note }) => acting((actor) => board.sharedNotes.propose(note, actor)),
		SharedNoteAnswer: ({ id, yes, key }) =>
			acting((actor) => board.sharedNotes.answer(id, yes, actor, key)),
		AboutMeSave: ({ text, was }) =>
			acting((actor) => board.sharedNotes.aboutSave(text, was, actor)),
		SkillMake: ({ skill, key }) => acting((actor) => board.skills.make(skill, actor, key)),
		SkillEdit: ({ change: edit, key }) => acting((actor) => board.skills.save(edit, actor, key)),
		SkillArchive: ({ id, archived, key }) =>
			acting((actor) => board.skills.archive(id, archived, actor, key)),
		HostedBotSkills: ({ id, was, to, key }) =>
			acting((actor) => {
				board.hosted.own(id, actor)
				board.skills.give(id, was, to, actor, key)
				const bot = board.hosted.get(id)
				if (bot === undefined) {
					throw refusal("NotFound")
				}
				return bot
			}),
		BotNoteUndo: ({ bot, seq }) => acting((actor) => board.botNotes.undo(bot, seq, actor)),
		BotTemplates: (_) =>
			acting((actor) => {
				const names = new Map(board.people.list().map((each) => [each.email, each.name]))
				const own = READY_BOTS.map(({ tasks, watches, ...bot }) => ({
					...bot,
					byName: "kira",
					ready: true,
					// in the caller's own time zone once copied
					tasks: tasks.map((task) => ({ ...task, timezone: "UTC" })),
					watches: watches.map(({ prompt, phrase, event }) => ({
						prompt,
						phrase: phrase ?? event ?? "",
					})),
				}))
				const offered = board.hosted.templates(personFor(actor)).map((template) => ({
					...template,
					byName: names.get(template.by) ?? template.by,
					tasks: board
						.templateParts(template.id, template.by, actor.at)
						.tasks.map(({ prompt, cron, timezone }) => ({ prompt, cron, timezone })),
					watches: board
						.templateParts(template.id, template.by, actor.at)
						.watches.map(({ prompt, phrase }) => ({ prompt, phrase })),
					ready: false,
					purpose: board.hosted.get(template.id)?.purpose ?? "",
				}))
				return [...own, ...offered]
			}),
		BotWatches: ({ bot }) => acting((actor) => board.watches.of(bot, personFor(actor))),
		BotWatchAdd: ({ watch }) => acting((actor) => board.watches.add(watch, actor)),
		BotWatchAddress: ({ id }) =>
			Effect.flatMap(newHookSecret, ({ secret, digest }) =>
				acting((actor) => {
					board.watches.makeAddress(id, digest, actor)
					return { path: automationHookPath(id, secret) }
				}),
			),
		BotWatchRunsIn: ({ id, runsIn }) => acting((actor) => board.watches.runsIn(id, runsIn, actor)),
		BotWatchCheck: ({ id }) => acting((actor) => board.watches.check(id, actor)),
		BotWatchPause: ({ id, paused }) => acting((actor) => board.watches.pause(id, paused, actor)),
		BotWatchRemove: ({ id }) => acting((actor) => board.watches.remove(id, actor)),
		BotChatEdit: ({ id, field, was, to, key }) =>
			acting((actor) => board.editChat(id, field, was, to, actor, key)),
		BotChatSeen: ({ id, at }) => acting((actor) => board.hosted.seen(id, at, actor)),
		ConversationsOpened: (_) => acting((actor) => board.opened.list(personFor(actor))),
		ConversationOpen: ({ id }) =>
			acting((actor) =>
				id.startsWith("group_") ? board.botGroups.open(id, actor) : board.hosted.open(id, actor),
			),
		BotUnread: ({ item }) => acting((actor) => board.hosted.unread(item, actor)),
		BotPlacesGet: (_) => acting((actor) => board.botPlaces.of(personFor(actor))),
		BotPlacesSet: ({ change }) => acting((actor) => board.botPlaces.change(change, actor)),
		BotsMuted: (_) => acting((actor) => board.hosted.muted(personFor(actor))),
		BotMute: ({ id, on }) => acting((actor) => board.hosted.mute(id, on, actor)),
		BotVoices: (_) => acting((actor) => board.hosted.voices(personFor(actor))),
		BotVoiceSet: (set) => acting((actor) => board.hosted.setVoice(set, actor)),
		BotChatRetry: ({ id }) => acting((actor) => board.hosted.retryChat(id, actor)),

		IssueList: ({ filter, order, group, after, take }) =>
			acting(() =>
				board.issues.list(filter, {
					take,
					...(order === undefined ? {} : { order }),
					...(group === undefined ? {} : { group }),
					...(after === undefined ? {} : { after }),
				}),
			),
		IssuePlace: ({ number, filter, order, group, columns }) =>
			acting(() =>
				board.issues.place(number, filter, {
					...(order === undefined ? {} : { order }),
					...(group === undefined ? {} : { group }),
					...(columns === undefined ? {} : { columns }),
				}),
			),
		IssueCounts: ({ filter }) => acting(() => board.issues.counts(filter)),
		IssueDelegation: ({ id }) => acting((actor) => board.delegations.stateOf(id, actor.at)),
		IssueGet: ({ number }) =>
			acting(() => {
				const issue = found(board.issues.byNumber(number))
				const original = issue.original === null ? undefined : board.issues.get(issue.original)
				const parent = issue.parent === null ? undefined : board.issues.get(issue.parent)
				const { history, earlier } = board.activityPage("issue", issue.id, null)
				return {
					issue,
					history,
					earlier,
					outside: board.outside("issue", issue.id).filter((field) => field !== "archived"),
					original:
						original === undefined
							? null
							: { id: original.id, number: original.number, title: original.title },
					duplicates: board.issues.duplicatesOf(issue.id),
					parent:
						parent === undefined
							? null
							: { id: parent.id, number: parent.number, title: parent.title },
					subIssues: board.issues.subIssuesOf(issue.id),
					links: board.links.of("issue", issue.id),
					pullRequests: board.pullRequests.fixing(issue.id),
					repeats: board.repeats.of(issue.id),
					named: issuesNamed(history),
				}
			}),
		ActivityPage: ({ type, id, before }) =>
			acting(() => {
				found(type === "issue" ? board.issues.get(id) : board.projects.get(id))
				const page = board.activityPage(
					type,
					id,
					before ?? null,
					"with milestones",
					before === undefined ? LINES_A_PAGE * 2 : LINES_A_PAGE,
				)
				return { ...page, named: issuesNamed(page.history) }
			}),
		IssueFile: ({ issue, key }) => acting((actor) => board.issues.file(issue, actor, key)),
		IssueReorder: ({ id, before, under }) => acting(() => board.issues.reorder(id, before, under)),
		IssueCopy: ({ from, id, key }) => acting((actor) => board.issues.copy(from, id, actor, key)),
		IssueEdit: ({ id, field, was, to, key }) =>
			acting((actor) => board.issues.edit(id, field, was, to, actor, key)),
		IssueEditMany: ({ edits, key }) =>
			acting((actor) =>
				edits.map(({ id, field, was, to }, at) => {
					try {
						// one press, so one undo: each line is under the press's key
						board.issues.edit(
							id,
							field,
							was,
							to,
							actor,
							at === 0 ? key : `${key}${ADDED_WITH}${at}`,
						)
						return { id, reason: null }
					} catch (error) {
						if (!isRefused(error)) {
							throw error
						}
						return { id, reason: error.message }
					}
				}),
			),

		ProjectList: ({ filter, after, take }) =>
			acting(() =>
				board.projects.list(filter, { take, ...(after === undefined ? {} : { after }) }),
			),
		ProjectGet: ({ id }) =>
			acting(() => {
				const project = found(board.projects.get(id))
				return {
					project,
					...board.activityPage("project", id, null, "with milestones"),
					outside: board.outside("project", id).filter((field) => field !== "archived"),
					links: board.links.of("project", id),
					left: board.code.leftOn(id),
					answers: board.projects.answers(project),
					...(project.repo === null ? {} : { hook: board.hookEvents.of(project.repo) }),
					moreHooks: reposOf(project)
						.slice(1)
						.map(({ repo }) => ({ repo, hook: board.hookEvents.of(repo) })),
				}
			}),
		ProjectCreate: ({ project, key }) =>
			acting((actor) => board.projects.create(project, actor, key)),
		ProjectEdit: ({ id, field, was, to, key }) =>
			acting((actor) => {
				if (typeof was !== "object" || was === null) {
					// Older pages saw only one date. They cannot authorize changing a second.
					return board.projects.edit(id, field, was, to, actor, key, null)
				}
				if (field !== "start" && field !== "target") {
					throw refusal("BadInput")
				}
				const other = field === "start" ? was.target : was.start
				return board.projects.edit(id, field, was[field], to, actor, key, other)
			}),
		IssuePurge: ({ id, key }) => acting((actor) => board.issues.purge(id, actor, key)),
		ProjectAllowTools: ({ id, connection, digest, key }) =>
			acting((actor) => board.projectTools.allow(id, connection, digest, actor, key)),
		ProjectPurge: ({ id, key }) => acting((actor) => board.projects.purge(id, actor, key)),

		DocList: ({ filter }) => acting(() => board.docs.list(filter)),
		DocGet: ({ id }) =>
			acting((actor) => ({
				doc: found(board.docs.get(id)),
				under: underOf(found(board.docs.get(id)).home),
				row: board.docs.rowOver(id),
				history: board.activityPage("doc", id, null).history,
				made: board.madeLine("doc", id),
				outside: [
					...board.outside("doc", id).filter((field) => field !== "archived" && field !== "body"),
					// a bot's memory is its own words to everyone else, as an untrusted bot's are
					...(board.outside("doc", id).includes("body") || board.docs.bornOutside(id, actor.by)
						? ["body"]
						: []),
				],
				versions: board.docs.versions(id, LINES_A_PAGE),
			})),
		DocVersionGet: ({ id, digest }) => acting(() => found(board.docs.version(id, digest))),
		DocMentionedIn: ({ id }) =>
			acting((actor) => {
				found(board.docs.get(id))
				return board.mentionsOfDoc(id, board.readerOf(actor))
			}),
		DocEdits: ({ id }) =>
			acting(() => {
				found(board.docs.get(id))
				return board.docs.edits(id)
			}),
		DocCreate: ({ doc, key }) => acting((actor) => board.docs.create(doc, actor, key)),
		FileDuplicate: ({ id, copy, key }) =>
			acting((actor) => board.duplicates.duplicate(id, copy, actor, key)),
		DocEdit: ({ id, field, was, to, key }) =>
			acting((actor) => board.docs.edit(id, field, was, to, actor, key)),
		DocMove: ({ id, from, to, key }) =>
			acting((actor) => board.docs.move(id, from, to, actor, key)),
		DocSave: ({ id, was, text, key, back }) =>
			acting((actor) => board.docs.save(id, was, text, actor, key, back === true)),
		DocBodyGet: ({ id, since }) => acting(() => board.docs.readBody(id, since)),
		DocBodyEdit: ({ id, since, opened, ops, key }) =>
			acting((actor) => board.docs.editBody(id, since, ops, actor, key, opened)),
		DocSuggestions: ({ doc }) => acting(() => board.suggestions.forDoc(doc)),
		DocSuggest: ({ id, doc, summary, edits }) =>
			acting((actor) => board.suggestions.suggest({ id, doc, summary, edits }, actor)),
		SuggestionWithdraw: ({ suggestion }) =>
			acting((actor) => board.suggestions.withdraw(suggestion, actor)),
		HunkAccept: ({ suggestion, i, force, key }) =>
			acting((actor) => board.suggestions.accept(suggestion, i, force === true, actor, key)),
		HunkReject: ({ suggestion, i }) =>
			acting((actor) => board.suggestions.reject(suggestion, i, actor)),
		DesignGet: ({ id, since }) => acting(() => board.designs.read(id, since)),
		DesignEdit: ({ id, since, ops, pasted }) =>
			acting((actor) => board.designs.edit(id, since, ops, board.designs.pasting(pasted, actor))),
		DesignPaste: ({ id, home, html, key }) =>
			acting((actor) => board.designs.paste(id, home, html, actor, key)),
		DesignCompare: ({ id, target }) => acting(() => board.designs.compare(id, target)),
		DesignVersions: ({ id }) => acting(() => board.designs.history(id)),
		DesignAgentEdits: ({ id }) => acting((actor) => board.designs.agentEdits(id, personFor(actor))),
		DesignAgentEditsSeen: ({ id, at }) =>
			acting((actor) => board.designs.agentEditsSeen(id, at, actor)),
		DesignRestore: ({ id, mark, key }) =>
			acting((actor) => board.designs.restore(id, mark, actor, key)),
		DesignNameVersion: ({ id, label, mark }) =>
			acting((actor) => ({ mark: board.designs.nameVersion(id, { label, mark }, actor) })),
		WhiteboardGet: ({ id, since }) => acting(() => board.whiteboards.read(id, since)),
		WhiteboardChange: ({ id, changes, key }) =>
			acting((actor) => board.whiteboards.change(id, changes, actor, key, "passes")),
		WhiteboardItems: (_) => acting(() => board.whiteboardItems.list()),
		WhiteboardItemAdd: ({ item }) => acting((actor) => board.whiteboardItems.add(item, actor)),
		WhiteboardItemRename: ({ id, name }) =>
			acting((actor) => board.whiteboardItems.rename(id, name, actor)),
		WhiteboardItemArchive: ({ id, archived }) =>
			acting((actor) => board.whiteboardItems.archive(id, archived, actor)),
		DocPurge: ({ id, key }) => acting((actor) => board.docs.purge(id, actor, key)),
		DocDiscard: ({ id, key }) => acting((actor) => board.docs.discard(id, actor, key)),
		TableDiscard: ({ id, key }) => acting((actor) => board.tables.discard(id, actor, key)),

		WorkspaceSizeGet: () => acting(() => board.size()),
		CodePurge: ({ id, key }) =>
			Effect.flatMap(
				acting((actor) => {
					// the machine that held it, read before the row goes
					const machine = board.code.get(id)?.machine ?? null
					board.code.purge(id, actor, key)
					return machine
				}),
				(machine) => purged(id, machine),
			),
		CodePromptSearch: ({ text }) => acting((actor) => board.code.findPrompts(text, actor)),
		CodeList: ({ filter, after, take }) =>
			acting((actor) => {
				const page = board.code.list(
					filter.everyone === true ? null : personFor(actor),
					filter,
					{ take, ...(after === undefined ? {} : { after }) },
					actor.at,
				)
				return {
					...page,
					entries: page.entries.map((session) => board.code.asksTo(session, actor)),
				}
			}),
		CodeGet: ({ id, turn }) =>
			acting((actor) => {
				const session = found(board.code.get(id))
				const worksOn = session.issue === null ? undefined : board.issues.get(session.issue)
				const from = session.goesOn === null ? undefined : board.code.get(session.goesOn.session)
				return {
					session: board.code.asksTo(session, actor),
					...(turn === undefined ? {} : { savedTurn: board.said.ofCodeTurn(id, turn) }),
					history: board.history("code_session", id),
					work: board.code.work(id),
					shown: board.code.shown(id),
					cost: board.costs.of(id),
					context: board.costs.context(id),
					agentOptions: board.code.agentOptions(id, personFor(actor)),
					...(board.code.givenBrowser(id) ? { browser: true as const } : {}),
					wentOnFrom: from === undefined ? null : { id: from.id, title: from.title },
					wentOnIn: board.code.wentOnIn(id),
					asked: door.asked(session.askedIn),
					discussed: board.messages.naming(`/code/${id}`, 20, board.readerOf(actor)),
					issue:
						worksOn === undefined
							? null
							: { id: worksOn.id, number: worksOn.number, title: worksOn.title },
					pullRequests: board.pullRequests.ofSession(id),
					waitsForSlot: board.code.waitsForSlot(id, actor.at),
					// what it was sent from its pull request is from outside too
					outside: [
						...board.outside("code_session", id),
						...(board.pullComments.reached(id) ? ["pull_request"] : []),
					],
				}
			}),
		CodeNotes: ({ session }) => acting((actor) => board.codeComments.of(session, actor)),
		CodePullComments: ({ session }) => acting(() => board.pullComments.of(session)),
		CodeCommentAdd: ({ comment, key }) =>
			acting((actor) => board.codeComments.add(comment, actor, key)),
		CodeCommentEdit: ({ id, field, was, to, key }) =>
			acting((actor) => board.codeComments.edit(id, field, was, to, actor, key)),
		CodeViewed: ({ session, path, mark }) =>
			acting((actor) => board.codeComments.viewed(session, path, mark, actor)),
		SessionPulls: (_) =>
			acting(() => ({
				pulls: board.pullRequests.sessionPulls(),
				seen: board.pullRequests.told(),
			})),
		PullsOpen: (page) =>
			acting(() => ({
				...board.pullRequests.listed(page?.after),
				seen: board.pullRequests.told(),
			})),
		PullGet: ({ id }) =>
			acting(() => {
				const pull = board.pullRequests.one(id)
				if (pull === undefined) {
					throw refusal("NotFound")
				}
				const { id: change, repo } = pull.pullRequest
				return {
					pull,
					method: board.pullRequests.mergedBy(repo),
					comments: board.pullComments.on(change),
				}
			}),
		PullsToStart: ({ project }) => acting(() => board.pullRequests.toStartFrom(project)),
		CodeStart: ({ session, key, askedIn }, { headers }) =>
			Effect.flatMap(
				Effect.andThen(opensIt(session), wordsBefore(session, session.machine)),
				(words) =>
					acting((actor) => {
						// started from a message: one that still stands, as the board has it, not as the caller says
						if (askedIn !== undefined) {
							startable(askedIn, actor)
						}
						// what its words name of kira is read for its person first: one that can't be read stops it
						const read = namedBy(actor, session.prompt ?? "", headers)
						const started = board.code.start(session, actor, key, askedIn ?? null, words)
						board.code.keepAttached(started.id, read)
						return started
					}),
			),
		CodeHost: ({ session, key, askedIn }, { headers }) =>
			Effect.flatMap(Effect.andThen(hosting, wordsBefore(session, null)), (words) =>
				acting((actor) => {
					if (askedIn !== undefined) {
						startable(askedIn, actor)
					}
					const read = namedBy(actor, session.prompt, headers)
					const started = board.code.host(session, actor, key, askedIn ?? null, words)
					board.code.keepAttached(started.id, read)
					return started
				}),
			),
		CodeRetry: ({ id, key }) =>
			Effect.andThen(
				hosting,
				acting((actor) => board.code.retry(id, actor, key)),
			),
		CodeResume: ({ id, resets }) => acting((actor) => board.codeWaiting.resume(id, resets, actor)),
		CodeEdit: ({ id, field, was, to, key }) =>
			acting((actor) => board.code.edit(id, field, was, to, actor, key)),

		Search: ({ text, take, channel }) =>
			acting((actor) => board.search(text, take, board.readerOf(actor), channel)),
		Refusals: ({ take }) => acting(() => board.refusals.list(take)),
		BotSet: ({ id, choice, to }) => acting((actor) => board.bots.set(id, choice, to, actor)),
		Approvals: (_) => acting((actor) => door.inbox(actor)),
		ApprovalsPast: ({ take }) =>
			acting((actor) =>
				board.approvals.list(actor.at, take).filter((approval) => personsOwn(approval, actor)),
			),
		ApprovalAnswer: ({ id, yes, spoken = false }, { headers }) => {
			if (!yes || board.approvals.get(id)?.command !== "DesignShare") {
				return acting((actor) => door.answer(id, yes, actor, { spoken }))
			}
			const at = Option.getOrUndefined(Headers.get(headers, DOOR_URL_HEADER))
			return Effect.flatMap(newHookSecret, ({ secret, digest }) =>
				acting((actor) => {
					if (at === undefined) {
						throw refusal(
							"NotAllowedHere",
							"This deployment doesn't know its door's address, where public links open.",
						)
					}
					const settled = door.answer(id, yes, actor, { link: digest, spoken })
					return settled.state === "used"
						? { ...settled, link: `${at}${GUEST_PATH}${secret}` }
						: settled
				}),
			)
		},
		BotTimeline: ({ asked }) => acting((actor) => board.timeline.of(asked, actor)),
		Channels: ({ archived }) =>
			acting((actor) => board.channels.list(board.readerOf(actor), archived === true)),
		ProjectThreads: (_) => acting(() => board.messages.projectThreads()),
		ChannelGet: ({ id }) =>
			acting((actor) => ({
				channel: board.channels.readableBy(id, board.readerOf(actor)),
				history: board.history("channel", id),
			})),
		DirectStart: ({ direct, key }) => acting((actor) => board.channels.start(direct, actor, key)),
		ChannelCreate: ({ channel, key }) =>
			acting((actor) => board.channels.create(channel, actor, key)),
		// from before every channel was open: refused in words, never made open in its stead
		PrivateChannelCreate: (_) => acting((actor) => board.channels.refusePrivate(actor)),
		// every channel is open: answered in words, for a page or an agent from before
		ChannelMemberAdd: ({ id, person, key }) =>
			acting((actor) => board.channels.addMember(id, person, actor, key ?? "")),
		ChannelLeave: ({ id, key }) => acting((actor) => board.channels.leave(id, actor, key ?? "")),
		Connections: ({ owner }) => acting(() => board.connections.list(owner)),
		ConnectionGet: ({ id }) =>
			acting(() => {
				const found = board.connections.get(id)
				if (found === undefined) {
					throw refusal("NotFound", "There's no such connection.")
				}
				return found
			}),
		ConnectionStart: ({ connection, offer, bot, key }) =>
			acting((actor) =>
				board.atomically(() => {
					const begun = board.connections.start(connection, actor, key)
					if (offer !== undefined) {
						board.connectionOffers.begun(offer, begun, actor, key)
					}
					return bot === undefined
						? begun
						: board.connections.attach(begun.id, bot, true, actor, `${key}:bot`)
				}),
			),
		ConnectionOffers: ({ bot }) => acting((actor) => board.connectionOffers.of(bot, actor)),
		ConnectionOfferTake: ({ id, key }) =>
			acting((actor) => board.connectionOffers.take(id, actor, key)),
		ConnectionOfferDecline: ({ id }) =>
			acting((actor) => board.connectionOffers.declined(id, actor)),
		ConnectionAttach: ({ id, bot, on, key }) =>
			acting((actor) => board.connections.attach(id, bot, on, actor, key)),
		ConnectionConfirm: ({ id, was, tools, key }) =>
			acting((actor) => {
				const confirmed = board.connections.confirm(id, was, tools, actor, key)
				board.connectionOffers.confirmed(id, actor.at)
				return confirmed
			}),
		ConnectionToolName: ({ id, tool, key }) =>
			Effect.flatMap(
				acting((actor) => board.connections.toolToName(id, tool, actor)),
				(found) =>
					Effect.flatMap(checkTool(found, tool), (problem) =>
						problem === null
							? acting((actor) => {
									const named = board.connections.nameTool(id, tool, actor, key)
									board.connectionOffers.confirmed(id, actor.at)
									return named
								})
							: Effect.fail(refusal("BadInput", problem)),
					),
			),
		ConnectionLabel: ({ id, was, to, key }) =>
			acting((actor) => board.connections.label(id, was, to, actor, key)),
		ConnectionBringsOutside: ({ id, was, to, key }) =>
			acting((actor) => board.connections.bringsOutside(id, was, to, actor, key)),
		ToolPolicySet: ({ connection, tool, was, to, key }) =>
			acting((actor) => board.connections.setPolicy(connection, tool, was, to, actor, key)),
		ConnectionReconnect: ({ id, key }) =>
			acting((actor) => board.connections.reconnect(id, actor, key)),
		StandingList: ({ connection }) => acting(() => board.standing.list(connection)),
		StandingGrant: ({ standing, key }) =>
			acting((actor) => board.standing.grant(standing, actor, key)),
		StandingRevoke: ({ id, key }) => acting((actor) => board.standing.revoke(id, actor, key)),
		ConnectionDisconnect: ({ id, key }) =>
			acting((actor) => board.connections.disconnect(id, actor, key)),
		ChannelEdit: ({ id, field, was, to, key }) =>
			acting((actor) => board.channels.edit(id, field, was, to, actor, key)),
		Labels: ({ archived }) => acting(() => board.labels.list(archived === true)),
		LabelCreate: ({ label, key }) => acting((actor) => board.labels.create(label, actor, key)),
		LabelEdit: ({ id, field, was, to, key }) =>
			acting((actor) => board.labels.edit(id, field, was, to, actor, key)),
		Milestones: ({ project }) => acting(() => board.milestones.of(project ?? null)),
		MilestoneCreate: ({ milestone, key }) =>
			acting((actor) => board.milestones.create(milestone, actor, key)),
		MilestoneEdit: ({ id, field, was, to, key }) =>
			acting((actor) => board.milestones.edit(id, field, was, to, actor, key)),
		Cycles: (_) => acting(() => board.cycles.list()),
		CycleAdded: ({ id, offset }) => acting(() => board.cycles.added(id, offset)),
		CycleCreate: ({ cycle, key }) => acting((actor) => board.cycles.create(cycle, actor, key)),
		CycleEdit: ({ id, field, was, to, key }) =>
			acting((actor) => board.cycles.edit(id, field, was, to, actor, key)),
		CycleClose: ({ id, move, key }) => acting((actor) => board.cycles.close(id, move, actor, key)),
		ChannelPurge: ({ id, key }) => acting((actor) => board.channels.purge(id, actor, key)),
		ChannelMute: ({ id, on }) => acting((actor) => board.channels.mute(id, on, actor)),
		ThreadsMine: (_) => acting((actor) => board.channels.threads(board.readerOf(actor))),
		ThreadReplySeen: ({ top }) =>
			acting((actor) => {
				inReach("message", top, actor)
				return board.channels.threadSeen(top, actor)
			}),
		ProjectChannels: ({ project }) =>
			acting((actor) => board.channels.of(project, board.readerOf(actor))),
		Stars: (_) => acting((actor) => board.stars.of(personFor(actor))),
		Views: (_) => acting((actor) => board.views.of(personFor(actor))),
		ViewSave: ({ view }) => acting((actor) => board.views.save(view, actor)),
		IssueTemplates: (_) =>
			acting((actor) => {
				const onTriage = board.triage.onTriage(actor.at)
				return board.issueTemplates.of().map((template) => forFiling(template, onTriage))
			}),
		IssueTemplateSave: ({ template, key }) =>
			acting((actor) => board.issueTemplates.save(template, actor, key)),
		IssueTemplateArchive: ({ id, archived, key }) =>
			acting((actor) =>
				archived
					? board.issueTemplates.remove(id, actor, key)
					: board.issueTemplates.restore(id, actor, key),
			),
		ViewRename: ({ id, name }) => acting((actor) => board.views.rename(id, name, actor)),
		ViewDelete: ({ id }) => acting((actor) => board.views.remove(id, actor)),
		ViewShare: ({ id, shared }) => acting((actor) => board.views.share(id, shared, actor)),
		ViewEdit: ({ id, field, was, now, key }) =>
			acting((actor) => board.views.change(id, field, was, now, actor, key)),
		DashboardList: ({ archived }) => acting(() => board.dashboards.list(archived === true)),
		DashboardGet: ({ id, offset, zone }) =>
			acting((actor) => {
				const dashboard = found(board.dashboards.get(id))
				return {
					dashboard,
					charts: board.dashboards.answered(dashboard, actor.at, offset, zone),
					history: board.history("dashboard", id),
				}
			}),
		DashboardCreate: ({ dashboard, key }) =>
			acting((actor) => board.dashboards.create(dashboard, actor, key)),
		DashboardEdit: ({ id, field, was, to, key }) =>
			acting((actor) => board.dashboards.edit(id, field, was, to, actor, key)),
		AutomationList: ({ archived }) => acting(() => board.automations.list(archived === true)),
		AutomationGlances: ({ archived }) =>
			acting((actor) => board.automations.glances(actor.at, archived === true)),
		AutomationGet: ({ id }) =>
			acting((actor) => {
				const automation = found(board.automations.get(id))
				const latest = board.automations.version(id, automation.latest)
				const all = board.automations.versions(id)
				const versions = all.filter(
					(version, index) => index < 20 || version.number === automation.live,
				)
				// A failed impact read must never prevent a member from stopping an automation.
				const callers = Option.liftThrowable(board.automations.callers)(id)
				return {
					automation,
					...(Option.isSome(callers) ? { callers: callers.value } : {}),
					versions,
					outward: latest === undefined ? [] : outwardOf(latest.definition),
					policies: board.automations.policies(id),
					history: board.history("automation", id),
					runs: board.automations.runs(id, 20),
					// those that started no run: one that did is among the runs
					triggers: board.automations
						.triggers(id)
						.filter(({ outcome }) => outcome !== "admitted")
						.slice(0, 20),
					queueMatching: board.automations.queueMatching(id, automation.latest, actor.at),
					offWhy: board.automations.offWhy(id),
					remadeAt: board.automations.remadeAt(id),
					runsAs: board.automations.runsAs(automation),
					spentMonth: board.automations.spentMonth(id, actor.at),
					issues: conditionValues(versions.map(({ definition }) => definition.trigger)).flatMap(
						(named) => {
							const issue = board.issues.get(named)
							return issue === undefined
								? []
								: [
										{
											id: issue.id,
											number: issue.number,
											title: issue.title,
											archived: issue.archived,
										},
									]
						},
					),
				}
			}),
		AutomationCreate: ({ automation, key }) =>
			acting((actor) => board.automations.create(automation, actor, key)),
		AutomationEdit: ({ id, field, was, to, key }) =>
			acting((actor) => board.automations.edit(id, field, was, to, actor, key)),
		AutomationSaveDraft: ({ id, was, definition, key }) =>
			definition.trigger.kind === "webhook"
				? Effect.flatMap(newHookSecret, ({ secret, digest }) =>
						acting((actor) => {
							const saved = board.automations.saveDraft(id, was, definition, actor, key)
							// a webhook draft's address is made at its first save, once, and only where none
							// was: the page no longer makes one just by being opened
							const made = board.automations.makeHookIfNone(id, digest, actor, `${key}:hook`)
							return { ...saved, address: made ? automationHookPath(id, secret) : null }
						}),
					)
				: acting((actor) => ({
						...board.automations.saveDraft(id, was, definition, actor, key),
						address: null,
					})),
		AutomationTurnOn: ({ id, was, digest, policies, key, backlog }) =>
			acting((actor) => board.automations.turnOn(id, was, digest, policies, actor, key, backlog)),
		AutomationTurnOff: ({ id, key }) =>
			acting((actor) => board.automations.turnOff(id, actor, key)),
		AutomationHandOver: ({ id, to, key }) =>
			acting((actor) => {
				board.automations.handOver(id, to, actor, key)
				return {}
			}),
		AutomationsPaused: (_) => acting(() => board.automations.pausing()),
		AutomationsPause: ({ paused, key }) =>
			acting((actor) => ({
				paused: board.automations.pause(paused, actor, key),
			})),
		BuiltInRules: (_) => acting(() => board.rules.shown()),
		TriageRules: (_) => acting((actor) => board.triage.shown(actor.at)),
		TriageRuleAdd: ({ rule, key }) => acting((actor) => board.triage.add(rule, actor, key)),
		TriageRulesArrange: ({ rules, key }) =>
			acting((actor) => board.triage.arrange(rules, actor, key)),
		TriageRuleRemove: ({ automation, key }) =>
			acting((actor) => board.triage.remove(automation, actor, key)),
		TriageTurns: ({ people, key }) => acting((actor) => board.triage.takeTurns(people, actor, key)),
		BuiltInRuleSet: ({ rule, project, does, key }) =>
			acting((actor) => board.rules.set(rule, project, does, actor, key)),
		StaleRules: (_) => acting(() => board.stale.shown()),
		StaleRuleCount: ({ rule, project, does }) =>
			acting((actor) => board.stale.count(rule, project, does, actor.at)),
		StaleRuleSet: ({ rule, project, does, key }) =>
			acting((actor) => board.stale.set(rule, project, does, actor, key)),
		Slas: (_) => acting(() => board.slas.shown()),
		SlaKeep: ({ sla, key }) => acting((actor) => board.slas.keep(sla, actor, key)),
		SlaDrop: ({ id, key }) => acting((actor) => board.slas.drop(id, actor, key)),
		AutomationHookMake: ({ id, key, by }) =>
			Effect.flatMap(by === "email" ? newMailSecret : newHookSecret, ({ secret, digest }) =>
				acting((actor) => {
					const made = board.automations.makeHook(id, digest, actor, key)
					return {
						path: made && by !== "email" ? automationHookPath(id, secret) : null,
						secret: made && by === "email" ? secret : null,
					}
				}),
			),
		AutomationSamples: ({ id }) => acting(() => ({ samples: board.webhookSamples.of(id) })),
		AutomationSecretList: (_) => acting((actor) => board.secrets.list(actor)),
		SecretAsks: ({ bot }) => acting((actor) => board.secretAsks.of(bot, actor)),
		SecretAskDecline: ({ id }) => acting((actor) => board.secretAsks.declined(id, actor)),
		AutomationSecretRemove: ({ name }) =>
			acting((actor) => ({
				name: board.secrets.remove(name, actor),
			})),
		AutomationRunRetry: ({ was, key }) =>
			acting((actor) => ({
				run: board.automations.retry(was, actor, key),
			})),
		AutomationRunGet: ({ run }) => acting(() => board.automations.runRead(run)),
		AutomationRunAgain: ({ was, input, key }) =>
			acting((actor) => board.automations.runAgain(was, actor, key, input)),
		AutomationRunList: ({ filter, take, after }) =>
			acting((actor) => board.automations.runsListed(filter, { take, after }, actor)),
		AutomationRunsWaiting: (_) =>
			acting((actor) => ({
				count: board.automations.runsWaiting(actor),
			})),
		AutomationRunsListed: (_) =>
			acting((actor) => board.automations.runsListed({}, { take: RUNS_AT_ONCE }, actor).entries),
		AutomationRunTrace: ({ run: id }) =>
			Effect.flatMap(
				acting(() => board.automations.traced(id)),
				(traced) =>
					Effect.map(
						// a run kira ran itself has its steps in its own table, none on the agent service
						traced.ran !== null || traced.checkfuRun === null
							? Effect.succeed(traced.ran ?? [])
							: Effect.map(stepsOf(traced.checkfuRun), (steps) => {
									const refusals = board.automations.refusalsOf(id)
									return steps.map((step) =>
										step.failed === null
											? step
											: { ...step, failed: refusals.get(step.step) ?? step.failed },
									)
								}),
						(ran) => traceShown(traced, ran),
					),
			),
		AutomationStepTest: ({ definition, step, samples }) =>
			Effect.flatMap(
				acting(() => {
					// the same compile a run is sent with: count keeps every node as it would go, with
					// secrets left where they are, since a try sends nothing and reads no secret
					const made = graphOf(definition, () => true, startingPolicies(definition), {
						count: true,
					})
					if ("problems" in made) {
						throw refusal(
							"NotAllowedHere",
							made.problems
								.map(({ step, why }) => (step === null ? why : `${step}: ${why}`))
								.join(" "),
						)
					}
					if (!(step in definition.steps)) {
						throw refusal("NotFound")
					}
					return made.graph
				}),
				(graph) =>
					!hosted || testStep === undefined
						? Effect.succeed<StepTested>({ _tag: "NoHost" })
						: Effect.match(testStep(graph, step, samples), {
								onSuccess: (said) => ({
									_tag: "Tested" as const,
									verdict: said.verdict,
									arguments: said.action?.arguments ?? null,
									actionName: said.action?.name ?? null,
								}),
								onFailure: (refused) => ({ _tag: "Refused" as const, why: refused.message }),
							}),
			),
		AutomationActionsOf: ({ connection: id }) =>
			Effect.flatMap(
				acting(() => {
					const found = board.connections.get(id)
					if (found === undefined) {
						throw refusal("NotFound", "There's no such connection.")
					}
					return found
				}),
				(found) => {
					const entry = found.kind === "api" ? found.catalogId : null
					if (entry === null || catalogActions === undefined) {
						return Effect.succeed<ActionsOf>({ _tag: "NotFound" })
					}
					return Effect.map(catalogActions(entry), (actions) => ({
						_tag: "Actions" as const,
						entry,
						actions,
					})).pipe(
						Effect.catch((error) =>
							Effect.succeed<ActionsOf>({
								_tag: "Refused",
								why: error.message,
							}),
						),
					)
				},
			),
		AutomationRunStop: ({ run, key }) =>
			acting((actor) => {
				board.automations.stop(run, actor, key)
				return {}
			}),
		IssueRepeat: ({ issue, automation, bot, repeat, key }) =>
			acting((actor) => board.repeats.start({ issue, automation, bot }, repeat, actor, key)),
		AutomationsHere: ({ on, record }) =>
			acting((actor) => board.automations.onRecord(on, record, actor.at)),
		AutomationRunNow: ({ id, key, dry, version, step, record, examples }) =>
			acting((actor) =>
				board.automations.runNow(id, actor, key, {
					...(examples === undefined ? {} : { examples }),
					...(dry === undefined ? {} : { dry }),
					...(version === undefined ? {} : { version }),
					...(step === undefined ? {} : { step }),
					...(record === undefined ? {} : { record }),
				}),
			),
		Usage: (asked) => acting((actor) => board.usage(asked, actor)),
		QuestionAsk: ({ question, offset, zone }) =>
			acting((actor) => board.ask(question, actor.at, offset, zone)),
		RowsOpen: (_) => acting((actor) => board.tables.openFor(personFor(actor))),
		TableList: ({ project, archived, inDocs }) =>
			acting(() => board.tables.list(project, archived === true, inDocs === true)),
		TableGet: ({ id }) =>
			acting(() => {
				const found = board.tables.get(id)
				if (found === undefined) {
					throw refusal("NotFound")
				}
				return found
			}),
		TableCreate: ({ table, key }) => acting((actor) => board.tables.create(table, actor, key)),
		TableEdit: ({ id, field, was, to, key }) =>
			acting((actor) => board.tables.edit(id, field, was, to, actor, key)),
		FieldAdd: ({ table, field, key }) =>
			acting((actor) => board.tables.addField(table, field, actor, key)),
		FieldEdit: ({ table, field, change: what, key }) =>
			acting((actor) => board.tables.editField(table, field, what, actor, key)),
		TableViewChange: ({ table, change: what, key }) =>
			acting((actor) => board.tables.changeView(table, what, actor, key)),
		RowList: ({ table, after, take, archived }) =>
			acting(() =>
				board.tables.rows(table, {
					take,
					...(after === undefined ? {} : { after }),
					...(archived === undefined ? {} : { archived }),
				}),
			),
		RowsMovedSince: ({ table, since }) => acting(() => board.tables.rowsMoved(table, since)),
		RowCards: ({ ids }) => acting(() => board.tables.cardsOf(ids)),
		RowGet: ({ id }) =>
			acting(() => {
				const row = board.tables.row(id)
				const table = row === undefined ? undefined : board.tables.get(row.table)
				if (row === undefined || table === undefined) {
					throw refusal("NotFound")
				}
				const history = board.history("row", id)
				// its history names what it linked before, too
				const before = history.flatMap((line) =>
					line.field === "cells" ? [cellsOf(line.was), cellsOf(line.now)] : [],
				)
				const links = board.tables.linksIn([row.cells, ...before])
				return { row: { ...row, links }, table, history: board.records.withUndo(history) }
			}),
		RowsPaste: ({ paste }) => acting((actor) => board.tables.pasteRows(paste, actor)),
		RowsPasteUndo: ({ table, from, key }) =>
			acting((actor) => board.tables.undoPaste(table, from, actor, key)),
		RowAdd: ({ row, key }) => acting((actor) => board.tables.addRow(row, actor, key)),
		RowCells: ({ id, was, now, key }) =>
			acting((actor) => board.tables.setCells(id, was, now, actor, key)),
		RowEdit: ({ id, field, was, to, key }) =>
			acting((actor) => board.tables.editRow(id, field, was, to, actor, key)),
		StarSet: ({ type, id, on }) =>
			acting((actor) =>
				on ? board.stars.star(type, id, actor) : board.stars.unstar(type, id, actor),
			),
		Machines: (_) =>
			Effect.flatMap(
				acting((actor) => board.machines.all(actor)),
				(machines) =>
					Effect.map(linesUp(machines.map((each) => each.id)), (up) =>
						machines.map((machine) => ({ ...machine, online: up.has(machine.id) })),
					),
			),
		MachineRename: ({ id, name }) => acting((actor) => board.machines.rename(id, name, actor)),
		MachineRevoke: ({ id }) => acting((actor) => board.machines.revoke(id, actor)),
		NotificationsGet: (_) => acting((actor) => board.notices.settings(personFor(actor))),
		PreferencesGet: (_) => acting((actor) => board.preferences.of(personFor(actor))),
		PreferencesSet: (change) => acting((actor) => board.preferences.set(change, actor)),
		NotificationsSet: (settings) => acting((actor) => board.notices.setSettings(settings, actor)),
		InboxRead: (_) =>
			acting((actor) => board.notices.inbox(personFor(actor), board.readerOf(actor))),
		AutomationNoticeMark: ({ id, state }) =>
			acting((actor) => board.notices.markFromAutomation(id, state, actor)),
		NoticeMark: ({ id, state, until, seen }) =>
			acting((actor) => board.notices.mark(id, state, actor, until, seen)),
		Following: ({ type, id }) =>
			acting((actor) => {
				inReach(type, id, actor)
				return board.notices.following(personFor(actor), type, id)
			}),
		ThreadSeen: ({ type, id }) =>
			acting((actor) => {
				inReach(type, id, actor)
				return board.notices.seen(type, id, actor)
			}),
		FollowSet: ({ type, id, on }) =>
			acting((actor) => {
				inReach(type, id, actor)
				return board.notices.follow(type, id, on, actor)
			}),
		LinkSet: ({ link, key }) => acting((actor) => board.links.link(link, actor, key)),
		Unlink: ({ link, key }) => acting((actor) => board.links.unlink(link, actor, key)),
		Attachments: ({ homeType, home }) =>
			acting((actor) => {
				inReach(homeType, home, actor)
				return board.attachments.of(homeType, home)
			}),
		AttachmentAttach: ({ attachment, key }) =>
			acting((actor) => board.attachments.attach(attachment, actor, key)),
		AttachmentEdit: ({ id, was, to, key }) =>
			acting((actor) => board.attachments.edit(id, was, to, actor, key)),
		Contacts: ({ take }) => acting(() => board.contacts.list(take)),
		ContactMirror: ({ contact, key }) =>
			acting((actor) => board.contacts.mirror(contact, actor, key)),
		ContactEdit: ({ id, was, to, key }) =>
			acting((actor) => board.contacts.edit(id, was, to, actor, key)),
		WorkspacePrefix: () => acting(() => board.prefixes.shown()),
		WorkspacePrefixSet: ({ to, was, key }) =>
			acting((actor) => {
				board.prefixes.set(to, was, actor, key)
				return board.prefixes.shown()
			}),
		ContactPurge: ({ id, key }) => acting((actor) => board.contacts.purge(id, actor, key)),
		Files: ({ homeType, home }) =>
			acting((actor) => {
				inReach(homeType, home, actor)
				return board.files.of(homeType, home)
			}),
		FileAttach: ({ id, homeType, home, key }) =>
			acting((actor) => {
				inReach(homeType, home, actor)
				return board.files.attach(id, homeType, home, actor, key)
			}),
		FileEdit: ({ id, was, to, key }) =>
			acting((actor) => {
				const file = board.files.get(id)
				if (file !== undefined && file.homeType !== null && file.home !== null) {
					inReach(file.homeType, file.home, actor)
				}
				return board.files.edit(id, was, to, actor, key)
			}),
		ChannelUnseen: ({ id, message }) =>
			acting((actor) => ({
				unread: board.channels.unseenFrom(id, message, actor),
			})),
		ChannelPins: ({ id }) =>
			acting((actor) =>
				board.pins.list(id, board.readerOf(actor)).flatMap((pin) => {
					const said = board.messages.get(pin.message)
					return said === undefined || said.archived
						? []
						: [{ ...pin, author: said.author, body: said.body, said: said.createdAt }]
				}),
			),
		PinSet: ({ message, on, key }) =>
			acting((actor) => {
				board.pins.set(message, on, actor, key)
				return { pinned: board.pins.pinned(message) }
			}),
		ChannelFiles: ({ id }) =>
			acting((actor) => {
				inReach("channel", id, actor)
				return board.files.inThread("channel", id).toReversed()
			}),
		Thread: ({ homeType, home }) =>
			acting((actor) => {
				inReach(homeType, home, actor)
				return carried(board.messages.thread(homeType, home))
			}),
		ThreadPage: ({ homeType, home, before, named }) =>
			acting((actor) => {
				inReach(homeType, home, actor)
				const page = board.messages.threadPage(homeType, home, before ?? null, named ?? null)
				return { messages: carried(page.messages), next: page.next }
			}),
		ChannelPage: ({ id, from, way, after }) =>
			acting((actor) => {
				inReach("channel", id, actor)
				const page = board.messages.page(id, from, way, after ?? null)
				const replies = board.messages.repliesTo(page.messages.map((message) => message.id))
				return {
					messages: carried(page.messages).map((message) => ({
						...message,
						replies: replies.get(message.id) ?? null,
					})),
					next: page.next,
				}
			}),
		ChannelThread: ({ id, message }) =>
			acting((actor) => {
				inReach("channel", id, actor)
				const named = board.messages.get(message)
				return named === undefined || named.homeType !== "channel" || named.home !== id
					? []
					: carried(board.messages.withReplies(named.parent ?? named.id))
			}),
		MessageGet: ({ id }) =>
			acting((actor) => ({
				message: (() => {
					inReach("message", id, actor)
					return standingMessage(id)
				})(),
				asked: door.asked(id),
			})),
		MessageImport: ({ message, key }) =>
			acting((actor) => {
				personOnly("ImportIssue", actor)
				return board.messages.import(message, { ...actor, door: "import" }, key)
			}),
		EmojiSet: ({ message, emoji, on }) =>
			acting((actor) => {
				inReach("message", message, actor)
				return board.emoji.set(message, emoji, on, actor)
			}),
		MessagePost: ({ message, key }) => acting((actor) => board.postMessage(message, actor, key)),
		MessageEdit: ({ id, field, was, to, key }) =>
			acting((actor) => board.messages.edit(id, field, was, to, actor, key)),

		GroupUndo: ({ action, key }) => acting((actor) => board.undoGroups.run(action, actor, key)),
		ImportList: (_) =>
			acting((actor) => {
				personOnly("Import", actor)
				return board.imports.list()
			}),
		ImportConfirm: ({ id, people, ticked }) =>
			Effect.tap(
				acting((actor) => board.imports.confirm(id, people, ticked, actor)),
				() => importMoved(id),
			),
		ImportStop: ({ id }) =>
			Effect.tap(
				acting((actor) => board.imports.stop(id, actor)),
				() => importMoved(id),
			),
		GroupChanges: ({ group }) => acting((actor) => board.undoGroups.changes(group, actor)),
		GroupUndoPlan: ({ group }) => acting((actor) => board.undoGroups.plan(group, actor)),
		GoBack: ({ type, id, reviewed, key }) =>
			acting((actor) => board.goBack.run(type, id, reviewed, actor, key)),
		GoBackPlan: ({ type, id, seq }) => acting((actor) => board.goBack.plan(type, id, seq, actor)),
		Undo: ({ seq, key }) => acting((actor) => board.undo(seq, actor, key)),
		UndoLast: ({ since, inside, key }) =>
			acting((actor) => board.undoLast(actor, since, key, inside)),
	})
	/**
	 * The gate (Gate.ts), once, for every call but `Me` and `Join`: a member, then
	 * whether they may send this call, then the call with them as `Caller`. A refusal of the gate's own,
	 * and of the board's after it, is noted in the gate's log under the call's name. A read the board could
	 * not answer (a database that can't) is Unavailable, which a screen can word, not a defect that fails
	 * the reader; a change's defect stays one.
	 */
	const gated: RpcMiddleware.RpcMiddleware<Caller, Refused, never> = (effect, { rpc, headers }) => {
		const name = rpc._tag
		if (!isRpc(name)) {
			return Effect.fail(refusal("NotFound"))
		}
		return Effect.flatMap(gate(name, headers), (actor) => {
			const called = Effect.provideService(effect, Caller, actor)
			return REACH[name] === "read"
				? board.reading(name)(unavailable(name)(called))
				: Effect.tapError(called, (error) =>
						isRefused(error)
							? Effect.sync(() => board.refusals.note(name, error.tag, actor))
							: Effect.void,
					)
		})
	}
	// the gate rides with the answers, so whoever serves them (served) serves it too, and a test that
	// spreads the answers to wrap one keeps it
	return { ...answers, gating: Layer.succeed(Gated, gated) }
}

/** The handlers as the layer that serves the Api, made once and given to each group of calls. */
export const served = (build: Effect.Effect<ReturnType<typeof handlers>>) =>
	Layer.unwrap(
		Effect.map(build, (made) =>
			Layer.mergeAll(
				PeopleCalls.toLayer(made),
				AutomationCalls.toLayer(made),
				PageCalls.toLayer(made),
				TalkCalls.toLayer(made),
				WorkCalls.toLayer(made),
				made.gating,
			),
		),
	)
