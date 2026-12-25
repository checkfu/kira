import {
	ACP_SESSIONS,
	MACHINE_CAN_HEADER,
	MACHINE_PING,
	MACHINE_PONG,
	MACHINE_PROTOCOL,
	RUNS_BOTS,
	tokenProtocol,
} from "@kira/wire/Machine"
import { SAYS_VERSION } from "@kira/wire/ConnectorInstall"
import { MachineApi, MachineRefused } from "@kira/wire/MachineApi"
import type {
	MachineArchiving,
	MachineOwnProgram,
	MachineProjectServers,
} from "@kira/wire/MachineApi"
import type * as Cause from "effect/Cause"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import { HttpApiClient } from "effect/http-api"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientError from "effect/http/HttpClientError"
import * as HttpClientRequest from "effect/http/HttpClientRequest"
import type * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Queue from "effect/Queue"
import * as Schema from "effect/Schema"
import * as Socket from "effect/socket/Socket"
import * as Stream from "effect/Stream"
import type { Kira, KiraError, Line, MachineProjects } from "./Bridge.ts"
import { SignInError } from "./SignIn.ts"
import type { Kept, SignedIn } from "./SignIn.ts"

/**
 * The machine's side of kira: its line, a WebSocket it dials out on, and
 * the two things it asks the board. Nothing on the machine listens for
 * kira; the machine always calls.
 */

const kiraError = (message: string): KiraError => ({ _tag: "KiraError", message })

/** What a failed call comes to here: a sentence, and the status when kira answered. */
const failed = (error: unknown): KiraError => {
	if (error instanceof SignInError) {
		// a sign-in that is over is what the door says with 401
		return { ...kiraError(error.message), ...(error.ended === true ? { status: 401 } : {}) }
	}
	if (isRefused(error)) {
		const status = statusOf(error)
		return { ...kiraError(`kira answered ${status}: ${error.error.slice(0, 200)}`), status }
	}
	if (HttpClientError.isHttpClientError(error)) {
		if (error.reason._tag === "EncodeError") {
			return { ...kiraError("Could not encode the machine request."), local: true }
		}
		const status = error.response?.status
		return status === undefined
			? kiraError("kira could not be reached")
			: { ...kiraError(`kira answered ${status}`), status }
	}
	return { ...kiraError("kira's answer was not understood"), local: true }
}

const isRefused = Schema.is(Schema.Union(MachineRefused))
const statusOf = (refused: MachineRefused): number => {
	switch (refused._tag) {
		case "MachineBadInput": {
			return 400
		}
		case "MachineSignedOut": {
			return 401
		}
		case "MachineNotAllowed": {
			return 403
		}
		case "MachineNotFound": {
			return 404
		}
		case "MachineConflict": {
			return 409
		}
		case "MachineTooOld": {
			return 426
		}
	}
}

/**
 * The board, asked as this machine: the client the wire's `MachineApi`
 * gives, with a token that works at the time of each call. `http` is how it
 * reaches kira; a test gives its own.
 *
 * `refused` fails the next time kira answers that this sign-in does not hold: one that did not hold
 * for a moment ends one line, not the ones after it.
 */
export const kiraOf = (
	signedIn: SignedIn,
	http: Layer.Layer<HttpClient.HttpClient> = FetchHttpClient.layer,
): Kira &
	MachineProjects & {
		readonly refused: Effect.Effect<never, KiraError>
		/** This machine's id in kira, once its sessions were read; undefined from a kira that doesn't say it. */
		readonly machine: Effect.Effect<string | undefined>
	} => {
	let next = Deferred.makeUnsafe<never, KiraError>()
	const signInRefused = (error: KiraError) =>
		Effect.suspend(() => {
			const waiting = next
			next = Deferred.makeUnsafe()
			return Deferred.fail(waiting, error)
		})
	const asking = <A, E>(
		ask: (calls: HttpApiClient.ForApi<typeof MachineApi>["machine"]) => Effect.Effect<A, E>,
	) =>
		signedIn.current.pipe(
			Effect.flatMap(({ access }) =>
				HttpApiClient.make(MachineApi, {
					baseUrl: signedIn.door,
					transformClient: HttpClient.mapRequest((request) =>
						HttpClientRequest.bearerToken(access)(request).pipe(
							HttpClientRequest.setHeader(
								MACHINE_CAN_HEADER,
								[ACP_SESSIONS, RUNS_BOTS, SAYS_VERSION].join(","),
							),
						),
					),
				}),
			),
			Effect.flatMap((client) => ask(client.machine)),
			Effect.mapError(failed),
			Effect.tapError((error) => (error.status === 401 ? signInRefused(error) : Effect.void)),
			Effect.provide(http),
		)
	/** Said beside the sessions, so it is kept from there and not asked for again. */
	let machine: string | undefined
	let archived: ReadonlyArray<string> = []
	let archiving: ReadonlyArray<MachineArchiving> = []
	let servers: ReadonlyArray<MachineProjectServers> = []
	let programs: ReadonlyArray<MachineOwnProgram> = []
	return {
		refused: Effect.suspend(() => Deferred.await(next)),
		sessions: asking((calls) => calls.sessions()).pipe(
			Effect.map((said) => {
				machine = said.machine
				archived = said.archived ?? []
				archiving = said.archiving ?? []
				servers = said.servers ?? []
				programs = said.programs ?? []
				return said.sessions
			}),
		),
		machine: Effect.sync(() => machine),
		archived: Effect.sync(() => archived),
		archiving: Effect.sync(() => archiving),
		servers: Effect.sync(() => servers),
		programs: Effect.sync(() => programs),
		projects: (name) =>
			asking((calls) => calls.projects({ query: { name } })).pipe(
				Effect.map(({ projects }) => projects),
			),
		told: (session, state, why, detail, restarted) =>
			Effect.asVoid(
				asking((calls) =>
					calls.told({
						payload: {
							session,
							state,
							...(why === undefined ? {} : { why }),
							...(detail === undefined ? {} : { detail }),
							...(restarted === undefined ? {} : { restarted }),
						},
					}),
				),
			),
		file: (session, file) => asking((calls) => calls.file({ query: { session, file } })),
		placed: (session, terminal) =>
			Effect.asVoid(asking((calls) => calls.placed({ payload: { session, terminal } }))),
		housed: (session, place) =>
			Effect.asVoid(asking((calls) => calls.housed({ payload: { session, place } }))),
		offers: (session, options) =>
			Effect.asVoid(asking((calls) => calls.offers({ payload: { session, options } }))),
		setup: (session, state) =>
			Effect.asVoid(asking((calls) => calls.setup({ payload: { session, state } }))),
		// the door kira's bots call, with the key made for this session
		tools: (session) =>
			asking((calls) => calls.key({ payload: { session } })).pipe(
				Effect.map(({ key }) => ({ url: new URL("/bot/mcp", signedIn.door).href, key })),
			),
		worked: (session, work) =>
			Effect.asVoid(asking((calls) => calls.worked({ payload: { session, work } }))),
		said: (session, events) =>
			Effect.asVoid(asking((calls) => calls.said({ payload: { session, events: [...events] } }))),
		preview: (session, id, text) =>
			Effect.asVoid(asking((calls) => calls.preview({ payload: { session, id, text } }))),
		previewClear: (session, id) =>
			Effect.asVoid(asking((calls) => calls.previewClear({ payload: { session, id } }))),
		ran: (session, id, state) =>
			Effect.asVoid(asking((calls) => calls.run({ payload: { session, id, state } }))),
	}
}

/** Why a line ended. */
export interface LineEnded {
	readonly code: number
	readonly reason: string
}

/** The code of a line that went with no goodbye. */
const NO_GOODBYE = 1006

const endedBy = ({ reason }: Socket.SocketError): LineEnded =>
	reason._tag === "SocketCloseError"
		? { code: reason.code, reason: reason.closeReason ?? "" }
		: { code: NO_GOODBYE, reason: "" }

/** Why a line was not opened. */
const notOpened = ({ reason }: Socket.SocketError): KiraError => {
	if (reason._tag === "SocketOpenError" && reason.kind === "Timeout") {
		return kiraError("kira did not answer in time.")
	}
	return kiraError(
		reason._tag === "SocketCloseError" && (reason.closeReason ?? "") !== ""
			? (reason.closeReason ?? "")
			: "kira did not take this machine's line. Is it still connected in kira?",
	)
}

/** How long kira is given to take the line. */
const OPEN_WAIT = "10 seconds"
/** How often a line is tried, and how long its answer may take. */
export const PING_EVERY = "30 seconds"
const PONG_WAIT = "20 seconds"

/**
 * Settles once kira no longer answers: a computer that slept or changed networks is told nothing of
 * a line it lost. A kira that does not answer the first ping is one from before them, and is not
 * asked again.
 */
const silence = (ping: Effect.Effect<void>, pongs: Queue.Dequeue<void>) => {
	const answered = Effect.andThen(
		ping,
		Effect.map(Effect.timeoutOption(Queue.take(pongs), PONG_WAIT), Option.isSome),
	)
	return Effect.gen(function* () {
		if (!(yield* answered)) {
			return yield* Effect.never
		}
		yield* Effect.repeat(Effect.delay(answered, PING_EVERY), { while: (heard) => heard })
		return { code: NO_GOODBYE, reason: "kira stopped answering" }
	})
}

/**
 * Dials the machine's line, or with `path` another of its lines. Answers
 * once it is up; `ended` settles when it goes. Its token rides in the
 * subprotocol list, the one place a WebSocket can carry it from every runtime.
 */
export const dial = Effect.fn("Line.dial")(function* (kept: Kept, path = "/machine/socket") {
	const incoming = yield* Queue.unbounded<string | Uint8Array, Cause.Done>()
	const pongs = yield* Queue.sliding<void>(1)
	const over = yield* Deferred.make<LineEnded>()
	const socket = yield* Socket.makeWebSocket(`${kept.door.replace(/^http/u, "ws")}${path}`, {
		protocols: [MACHINE_PROTOCOL, tokenProtocol(kept.access)],
		openTimeout: OPEN_WAIT,
	})
	const reader = yield* Effect.mapError(socket.reader, notOpened)
	const writer = yield* socket.writer
	const end = (why: LineEnded) => Effect.andThen(Deferred.succeed(over, why), Queue.end(incoming))
	yield* Effect.forever(
		Effect.flatMap(reader.pull, (messages) =>
			Effect.forEach(
				messages,
				(message) =>
					message === MACHINE_PONG ? Queue.offer(pongs, undefined) : Queue.offer(incoming, message),
				{ discard: true },
			),
		),
	).pipe(
		Effect.catch((error: Socket.SocketError) => end(endedBy(error))),
		// a line let go of here is sent nothing more
		Effect.onInterrupt(() => end({ code: NO_GOODBYE, reason: "" })),
		Effect.forkScoped,
	)
	const send = (message: string | Uint8Array) =>
		Effect.flatMap(Deferred.isDone(over), (gone) =>
			gone ? Effect.void : Effect.ignore(writer.write(message)),
		)
	yield* Effect.forkScoped(Effect.flatMap(silence(send(MACHINE_PING), pongs), end))
	const line: Line = { incoming: Stream.fromQueue(incoming), send }
	return { line, ended: Deferred.await(over) }
})
