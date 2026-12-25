import { PAGE } from "@kira/wire/BrowserView"
import type * as Cause from "effect/Cause"
import * as Data from "effect/Data"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as Queue from "effect/Queue"
import * as Schema from "effect/Schema"
import type * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"
import * as ChildProcess from "effect/process/ChildProcess"
import { ChildProcessSpawner } from "effect/process/ChildProcessSpawner"

// A browser of a session's own, and the line it is driven over: its debugging protocol on two pipes
// only this program holds. No port is opened, so nothing else on this computer can drive it. Each
// message is JSON, ended by a zero byte.

/** Why the browser did not do it, in words for an agent or a person. */
export class BrowserError extends Data.TaggedError("BrowserError")<{ readonly message: string }> {}

/** Something that happened in the browser: in the tab whose line it is said on, or in the browser itself. */
export interface BrowserEvent {
	readonly method: string
	readonly params: Schema.Json
	readonly tab: string | undefined
}

export interface BrowserLine {
	/** Asks a tab for something, or the browser itself where `tab` is undefined. */
	readonly ask: <A>(
		tab: string | undefined,
		method: string,
		params: Schema.JsonObject,
		answer: Schema.ConstraintDecoder<A>,
	) => Effect.Effect<A, BrowserError>
	/** What happened, in order. It ends when the browser does. */
	readonly events: Stream.Stream<BrowserEvent>
}

/** How long the browser may take over one answer. */
const ANSWER_TAKES = "20 seconds"
const GONE = "The browser has closed."

const Said = Schema.fromJsonString(
	Schema.Struct({
		id: Schema.optionalKey(Schema.Int),
		method: Schema.optionalKey(Schema.String),
		params: Schema.optionalKey(Schema.Json),
		result: Schema.optionalKey(Schema.Json),
		error: Schema.optionalKey(Schema.Struct({ message: Schema.String })),
		sessionId: Schema.optionalKey(Schema.String),
	}),
)
const readSaid = Schema.decodeOption(Said)

/** Speaks with a browser over what it says and what it is sent, until either ends. */
const makeBrowserLine = <E>(
	incoming: Stream.Stream<Uint8Array, E>,
	send: (message: Uint8Array) => Effect.Effect<void>,
): Effect.Effect<BrowserLine, never, Scope.Scope> =>
	Effect.gen(function* () {
		const letters = new TextEncoder()
		const waiting = new Map<number, Deferred.Deferred<Schema.Json, BrowserError>>()
		const events = yield* Queue.unbounded<BrowserEvent, Cause.Done>()
		let last = 0
		let gone = false

		const hear = (text: string) =>
			Effect.suspend(() => {
				const read = readSaid(text)
				if (read._tag === "None") {
					return Effect.void
				}
				const { id, method, params, result, error, sessionId } = read.value
				if (id !== undefined) {
					const asked = waiting.get(id)
					return asked === undefined
						? Effect.void
						: Effect.asVoid(
								error === undefined
									? Deferred.succeed(asked, result ?? {})
									: Deferred.fail(asked, new BrowserError({ message: error.message })),
							)
				}
				if (method !== undefined && method.startsWith("Page.frame")) {
					process.stderr.write(`~ ${performance.now().toFixed(0)} event ${method}\n`)
				}
				return method === undefined
					? Effect.void
					: Effect.asVoid(Queue.offer(events, { method, params: params ?? {}, tab: sessionId }))
			})

		/** what came after the last whole message */
		let rest = ""
		const left = Effect.gen(function* () {
			gone = true
			for (const asked of waiting.values()) {
				yield* Deferred.fail(asked, new BrowserError({ message: GONE }))
			}
			yield* Queue.end(events)
		})
		yield* Effect.forkScoped(
			incoming.pipe(
				Stream.decodeText(),
				Stream.runForEach((piece) => {
					const [first = "", ...others] = piece.split("\0")
					const whole = [rest + first, ...others]
					rest = whole.pop() ?? ""
					return Effect.forEach(whole, hear, { discard: true })
				}),
				Effect.ignore,
				Effect.ensuring(left),
			),
		)

		return {
			ask: (tab, method, params, answer) =>
				Effect.gen(function* () {
					if (gone) {
						return yield* new BrowserError({ message: GONE })
					}
					last += 1
					const id = last
					const began = performance.now()
					const asked = yield* Deferred.make<Schema.Json, BrowserError>()
					waiting.set(id, asked)
					const said = yield* send(
						letters.encode(
							`${JSON.stringify({ id, method, params, ...(tab === undefined ? {} : { sessionId: tab }) })}\0`,
						),
					).pipe(
						Effect.andThen(Deferred.await(asked)),
						Effect.timeoutOrElse({
							duration: ANSWER_TAKES,
							orElse: () =>
								Effect.fail(new BrowserError({ message: "The browser did not answer in time." })),
						}),
						Effect.ensuring(Effect.sync(() => void waiting.delete(id))),
						Effect.onExit((exit) =>
							Effect.sync(() => {
								const took = performance.now() - began
								if (took > 300 || exit._tag === "Failure") {
									process.stderr.write(
										`~ ${performance.now().toFixed(0)} ${id} ${method} took ${took.toFixed(0)} ${exit._tag}\n`,
									)
								}
							}),
						),
					)
					return yield* Schema.decodeEffect(answer)(said).pipe(
						Effect.mapError(
							() =>
								new BrowserError({
									message: `This browser answered ${method} in a way the connector can't read.`,
								}),
						),
					)
				}),
			events: Stream.fromQueue(events),
		}
	})

/**
 * How it is started: with no window, on a profile of its own, and with nothing of the person's: not
 * their keychain, their extensions or their account.
 */
const browserFlags = (profile: string): ReadonlyArray<string> => [
	"--headless=new",
	"--remote-debugging-pipe",
	`--user-data-dir=${profile}`,
	`--window-size=${PAGE.width},${PAGE.height}`,
	"--no-first-run",
	"--no-default-browser-check",
	"--use-mock-keychain",
	"--password-store=basic",
	"--disable-extensions",
	"--disable-sync",
	"--disable-background-networking",
	"--disable-component-update",
	"about:blank",
]

/** Starts a browser on a profile's folder. It ends with the scope. */
export const startBrowser = (
	program: string,
	profile: string,
): Effect.Effect<BrowserLine, BrowserError, ChildProcessSpawner | Scope.Scope> =>
	Effect.gen(function* () {
		const spawner = yield* ChildProcessSpawner
		const out = yield* Queue.unbounded<Uint8Array, Cause.Done>()
		const child = yield* spawner
			.spawn(
				ChildProcess.make(program, browserFlags(profile), {
					stdin: "ignore",
					stdout: "ignore",
					stderr: "ignore",
					// the browser reads the third and writes the fourth
					additionalFds: {
						fd3: { type: "input", stream: Stream.fromQueue(out) },
						fd4: { type: "output" },
					},
					killSignal: "SIGTERM",
					forceKillAfter: "3 seconds",
				}),
			)
			.pipe(
				Effect.mapError(() => new BrowserError({ message: "The browser could not be started." })),
			)
		return yield* makeBrowserLine(child.getOutputFd(4), (message) =>
			Effect.asVoid(Queue.offer(out, message)),
		)
	})
