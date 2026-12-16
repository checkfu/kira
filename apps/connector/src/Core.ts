import type * as Cause from "effect/Cause"
import * as Data from "effect/Data"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as ChildProcess from "effect/process/ChildProcess"
import { ChildProcessSpawner } from "effect/process/ChildProcessSpawner"
import * as Queue from "effect/Queue"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import { homedir } from "node:os"
import { paths } from "./Paths.ts"
import {
	Kind,
	closeFrame,
	creditFrame,
	encodeFrame,
	makeFrameDecoder,
	resizeFrame,
} from "./Frames.ts"
import type { Frame } from "./Frames.ts"

const { join } = paths

/**
 * herdr-core on this machine: the server that owns the terminals coding
 * agents run in, and keeps them alive when nobody is looking.
 *
 * The connector never runs an agent itself. It asks the core to start a
 * program in a terminal, and passes that terminal's bytes on. The core is
 * reached the way its own tools reach it: `herdr-core connect` speaks its API over
 * stdin and stdout. Its short name, `hc`, is not used: it is only there when nothing
 * else on the machine is called that.
 */

export class CoreError extends Data.TaggedError("CoreError")<{
	/** The core's own word for what went wrong (`not_found`, `unavailable`), or `lost` when the line to it went. */
	readonly kind: string
	readonly message: string
}> {}

const lost = (message: string) => new CoreError({ kind: "lost", message })

/** What a program last reported of itself, or of one thing under it. */
export const Status = Schema.Struct({
	state: Schema.String,
	app: Schema.optionalKey(Schema.NullOr(Schema.String)),
	/** what a blocked one waits for, when it says: `permission`, `question`, `auth` */
	kind: Schema.optionalKey(Schema.NullOr(Schema.String)),
	msg: Schema.optionalKey(Schema.NullOr(Schema.String)),
})
export type Status = typeof Status.Type

/** What the connector reads of a terminal. The core says more; the rest is not ours to interpret. */
export const Terminal = Schema.Struct({
	address: Schema.String,
	name: Schema.optionalKey(Schema.NullOr(Schema.String)),
	/** The program's number on this machine. */
	pid: Schema.optionalKey(Schema.NullOr(Schema.Finite)),
	cwd: Schema.optionalKey(Schema.String),
	argv: Schema.optionalKey(Schema.Array(Schema.String)),
	state: Schema.optionalKey(Schema.String),
	/** Why its program ended, once it has: `exited`, `killed`, or one of the ways it was lost. */
	reason: Schema.optionalKey(Schema.NullOr(Schema.String)),
	/** What its program answered as it ended, when it said. */
	exit_code: Schema.optionalKey(Schema.NullOr(Schema.Finite)),
	/**
	 * What its program last reported of itself: `working`, `blocked` (on a
	 * question, with what it asks in `msg`), `done`, `error`. Null when it reports nothing.
	 */
	status: Schema.optionalKey(Schema.NullOr(Status)),
	/** When that word last changed, in milliseconds since 1970. */
	status_ms: Schema.optionalKey(Schema.NullOr(Schema.Finite)),
	/** The same of the things under it it reports apart, by their ids: a dialog it opened, say. */
	records: Schema.optionalKey(Schema.Record(Schema.String, Status)),
	/** Whether the program ever reported at all. */
	reported: Schema.optionalKey(Schema.Boolean),
	title: Schema.optionalKey(Schema.NullOr(Schema.String)),
	turn: Schema.optionalKey(Schema.Finite),
	/** What whoever started it wrote on it. Kira's sessions are marked this way. */
	labels: Schema.optionalKey(Schema.Record(Schema.String, Schema.String)),
	cols: Schema.optionalKey(Schema.Finite),
	rows: Schema.optionalKey(Schema.Finite),
})
export type Terminal = typeof Terminal.Type

/**
 * A change to a terminal, as the core tells it: `created`, `status`, `title`, `finished`,
 * `removed`; or `missed`, of no terminal, when this reader fell behind and changes were lost.
 */
export const CoreEvent = Schema.Struct({
	seq: Schema.Finite,
	type: Schema.String,
	terminal: Schema.optionalKey(Schema.String),
	data: Schema.optionalKey(Schema.Unknown),
})
export type CoreEvent = typeof CoreEvent.Type

const Message = Schema.fromJsonString(
	Schema.Struct({
		id: Schema.optionalKey(Schema.Finite),
		result: Schema.optionalKey(Schema.Unknown),
		error: Schema.optionalKey(
			Schema.Struct({
				message: Schema.String,
				data: Schema.optionalKey(Schema.Struct({ kind: Schema.optionalKey(Schema.String) })),
			}),
		),
		method: Schema.optionalKey(Schema.String),
		params: Schema.optionalKey(Schema.Unknown),
	}),
)
const decodeMessage = Schema.decodeUnknownOption(Message)

const Listed = Schema.Struct({ terminals: Schema.Array(Terminal) })
/**
 * What pressing a program's stop key came to, in the core's words; a word added to the core
 * since is one this connector does not know the meaning of.
 */
const Interrupted = Schema.Struct({ outcome: Schema.String })
const StopSeen = Schema.Literals(["stopped", "exited", "still_working", "unknown"])
export type StopSeen = typeof StopSeen.Type
const readStopSeen = Schema.decodeUnknownOption(StopSeen)
/**
 * A terminal's screen and history, as the core reads it out. `complete` is false when part of
 * what was asked for may be missing, and `why` says when only the screen was read: a program
 * that fills the screen is not scrolled while it is `working`, `blocked` or at an `error`.
 */
const Read = Schema.Struct({
	text: Schema.String,
	complete: Schema.optionalKey(Schema.Boolean),
	why: Schema.optionalKey(Schema.NullOr(Schema.String)),
})
export type Read = typeof Read.Type
const Attachment = Schema.Struct({ channel: Schema.Finite, terminal: Terminal })
const Subscription = Schema.Struct({
	channel: Schema.Finite,
	seq: Schema.Finite,
	terminals: Schema.Array(Terminal),
})
const Closed = Schema.fromJsonString(Schema.Struct({ reason: Schema.optionalKey(Schema.String) }))
const decodeClosed = Schema.decodeUnknownOption(Closed)

/** What a call may carry: JSON, and nothing else. */
type Json =
	| string
	| number
	| boolean
	| null
	| ReadonlyArray<Json>
	| { readonly [key: string]: Json }

const utf8 = new TextEncoder()
const text = new TextDecoder()
const NEWLINE = 0x0a

/** The protocol generation this client speaks. A core that speaks another refuses the handshake. */
const GENERATION = 1

type Bytes = Queue.Queue<Uint8Array, CoreError | Cause.Done>

export interface Attached {
	readonly terminal: Terminal
	/** First the screen as it stands, then what the program writes. Ends when the terminal does. */
	readonly output: Stream.Stream<Uint8Array, CoreError>
	/** Keys, as the bytes a terminal would send. */
	readonly type: (bytes: Uint8Array) => Effect.Effect<void>
	readonly resize: (cols: number, rows: number) => Effect.Effect<void>
	/** Why the stream ended, once it has: `exited`, `killed`. Null when the core gave no reason. */
	readonly ended: Effect.Effect<string | null>
}

export const connectCore = (
	command: readonly [string, ...Array<string>] = ["herdr-core", "connect"],
) =>
	Effect.gen(function* () {
		const spawner = yield* ChildProcessSpawner
		const [program, ...args] = command
		const child = yield* spawner.spawn(ChildProcess.make(program, args)).pipe(
			// where its installer puts it, which a new terminal may not look in
			Effect.catch(() =>
				spawner.spawn(ChildProcess.make(join(homedir(), ".local", "bin", program), args)),
			),
			Effect.mapError(() =>
				lost(`Could not start ${program}: is herdr-core installed on this machine?`),
			),
		)

		const outbox = yield* Queue.unbounded<Uint8Array>()
		const send = (bytes: Uint8Array) => Effect.asVoid(Queue.offer(outbox, bytes))
		yield* Effect.forkScoped(Effect.ignore(Stream.run(Stream.fromQueue(outbox), child.stdin)))

		const pending = new Map<number, Deferred.Deferred<unknown, CoreError>>()
		const channels = new Map<number, Bytes>()
		const reasons = new Map<number, string | null>()
		const greeted = yield* Deferred.make<void, CoreError>()
		const over = yield* Deferred.make<never, CoreError>()
		let nextId = 0
		let gone: CoreError | null = null

		/** A stream's frames can arrive before whoever asked for it has looked: the queue is made by whichever comes first. */
		const channelOf = (channel: number) =>
			Effect.gen(function* () {
				const existing = channels.get(channel)
				if (existing !== undefined) {
					return existing
				}
				const made: Bytes = yield* Queue.unbounded<Uint8Array, CoreError | Cause.Done>()
				channels.set(channel, made)
				return made
			})

		const answer = (payload: Uint8Array) =>
			Effect.gen(function* () {
				const message = Option.getOrUndefined(decodeMessage(text.decode(payload)))
				const waiting = message?.id === undefined ? undefined : pending.get(message.id)
				if (message === undefined || waiting === undefined) {
					return
				}
				yield* message.error === undefined
					? Deferred.succeed(waiting, message.result)
					: Deferred.fail(
							waiting,
							new CoreError({
								kind: message.error.data?.kind ?? "error",
								message: message.error.message,
							}),
						)
			})

		const onFrame = (frame: Frame) =>
			Effect.gen(function* () {
				if (frame.channel === 0) {
					if (frame.kind === Kind.Data) {
						yield* answer(frame.payload)
					}
					return
				}
				const queue = yield* channelOf(frame.channel)
				if (frame.kind === Kind.Data) {
					yield* Queue.offer(queue, frame.payload)
				} else if (frame.kind === Kind.Close) {
					const closed = Option.getOrUndefined(decodeClosed(text.decode(frame.payload)))
					reasons.set(frame.channel, closed?.reason ?? null)
					yield* Queue.end(queue)
				}
			})

		const hangUp = (error: CoreError) =>
			Effect.gen(function* () {
				gone = error
				yield* Deferred.fail(over, error)
				yield* Deferred.fail(greeted, error)
				for (const waiting of pending.values()) {
					yield* Deferred.fail(waiting, error)
				}
				for (const queue of channels.values()) {
					yield* Queue.fail(queue, error)
				}
			})

		// The handshake is answered as one plain line. Everything after it is frames.
		let greeting: Uint8Array | null = new Uint8Array(0)
		const decode = makeFrameDecoder()
		const read = (chunk: Uint8Array) =>
			Effect.gen(function* () {
				let rest = chunk
				if (greeting !== null) {
					const end = chunk.indexOf(NEWLINE)
					if (end === -1) {
						const held = new Uint8Array(greeting.byteLength + chunk.byteLength)
						held.set(greeting, 0)
						held.set(chunk, greeting.byteLength)
						greeting = held
						return
					}
					const line = new Uint8Array(greeting.byteLength + end)
					line.set(greeting, 0)
					line.set(chunk.subarray(0, end), greeting.byteLength)
					greeting = null
					rest = chunk.subarray(end + 1)
					const hello = Option.getOrUndefined(decodeMessage(text.decode(line)))
					yield* hello?.error === undefined && hello?.result !== undefined
						? Deferred.succeed(greeted, undefined)
						: Deferred.fail(
								greeted,
								lost(hello?.error?.message ?? "herdr-core did not answer the handshake."),
							)
				}
				const decoded = decode(rest)
				if (decoded._tag === "oversized") {
					return yield* lost("herdr-core sent a frame longer than a frame may be.")
				}
				for (const frame of decoded.frames) {
					yield* onFrame(frame)
				}
			})

		yield* Effect.forkScoped(
			Stream.runForEach(child.stdout, read).pipe(
				Effect.matchEffect({
					onFailure: (error) =>
						hangUp(error instanceof CoreError ? error : lost("The line to herdr-core broke.")),
					onSuccess: () => hangUp(lost("herdr-core closed the line.")),
				}),
			),
		)

		yield* send(
			utf8.encode(
				`${JSON.stringify({
					jsonrpc: "2.0",
					id: 0,
					method: "hello",
					params: { framed: true, generation: GENERATION },
				})}\n`,
			),
		)
		yield* Deferred.await(greeted)

		const call = (method: string, params: { readonly [key: string]: Json } = {}) =>
			Effect.gen(function* () {
				if (gone !== null) {
					return yield* gone
				}
				const id = ++nextId
				const reply = yield* Deferred.make<unknown, CoreError>()
				pending.set(id, reply)
				yield* send(
					encodeFrame({
						channel: 0,
						kind: Kind.Data,
						payload: utf8.encode(JSON.stringify({ jsonrpc: "2.0", id, method, params })),
					}),
				)
				return yield* Deferred.await(reply).pipe(
					Effect.ensuring(Effect.sync(() => pending.delete(id))),
				)
			})

		const shaped =
			<S extends Schema.Top>(schema: S, method: string) =>
			(value: unknown) =>
				Schema.decodeUnknownEffect(schema)(value).pipe(
					Effect.mapError(
						() =>
							new CoreError({
								kind: "shape",
								message: `herdr-core answered ${method} in a shape this connector does not read.`,
							}),
					),
				)

		/** A stream's bytes, each paid for as it is taken: the core holds back a viewer that stops reading. */
		const stream = (channel: number, queue: Bytes) =>
			Stream.fromQueue(queue).pipe(
				Stream.tap((bytes) =>
					bytes.byteLength === 0 ? Effect.void : send(creditFrame(channel, bytes.byteLength)),
				),
			)

		const leave = (channel: number) =>
			Effect.gen(function* () {
				if (gone === null && !reasons.has(channel)) {
					yield* send(closeFrame(channel))
				}
				channels.delete(channel)
			})

		return {
			call,

			/** Fails once the line to the core is gone: every call after that fails too. */
			lost: Deferred.await(over),

			/** The terminals now running here. */
			list: Effect.map(
				Effect.flatMap(call("terminal.list"), shaped(Listed, "terminal.list")),
				({ terminals }) => terminals,
			),

			/** The terminals whose program has ended, each kept by the core until it is removed. */
			finished: Effect.map(
				Effect.flatMap(call("terminal.list", { all: true }), shaped(Listed, "terminal.list")),
				({ terminals }) => terminals.filter((terminal) => terminal.state === "finished"),
			),

			/** Start a program in a new terminal: `["claude"]`, in the folder to work in. */
			run: (input: {
				readonly argv: ReadonlyArray<string>
				readonly cwd: string
				readonly name?: string
				readonly labels?: Record<string, string>
				/** Set for it, beside what this machine sets already. */
				readonly env?: Record<string, string>
				/** Bring it back in place if the machine restarts under it. */
				readonly keep?: boolean
				/** How large it is until someone looks at it. */
				readonly size?: { readonly cols: number; readonly rows: number }
			}) => Effect.flatMap(call("terminal.run", { ...input }), shaped(Terminal, "terminal.run")),

			/**
			 * A terminal's screen and the lines of history above it, as text. A terminal that has ended can be read until it is removed.
			 */
			read: (terminal: string, lines: number) =>
				Effect.flatMap(call("terminal.read", { terminal, lines }), shaped(Read, "terminal.read")),

			/**
			 * Press a program's stop key (esc, or ctrl+c for one that does not say how it stands) and
			 * watch for `seconds` what comes of it.
			 */
			interrupt: (terminal: string, seconds: number) =>
				Effect.map(
					Effect.flatMap(
						call("terminal.interrupt", { terminal, timeout: seconds }),
						shaped(Interrupted, "terminal.interrupt"),
					),
					({ outcome }): StopSeen =>
						Option.getOrElse(readStopSeen(outcome), (): StopSeen => "unknown"),
				),

			/**
			 * Paste a message into a terminal and press enter, once what its person has half typed
			 * there is sent or cleared. Never into a program that waits on an answer: the core
			 * refuses that (`blocked`), and is never told to force it. With `onlyIdle`, only while
			 * the program says it is idle (`status_mismatch` otherwise).
			 */
			send: (terminal: string, said: string, { onlyIdle }: { readonly onlyIdle: boolean }) =>
				Effect.asVoid(
					call("terminal.send", {
						terminal,
						text: said,
						...(onlyIdle ? { if: "idle" } : {}),
					}),
				),

			/** Writes on a terminal, beside what is written there already. */
			label: (terminal: string, labels: Record<string, string>) =>
				Effect.asVoid(call("terminal.label", { terminal, labels })),

			/** End a terminal's program. */
			kill: (terminal: string) => Effect.asVoid(call("terminal.kill", { terminal })),

			/** Forget a terminal that has ended. */
			remove: (terminal: string) => Effect.asVoid(call("terminal.rm", { terminal })),

			/**
			 * Look at a terminal and type into it, until the scope closes. With
			 * `observe` the core itself takes no keys and no resizing from this
			 * viewer: it only watches. With `history`, that many of the lines above
			 * the screen come first.
			 */
			attach: (
				terminal: string,
				size: { readonly cols: number; readonly rows: number },
				options: { readonly observe?: boolean; readonly history?: number } = {},
			) =>
				Effect.gen(function* () {
					const attached = yield* Effect.flatMap(
						call("terminal.attach", {
							terminal,
							...size,
							observe: options.observe === true,
							history: options.history ?? 0,
						}),
						shaped(Attachment, "terminal.attach"),
					)
					const { channel } = attached
					const queue = yield* channelOf(channel)
					yield* Effect.addFinalizer(() => leave(channel))
					return {
						terminal: attached.terminal,
						output: stream(channel, queue),
						type: (bytes) => send(encodeFrame({ channel, kind: Kind.Data, payload: bytes })),
						resize: (cols, rows) => send(resizeFrame(channel, cols, rows)),
						ended: Effect.sync(() => reasons.get(channel) ?? null),
					} satisfies Attached
				}),

			/** The terminals as they stand, then every change to them, in order, until the scope closes. */
			watch: Effect.gen(function* () {
				const subscribed = yield* Effect.flatMap(
					call("events.subscribe"),
					shaped(Subscription, "events.subscribe"),
				)
				const { channel } = subscribed
				const queue = yield* channelOf(channel)
				yield* Effect.addFinalizer(() => leave(channel))
				const changes = stream(channel, queue).pipe(
					Stream.decodeText(),
					Stream.splitLines,
					Stream.map((line) => {
						const message = Option.getOrUndefined(decodeMessage(line))
						if (message?.method === "missed") {
							return Option.some<CoreEvent>({ seq: 0, type: "missed" })
						}
						return message?.method === "event"
							? Schema.decodeUnknownOption(CoreEvent)(message.params)
							: Option.none()
					}),
					Stream.filter(Option.isSome),
					Stream.map((event) => event.value),
				)
				return { terminals: subscribed.terminals, changes }
			}),
		}
	})

export type Core = Effect.Success<ReturnType<typeof connectCore>>
