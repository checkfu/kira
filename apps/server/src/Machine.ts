import * as Cloudflare from "@alchemy.run/cloudflare"
import { Open } from "@kira/wire/DataLine"
import { LINE_REPLACED, Size } from "@kira/wire/Machine"
import * as Clock from "effect/Clock"
import * as Effect from "effect/Effect"
import * as Headers from "effect/http/Headers"
import { HttpServerRequest, toWebResult } from "effect/http/HttpServerRequest"
import * as HttpServerResponse from "effect/http/HttpServerResponse"
import * as Option from "effect/Option"
import * as Result from "effect/Result"
import * as Schema from "effect/Schema"
import { isNotOpened, makeChannels, NotOpened } from "./Channels.ts"
import type { ChannelSocket } from "./Channels.ts"
import { Holder, holderIn } from "./LineHolder.ts"
import type { HeldLine } from "./LineHolder.ts"
import { answerPings, isSilent, lastPing } from "./MachinePing.ts"
import type { LineReached } from "./OnItsLine.ts"
import { makeRelay } from "./Relay.ts"
import type {
	ReviewOutcome,
	CommitOutcome,
	LocalCommit,
	PullWords,
	MergeOutcome,
	MergeWords,
	PullPushOutcome,
	PushOutcome,
} from "@kira/wire/Machine"
import type { MachineConversations } from "@kira/board/MachineConversations"
import type { PickTold, PickWant } from "@kira/board/PickWords"
import type { RunLogTold, RunLogWant } from "@kira/board/RunWords"
import type {
	FilesTold,
	FilesWant,
	FolderActAsked,
	FolderActTold,
	ShellsTold,
	ShellsWant,
	StartBranches,
	TurnTold,
	TurnWant,
} from "@kira/wire/MachineApi"
import type {
	ArrangeAnswer,
	Arranging,
	BranchesOf,
	ConversationsOf,
	ForgetAnswer,
	LandAnswer,
	MachineLine,
	PageLine,
	PatchAnswer,
	Said,
	SayAnswer,
	AgentSetting,
	ModeAnswer,
	StopAnswer,
} from "./Relay.ts"

/** The headers the server's gate sets on a page's line: which shell, of which session. */
export const SESSION_HEADER = "x-kira-session"
export const SHELL_HEADER = "x-kira-shell"

/** Which line this is, set by the server once its gate has let it through. */
export const LINE_HEADER = "x-kira-line"
export const MACHINE_LINE = "machine"
export const PAGE_LINE = "page"
/** The machine's data line, and what a gate let through to be opened on it (@kira/wire/DataLine). */
export const DATA_LINE_UP = "data"
const CHANNEL_LINE = "channel"
/** What a channel opens, as JSON, URI-encoded: a header takes no other letters. */
const OPEN_HEADER = "x-kira-open"

/** What the server's gate asks of a machine's object, to open this on the machine's data line. */
export const openHeaders = (open: Open) => ({
	[LINE_HEADER]: CHANNEL_LINE,
	[OPEN_HEADER]: encodeURIComponent(writeOpen(open)),
})

/** What a socket is, kept with it so it is still known after the object has slept. */
const Line = Schema.Union([
	Schema.Struct({
		role: Schema.Literal("machine"),
		/** what its connector has said it can do; none from one that has not, or was kept before this */
		can: Schema.Array(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
	}),
	Schema.Struct({
		role: Schema.Literal("page"),
		view: Schema.Finite,
		session: Schema.String,
		shell: Schema.String,
		size: Schema.NullOr(Size),
		/** who it was opened for; null in one kept from before this was */
		holder: Schema.NullOr(Holder).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	}),
	/** the machine's data line, and a page's WebSocket passed on over it */
	Schema.Struct({ role: Schema.Literal("data") }),
	Schema.Struct({
		role: Schema.Literal("channel"),
		channel: Schema.Finite,
		/** who it was opened for; null in one kept from before this was */
		holder: Schema.NullOr(Holder).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	}),
])
type Line = typeof Line.Type
const readLine = Schema.decodeUnknownOption(Line)

/**
 * How long a machine is given to answer for a file. One built before it could be asked says
 * nothing at all, so this is also how long its person waits to be told to update it.
 */
const PATCH_WAIT = "8 seconds"

/** What asking a machine for a file came to: its answer, its line not up, or no answer in time. */
export type PatchAsked = PatchAnswer | { readonly _tag: "Unanswered" }

/** How long a machine is given to stop an agent, or type to it: longer than it watches for either itself. */
const STOP_WAIT = "12 seconds"

/**
 * How long a machine is given to type a message it may not hold: the keeper of its terminals waits
 * up to a minute for words its person has half typed there.
 */
export const SAY_WAIT = "70 seconds"

/** How long a machine is given to push or merge: longer than git and its hooks are given there. */
const LAND_WAIT = "150 seconds"

/** How long a machine is given to read or change its setup: it asks git of each folder it keeps. */
const ARRANGE_WAIT = "15 seconds"
/** Longer than a connector lets a bot's command run (`COMMAND_TAKES`, in its FolderActs.ts). */
const FOLDER_ACT_WAIT = "150 seconds"
/** Longer than a connector tries a tool server for, or starts an agent to ask it: a program may be fetched first. */
const TRY_WAIT = "40 seconds"

/** How long a machine is given to put a session's files back: it reads them all twice. */
const TURN_BACK_WAIT = "60 seconds"

/**
 * How long a machine is given to forget a deleted session: its folder goes, with all an install
 * put in it, and nobody waits on the answer.
 */
const FORGET_WAIT = "60 seconds"

/** What asking a machine to stop an agent came to. */
export type StopAsked = StopAnswer | { readonly _tag: "Unanswered" }

/** What having an agent work in another of its ways came to. */
export type ModeAsked = ModeAnswer | { readonly _tag: "Unanswered" }

/** What having a machine say something to an agent came to. */
export type SayAsked = SayAnswer | { readonly _tag: "Unanswered" }

/** How long a machine is given to dial its data line, and what is asked over it to begin to answer. */
const DIAL_WAIT = 10_000
const CHANNEL_WAIT = "60 seconds"

const OpenText = Schema.fromJsonString(Open)
const writeOpen = Schema.encodeSync(OpenText)
const readOpen = (header: string) =>
	Effect.try({ try: () => decodeURIComponent(header), catch: () => undefined }).pipe(
		Effect.flatMap(Schema.decodeEffect(OpenText)),
		Effect.option,
	)

const broke = (error: unknown) =>
	isNotOpened(error) ? error : new NotOpened({ message: "It could not be opened" })

/** Statuses whose response has no body, and may be given none. */
const BODILESS = new Set([101, 204, 205, 304])

/** What a response is made of what a machine answered: a header may come twice, a cookie most of all. */
const webResponse = (
	status: number,
	named: ReadonlyArray<readonly [string, string]>,
	body: ReadableStream<Uint8Array>,
) => {
	const headers = new globalThis.Headers()
	for (const [name, value] of named) {
		try {
			headers.append(name, value)
		} catch {
			// a header no response can carry is left out
		}
	}
	return new Response(BODILESS.has(status) ? null : body, { status, headers })
}

const OPEN = 1
/** The close code of a line dropped because access may have changed. */
const DROPPED = 4003

const upgrading = (request: HttpServerRequest) =>
	Option.getOrUndefined(Headers.get(request.headers, "upgrade")) === "websocket"

const idsOf = (lines: ReadonlyArray<HeldLine>, of: HeldLine["of"]) =>
	new Set(lines.flatMap((line) => (line.of === of ? [line.id] : [])))

/** Closes a socket that may already be closed. */
const shut = (
	socket: { close(code: number, reason: string): void },
	code: number,
	reason: string,
) => {
	try {
		socket.close(code, reason)
	} catch {
		// already closed
	}
}

/**
 * A machine: one Durable Object for each computer a person connected, named
 * by the machine's id. It holds the machine's line and the lines of the
 * pages showing its shells, and passes bytes between them. It keeps
 * nothing: no board, no storage, no record of what a shell showed or was
 * typed, or of a file its person asked to read.
 *
 * Only the server reaches it, after the board has said the caller may: a
 * machine's line once its sign-in was checked, a page's line with the one
 * shell it is let to. The sockets sleep with the
 * object, so an idle terminal costs nothing.
 */
export class Machine extends Cloudflare.DurableObject<Machine>()(
	"Machine",
	Effect.map(Effect.service(Cloudflare.DurableObjectState), (state) =>
		Effect.sync(() => {
			// answered by the runtime with the object asleep: a machine's ping costs nothing
			answerPings(state.raw)
			type Socket = ReturnType<typeof state.raw.getWebSockets>[number]
			/** A socket on its way out, which the runtime may still list. */
			let leaving: Socket | undefined
			const send = (socket: Socket) => (message: string | Uint8Array) => {
				try {
					socket.send(message)
				} catch {
					// a line that has gone is sent nothing; it closes on its own
				}
			}
			const lineOf = (socket: Socket) =>
				Option.getOrUndefined(readLine(socket.deserializeAttachment()))
			const live = (tag: string) =>
				state.raw
					.getWebSockets(tag)
					.filter((socket) => socket !== leaving && socket.readyState === OPEN)
			const machine = (): MachineLine | undefined => {
				const socket = live("machine").at(-1)
				if (socket === undefined) {
					return undefined
				}
				const line = lineOf(socket)
				return {
					send: send(socket),
					close: (reason) => shut(socket, DROPPED, reason.slice(0, 100)),
					pinged: lastPing(state.raw, socket),
					can: line?.role === "machine" ? line.can : [],
					saidCan: (can) => socket.serializeAttachment({ role: "machine", can } satisfies Line),
				}
			}
			const pageOf = (socket: Socket): PageLine | undefined => {
				const line = lineOf(socket)
				return line?.role !== "page"
					? undefined
					: {
							view: line.view,
							session: line.session,
							shell: line.shell,
							size: line.size,
							send: send(socket),
							resized: (size) => socket.serializeAttachment({ ...line, size } satisfies Line),
							close: (reason) => shut(socket, 1000, reason.slice(0, 100)),
						}
			}
			const [firstQuestion = 0] = crypto.getRandomValues(new Uint32Array(1))
			const relay = makeRelay(
				{ machine, pages: () => live("page").flatMap((socket) => pageOf(socket) ?? []) },
				firstQuestion,
			)
			const channelOf = (socket: Socket): ChannelSocket | undefined => {
				const line = lineOf(socket)
				return line?.role !== "channel"
					? undefined
					: {
							channel: line.channel,
							send: send(socket),
							close: (code, reason) => shut(socket, code, reason.slice(0, 100)),
						}
			}
			const channels = makeChannels(
				{
					data: () => {
						const socket = live("data").at(-1)
						return socket === undefined
							? undefined
							: {
									send: send(socket),
									close: (reason) => shut(socket, DROPPED, reason.slice(0, 100)),
								}
					},
					sockets: () => live("channel").flatMap((socket) => channelOf(socket) ?? []),
				},
				firstQuestion,
			)
			/** Closes the machine's data line, if one is up: what went on it is over. */
			const letGoOfData = (reason: string) => {
				const up = live("data")
				for (const socket of up) {
					shut(socket, DROPPED, reason)
				}
				if (up.length > 0) {
					channels.lineLeft()
				}
			}
			/** Who waits for the machine's data line to come up. */
			const dialing = new Set<() => void>()
			/** When it was last asked to dial, while that may still bring the line up. */
			let dialAsked: number | null = null
			/**
			 * Whether the machine's data line is up, or came up now: it is asked to dial where it is not.
			 * Whoever waited for it may have lost their leave meanwhile, so the board is asked again.
			 */
			const dataUp = Effect.gen(function* () {
				const now = yield* Clock.currentTimeMillis
				const socket = live("data").at(-1)
				if (socket !== undefined) {
					if (!isSilent(lastPing(state.raw, socket), now)) {
						return "up" as const
					}
					letGoOfData("Nothing was heard from this machine")
				}
				return yield* Effect.callback<LineReached>((resume) => {
					const is = (reached: LineReached) => resume(Effect.succeed(reached))
					const up = () => is("came")
					// one asked just now is not asked again: a second line would take the first one's place. One
					// that did not come of it is, however many still wait
					if (dialAsked === null || now - dialAsked >= DIAL_WAIT) {
						const dialed = relay.dial()
						if (dialed !== "asked") {
							is(dialed)
							return Effect.void
						}
						dialAsked = now
					}
					dialing.add(up)
					return Effect.sync(() => void dialing.delete(up))
				}).pipe(
					Effect.timeoutOrElse({
						duration: DIAL_WAIT,
						orElse: () => Effect.succeed("away" as const),
					}),
				)
			})
			/** Opens on the machine what the server's gate let through, for the page or program that asked. */
			const opening = (open: Open, request: HttpServerRequest) =>
				Effect.gen(function* () {
					yield* listen
					// never waited for here: a line that went since the board was asked may have been dropped
					if (live("data").length === 0) {
						return HttpServerResponse.text("This machine can't be reached", { status: 503 })
					}
					const holder = holderIn(request.headers)
					if (open._tag === "Request") {
						const body = Result.getOrUndefined(toWebResult(request))?.body ?? null
						const answer = yield* Effect.tryPromise({
							try: (signal) => channels.request(open, holder, body, signal),
							catch: broke,
						}).pipe(Effect.timeout(CHANNEL_WAIT))
						const { status, headers } = answer.response
						return HttpServerResponse.raw(webResponse(status, headers, answer.body))
					}
					if (!upgrading(request)) {
						return HttpServerResponse.text("Expected a WebSocket", { status: 426 })
					}
					const { channel, protocol, made } = yield* Effect.tryPromise({
						try: (signal) => channels.socket(open, holder, signal),
						catch: broke,
					}).pipe(Effect.timeout(CHANNEL_WAIT))
					const [response, socket] = yield* Cloudflare.upgrade({ tags: ["channel"] })
					socket.serializeAttachment({ role: "channel", channel, holder } satisfies Line)
					made()
					return protocol === ""
						? response
						: HttpServerResponse.setHeader(response, "sec-websocket-protocol", protocol)
				}).pipe(
					Effect.catch((error) =>
						Effect.succeed(
							HttpServerResponse.text(
								error._tag === "NotOpened" ? error.message : "The machine did not answer in time",
								{ status: 502 },
							),
						),
					),
				)
			/** A line has gone, whether it was closed or dropped: the other side of it is told. */
			const left = (socket: Socket) => {
				leaving = socket
				try {
					const role = lineOf(socket)?.role
					if (role === "data") {
						// one that another took the place of ended what it had when it was closed
						if (live("data").length === 0) {
							channels.lineLeft()
						}
						return
					}
					const passed = channelOf(socket)
					if (passed !== undefined) {
						channels.socketLeft(passed)
						return
					}
					const page = pageOf(socket)
					if (page === undefined) {
						relay.machineLeft()
					} else {
						relay.pageLeft(page)
					}
				} finally {
					leaving = undefined
				}
			}
			/** Before anything is asked of the machine: a line it has gone from silently is let go of. */
			const listen = Effect.map(Clock.currentTimeMillis, relay.dropSilent)
			const heard = <A>(work: () => A) => Effect.andThen(listen, Effect.sync(work))
			const asking = <A>(
				ask: (resume: (answer: Effect.Effect<A>) => void) => Effect.Effect<void>,
			) => Effect.andThen(listen, Effect.callback<A>(ask))
			/** A number no open view has. */
			const freshView = () => {
				const taken = new Set(live("page").map((socket) => lineOf(socket)))
				const held = new Set(
					[...taken].flatMap((line) => (line?.role === "page" ? [line.view] : [])),
				)
				for (;;) {
					const [view = 0] = crypto.getRandomValues(new Uint32Array(1))
					if (!held.has(view)) {
						return view
					}
				}
			}

			return {
				/** Has the machine's data line up for what is opened next, and says whether that took a wait. */
				reach: () => Effect.andThen(listen, dataUp),
				fetch: Effect.gen(function* () {
					const request = yield* HttpServerRequest
					const line = Option.getOrUndefined(Headers.get(request.headers, LINE_HEADER))
					if (line === CHANNEL_LINE) {
						const open = yield* readOpen(
							Option.getOrElse(Headers.get(request.headers, OPEN_HEADER), () => ""),
						)
						return Option.isNone(open)
							? HttpServerResponse.text("Not Found", { status: 404 })
							: yield* opening(open.value, request)
					}
					if (!upgrading(request)) {
						return HttpServerResponse.text("Expected a WebSocket", { status: 426 })
					}
					if (line === MACHINE_LINE) {
						// one line a machine: a newer one takes the older one's place
						for (const older of live("machine")) {
							shut(older, LINE_REPLACED, "Replaced by a newer line")
						}
						// its data line goes with the line that was asked to dial it
						letGoOfData("Replaced by a newer line")
						dialAsked = null
						const [response, socket] = yield* Cloudflare.upgrade({ tags: ["machine"] })
						socket.serializeAttachment({ role: "machine", can: [] } satisfies Line)
						return response
					}
					if (line === DATA_LINE_UP) {
						letGoOfData("Replaced by a newer line")
						const [response, socket] = yield* Cloudflare.upgrade({ tags: ["data"] })
						socket.serializeAttachment({ role: "data" } satisfies Line)
						for (const up of dialing) {
							up()
						}
						dialing.clear()
						dialAsked = null
						return response
					}
					if (line === PAGE_LINE) {
						const session = Headers.get(request.headers, SESSION_HEADER)
						const shell = Headers.get(request.headers, SHELL_HEADER)
						if (Option.isNone(session) || Option.isNone(shell)) {
							return HttpServerResponse.text("Not Found", { status: 404 })
						}
						const [response, socket] = yield* Cloudflare.upgrade({ tags: ["page"] })
						socket.serializeAttachment({
							role: "page",
							view: freshView(),
							session: session.value,
							shell: shell.value,
							size: null,
							holder: holderIn(request.headers),
						} satisfies Line)
						yield* listen
						const page = pageOf(socket.ws)
						if (page !== undefined) {
							relay.pageJoined(page)
						}
						return response
					}
					return HttpServerResponse.text("Not Found", { status: 404 })
				}),
				/** Whether the machine's line is up. */
				online: () => heard(() => machine() !== undefined),
				/** Whether its line is up and its connector is too old to be handed words. */
				outdated: () => heard(() => relay.outdated()),
				/** Whether its line is up and its connector knows of runs. */
				runs: () => heard(() => relay.runs()),
				/** Whether its line is up and its connector can go on from a session. */
				goesOn: () => heard(() => relay.goesOn()),
				/** Whether its line is up and its connector can open a conversation from before. */
				opensConversations: () => heard(() => relay.opensConversations()),
				/**
				 * Has a deleted session's leftovers removed, and answers what came of it: what its machine
				 * said went and what stayed, or that it could not be asked.
				 */
				forget: (session: string): Effect.Effect<ForgetAnswer> =>
					asking<ForgetAnswer>((resume) => {
						const giveUp = relay.askForget(session, (answer) => resume(Effect.succeed(answer)))
						return Effect.sync(giveUp)
					}).pipe(
						Effect.timeoutOption(FORGET_WAIT),
						Effect.map(Option.getOrElse((): ForgetAnswer => ({ _tag: "Unanswered" }))),
					),
				/** Whether its line is up and its connector fetches the files given to a session. */
				takesFiles: () => heard(() => relay.takesFiles()),
				/** What let these lines open may no longer hold: close them all. */
				drop: (reason: string) =>
					Effect.sync(() => {
						channels.drop(reason)
						relay.drop(reason)
					}),
				/** Who holds each line open here, for the board to be asked about them again (MachineTending.ts). */
				holding: () =>
					Effect.sync((): ReadonlyArray<HeldLine> => [
						...live("page").flatMap((socket): ReadonlyArray<HeldLine> => {
							const line = lineOf(socket)
							return line?.role === "page"
								? [{ of: "page", id: line.view, holder: line.holder }]
								: []
						}),
						...live("channel").flatMap((socket): ReadonlyArray<HeldLine> => {
							const line = lineOf(socket)
							return line?.role === "channel"
								? [{ of: "channel", id: line.channel, holder: line.holder }]
								: []
						}),
						...channels
							.holding()
							.map(({ channel, holder }): HeldLine => ({ of: "channel", id: channel, holder })),
					]),
				/** What let these lines open no longer holds: they are closed, and no other line is. */
				end: (lines: ReadonlyArray<HeldLine>, reason: string) =>
					Effect.sync(() => {
						const views = idsOf(lines, "page")
						for (const page of live("page").flatMap((socket) => pageOf(socket) ?? [])) {
							if (views.has(page.view)) {
								// told now: the page's end of its socket may be slow to go
								relay.pageLeft(page)
								page.close(reason)
							}
						}
						channels.end(idsOf(lines, "channel"), reason)
					}),
				/** The board has something new for the machine. */
				poke: () => heard(() => relay.poke()),
				names: (session: string, query: string) =>
					asking<ReadonlyArray<string>>((resume) =>
						Effect.sync(relay.askNames(session, query, (paths) => resume(Effect.succeed(paths)))),
					).pipe(Effect.timeoutOrElse({ duration: "3 seconds", orElse: () => Effect.succeed([]) })),
				/** The files of a project's repository there whose path holds the letters typed. */
				folderNames: (of: BranchesOf, query: string) =>
					asking<ReadonlyArray<string>>((resume) =>
						Effect.sync(relay.askFolderNames(of, query, (paths) => resume(Effect.succeed(paths)))),
					).pipe(Effect.timeoutOrElse({ duration: "3 seconds", orElse: () => Effect.succeed([]) })),
				/**
				 * One changed file of a session, asked of the machine now. Nothing of the answer
				 * is kept: it is handed to the server that asked, which decided who may.
				 */
				patch: (session: string, path: string): Effect.Effect<PatchAsked> =>
					asking<PatchAnswer>((resume) => {
						const giveUp = relay.askPatch(session, path, (answer) => resume(Effect.succeed(answer)))
						return Effect.sync(giveUp)
					}).pipe(
						Effect.timeoutOption(PATCH_WAIT),
						Effect.map(Option.getOrElse((): PatchAsked => ({ _tag: "Unanswered" }))),
					),
				/** Stops what a session's agent is doing, and answers what the machine saw come of it. */
				stop: (session: string): Effect.Effect<StopAsked> =>
					asking<StopAnswer>((resume) => {
						const giveUp = relay.askStop(session, (answer) => resume(Effect.succeed(answer)))
						return Effect.sync(giveUp)
					}).pipe(
						Effect.timeoutOption(STOP_WAIT),
						Effect.map(Option.getOrElse((): StopAsked => ({ _tag: "Unanswered" }))),
					),
				/** Changes how a session's agent is set, and answers what came of it. */
				setting: (session: string, asked: AgentSetting): Effect.Effect<ModeAsked> =>
					asking<ModeAnswer>((resume) => {
						const giveUp = relay.askSetting(session, asked, (answer) =>
							resume(Effect.succeed(answer)),
						)
						return Effect.sync(giveUp)
					}).pipe(
						Effect.timeoutOption(STOP_WAIT),
						Effect.map(Option.getOrElse((): ModeAsked => ({ _tag: "Unanswered" }))),
					),
				/** Says something to a session's agent, and answers what the machine made of it. */
				say: (session: string, said: Said, toBot?: boolean): Effect.Effect<SayAsked> =>
					asking<SayAnswer>((resume) => {
						const giveUp = relay.askSay(
							session,
							said,
							(answer) => resume(Effect.succeed(answer)),
							toBot ?? false,
						)
						return Effect.sync(giveUp)
					}).pipe(
						Effect.timeoutOption(said.mode === undefined ? STOP_WAIT : SAY_WAIT),
						Effect.map(Option.getOrElse((): SayAsked => ({ _tag: "Unanswered" }))),
					),
				commit: (
					session: string,
					request: LocalCommit,
					atRest: boolean,
					repo?: string,
				): Effect.Effect<LandAnswer<CommitOutcome>> =>
					asking<LandAnswer<CommitOutcome>>((resume) =>
						Effect.sync(
							relay.askCommit(
								session,
								request,
								atRest,
								(answer) => resume(Effect.succeed(answer)),
								repo,
							),
						),
					).pipe(
						Effect.timeoutOption(LAND_WAIT),
						Effect.map(Option.getOrElse((): LandAnswer<CommitOutcome> => ({ _tag: "Unanswered" }))),
					),
				review: (session: string, repo?: string): Effect.Effect<LandAnswer<ReviewOutcome>> =>
					asking<LandAnswer<ReviewOutcome>>((resume) =>
						Effect.sync(relay.askReview(session, (answer) => resume(Effect.succeed(answer)), repo)),
					).pipe(
						Effect.timeoutOption(LAND_WAIT),
						Effect.map(Option.getOrElse((): LandAnswer<ReviewOutcome> => ({ _tag: "Unanswered" }))),
					),
				push: (
					session: string,
					fixes: string | null,
					snapshot?: string,
					as?: PullWords,
					repo?: string,
				): Effect.Effect<LandAnswer<PushOutcome>> =>
					asking<LandAnswer<PushOutcome>>((resume) => {
						const giveUp = relay.askPush(
							session,
							fixes,
							(answer) => resume(Effect.succeed(answer)),
							snapshot,
							as,
							repo,
						)
						return Effect.sync(giveUp)
					}).pipe(
						Effect.timeoutOption(LAND_WAIT),
						Effect.map(Option.getOrElse((): LandAnswer<PushOutcome> => ({ _tag: "Unanswered" }))),
					),
				/** Pushes a session's work onto the branch of the pull request it started from. */
				pushTo: (
					session: string,
					number: number,
					branch: string,
					snapshot?: string,
				): Effect.Effect<LandAnswer<PullPushOutcome>> =>
					asking<LandAnswer<PullPushOutcome>>((resume) => {
						const giveUp = relay.askPushTo(
							session,
							number,
							branch,
							(answer) => resume(Effect.succeed(answer)),
							snapshot,
						)
						return Effect.sync(giveUp)
					}).pipe(
						Effect.timeoutOption(LAND_WAIT),
						Effect.map(
							Option.getOrElse((): LandAnswer<PullPushOutcome> => ({ _tag: "Unanswered" })),
						),
					),
				/** Merges a session's pull request, as its owner pressed for. */
				merge: (session: string, pull: MergeWords): Effect.Effect<LandAnswer<MergeOutcome>> =>
					asking<LandAnswer<MergeOutcome>>((resume) => {
						const giveUp = relay.askMerge(session, pull, (answer) => resume(Effect.succeed(answer)))
						return Effect.sync(giveUp)
					}).pipe(
						Effect.timeoutOption(LAND_WAIT),
						Effect.map(Option.getOrElse((): LandAnswer<MergeOutcome> => ({ _tag: "Unanswered" }))),
					),
				/** Asks about a session's turns, or puts its files back. Nothing of it is kept here. */
				turns: (session: string, want: TurnWant): Effect.Effect<LandAnswer<TurnTold>> =>
					asking<LandAnswer<TurnTold>>((resume) => {
						const giveUp = relay.askTurns(session, want, (answer) => resume(Effect.succeed(answer)))
						return Effect.sync(giveUp)
					}).pipe(
						Effect.timeoutOption(want._tag === "PutBack" ? TURN_BACK_WAIT : ARRANGE_WAIT),
						Effect.map(Option.getOrElse((): LandAnswer<TurnTold> => ({ _tag: "Unanswered" }))),
					),
				/** Reads the files in a session's worktree, or writes one. Nothing of it is kept here. */
				files: (session: string, want: FilesWant): Effect.Effect<LandAnswer<FilesTold>> =>
					asking<LandAnswer<FilesTold>>((resume) => {
						const giveUp = relay.askFiles(session, want, (answer) => resume(Effect.succeed(answer)))
						return Effect.sync(giveUp)
					}).pipe(
						Effect.timeoutOption(ARRANGE_WAIT),
						Effect.map(Option.getOrElse((): LandAnswer<FilesTold> => ({ _tag: "Unanswered" }))),
					),
				/** Lists the shells in a session's folder, opens one or closes one. */
				shells: (session: string, want: ShellsWant): Effect.Effect<LandAnswer<ShellsTold>> =>
					asking<LandAnswer<ShellsTold>>((resume) => {
						const giveUp = relay.askShells(session, want, (answer) =>
							resume(Effect.succeed(answer)),
						)
						return Effect.sync(giveUp)
					}).pipe(
						Effect.timeoutOption(ARRANGE_WAIT),
						Effect.map(Option.getOrElse((): LandAnswer<ShellsTold> => ({ _tag: "Unanswered" }))),
					),
				/** Does one thing for a bot in a folder of its person's here. Nothing of it is kept here. */
				folderAct: (asked: FolderActAsked): Effect.Effect<LandAnswer<FolderActTold>> =>
					asking<LandAnswer<FolderActTold>>((resume) => {
						const giveUp = relay.askFolderAct(asked, (answer) => resume(Effect.succeed(answer)))
						return Effect.sync(giveUp)
					}).pipe(
						Effect.timeoutOption(FOLDER_ACT_WAIT),
						Effect.map(Option.getOrElse((): LandAnswer<FolderActTold> => ({ _tag: "Unanswered" }))),
					),
				/** What a session's run wrote, and where it answers. Nothing of it is kept here. */
				runLog: (session: string, want: RunLogWant): Effect.Effect<LandAnswer<RunLogTold>> =>
					asking<LandAnswer<RunLogTold>>((resume) => {
						const giveUp = relay.askRunLog(session, want, (answer) =>
							resume(Effect.succeed(answer)),
						)
						return Effect.sync(giveUp)
					}).pipe(
						Effect.timeoutOption(ARRANGE_WAIT),
						Effect.map(Option.getOrElse((): LandAnswer<RunLogTold> => ({ _tag: "Unanswered" }))),
					),
				/** Shows a session's app on that computer, with the picker in it. */
				pick: (session: string, want: PickWant): Effect.Effect<LandAnswer<PickTold>> =>
					asking<LandAnswer<PickTold>>((resume) => {
						const giveUp = relay.askPick(session, want, (answer) => resume(Effect.succeed(answer)))
						return Effect.sync(giveUp)
					}).pipe(
						Effect.timeoutOption(ARRANGE_WAIT),
						Effect.map(Option.getOrElse((): LandAnswer<PickTold> => ({ _tag: "Unanswered" }))),
					),
				/** The branches a session of a project can start from there. Nothing of it is kept here. */
				branches: (of: BranchesOf): Effect.Effect<LandAnswer<StartBranches>> =>
					asking<LandAnswer<StartBranches>>((resume) => {
						const giveUp = relay.askBranches(of, (answer) => resume(Effect.succeed(answer)))
						return Effect.sync(giveUp)
					}).pipe(
						Effect.timeoutOption(ARRANGE_WAIT),
						Effect.map(Option.getOrElse((): LandAnswer<StartBranches> => ({ _tag: "Unanswered" }))),
					),
				/** The conversations its owner had with an agent there. Nothing of it is kept here. */
				conversations: (of: ConversationsOf): Effect.Effect<LandAnswer<MachineConversations>> =>
					asking<LandAnswer<MachineConversations>>((resume) => {
						const giveUp = relay.askConversations(of, (answer) => resume(Effect.succeed(answer)))
						return Effect.sync(giveUp)
					}).pipe(
						Effect.timeoutOption(TRY_WAIT),
						Effect.map(
							Option.getOrElse((): LandAnswer<MachineConversations> => ({ _tag: "Unanswered" })),
						),
					),
				/** Reads or changes how it is set up, for its owner. Nothing of it is kept here. */
				arrange: (asked: Arranging): Effect.Effect<ArrangeAnswer> =>
					asking<ArrangeAnswer>((resume) => {
						const giveUp = relay.askArrange(asked, (answer) => resume(Effect.succeed(answer)))
						return Effect.sync(giveUp)
					}).pipe(
						Effect.timeoutOption(
							asked.change?._tag === "TestServer" || asked.change?._tag === "TestProgram"
								? TRY_WAIT
								: ARRANGE_WAIT,
						),
						Effect.map(Option.getOrElse((): ArrangeAnswer => ({ _tag: "Unanswered" }))),
					),
				webSocketMessage: (socket: Cloudflare.WebSocket, message: string | ArrayBuffer) =>
					Effect.sync(() => {
						const said = typeof message === "string" ? message : new Uint8Array(message)
						const role = lineOf(socket.ws)?.role
						if (role === "machine") {
							relay.machineSaid(said)
							return
						}
						if (role === "data") {
							channels.lineSaid(said)
							return
						}
						// one that was closed here may still say what was on its way: it is not heard any more
						if (socket.ws.readyState !== OPEN) {
							return
						}
						const passed = channelOf(socket.ws)
						if (passed !== undefined) {
							channels.socketSaid(passed, said)
							return
						}
						const page = pageOf(socket.ws)
						if (page !== undefined) {
							relay.pageSaid(page, said)
						}
					}),
				webSocketClose: (socket: Cloudflare.WebSocket, code: number, reason: string) =>
					Effect.sync(() => {
						left(socket.ws)
						try {
							socket.ws.close(code, reason)
						} catch {
							// a close the runtime will not repeat (no status, or abnormal) needs no answer
						}
					}),
				// a line that drops with no goodbye (a computer asleep, a lost network) has left too
				webSocketError: (socket: Cloudflare.WebSocket) => Effect.sync(() => left(socket.ws)),
			}
		}),
	),
) {}
