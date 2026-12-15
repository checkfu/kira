import { MACHINE_PROTOCOL, tokenProtocol } from "@kira/wire/Machine"
import { MachineApi, MachineRefused } from "@kira/wire/MachineApi"
import type { MachineArchiving } from "@kira/wire/MachineApi"
import type * as Cause from "effect/Cause"
import * as Deferred from "effect/Deferred"
import * as Effect from "effect/Effect"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import { HttpApiClient } from "effect/http-api"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientError from "effect/http/HttpClientError"
import * as HttpClientRequest from "effect/http/HttpClientRequest"
import type * as Layer from "effect/Layer"
import * as Queue from "effect/Queue"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import type { Kira, KiraError, Line, MachineProjects } from "./Bridge.ts"
import { SignInError } from "./SignIn.ts"
import type { Kept, SignedIn } from "./SignIn.ts"

/**
 * The machine's side of Kira: its line, a WebSocket it dials out on, and
 * the two things it asks the board. Nothing on the machine listens for
 * Kira; the machine always calls.
 */

const isBuffer = Schema.is(Schema.instanceOf(ArrayBuffer))

const kiraError = (message: string): KiraError => ({ _tag: "KiraError", message })

/** What a failed call comes to here: a sentence, and the status when Kira answered. */
const failed = (error: unknown): KiraError => {
	if (error instanceof SignInError) {
		// a sign-in that is over is what the door says with 401
		return { ...kiraError(error.message), ...(error.ended === true ? { status: 401 } : {}) }
	}
	if (isRefused(error)) {
		const status = statusOf(error)
		return { ...kiraError(`Kira answered ${status}: ${error.error.slice(0, 200)}`), status }
	}
	if (HttpClientError.isHttpClientError(error)) {
		const status = error.response?.status
		return status === undefined
			? kiraError("Kira could not be reached")
			: { ...kiraError(`Kira answered ${status}`), status }
	}
	return kiraError("Kira's answer was not understood")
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
	}
}

/**
 * The board, asked as this machine: the client the wire's `MachineApi`
 * gives, with a token that works at the time of each call. `http` is how it
 * reaches Kira; a test gives its own.
 *
 * `refused` fails once Kira has answered that this sign-in does not hold,
 * which no later call with it can mend.
 */
export const kiraOf = (
	signedIn: SignedIn,
	http: Layer.Layer<HttpClient.HttpClient> = FetchHttpClient.layer,
): Kira & MachineProjects & { readonly refused: Effect.Effect<never, KiraError> } => {
	const refused = Deferred.makeUnsafe<never, KiraError>()
	const asking = <A, E>(
		ask: (calls: HttpApiClient.ForApi<typeof MachineApi>["machine"]) => Effect.Effect<A, E>,
	) =>
		signedIn.current.pipe(
			Effect.flatMap(({ access }) =>
				HttpApiClient.make(MachineApi, {
					baseUrl: signedIn.door,
					transformClient: HttpClient.mapRequest(HttpClientRequest.bearerToken(access)),
				}),
			),
			Effect.flatMap((client) => ask(client.machine)),
			Effect.mapError(failed),
			Effect.tapError((error) =>
				error.status === 401 ? Deferred.fail(refused, error) : Effect.void,
			),
			Effect.provide(http),
		)
	/** Said beside the sessions, so it is kept from there and not asked for again. */
	let archived: ReadonlyArray<string> = []
	let archiving: ReadonlyArray<MachineArchiving> = []
	return {
		refused: Deferred.await(refused),
		sessions: asking((calls) => calls.sessions()).pipe(
			Effect.map((said) => {
				archived = said.archived ?? []
				archiving = said.archiving ?? []
				return said.sessions
			}),
		),
		archived: Effect.sync(() => archived),
		archiving: Effect.sync(() => archiving),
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
		setup: (session, state) =>
			Effect.asVoid(asking((calls) => calls.setup({ payload: { session, state } }))),
		placed: (session, terminal) =>
			Effect.asVoid(asking((calls) => calls.placed({ payload: { session, terminal } }))),
		housed: (session, place) =>
			Effect.asVoid(asking((calls) => calls.housed({ payload: { session, place } }))),
		worked: (session, work) =>
			Effect.asVoid(asking((calls) => calls.worked({ payload: { session, work } }))),
		extra: (session, id, terminal, state) =>
			Effect.asVoid(asking((calls) => calls.extra({ payload: { session, id, terminal, state } }))),
		carried: (session, id, outcome) =>
			Effect.map(
				asking((calls) => calls.carried({ payload: { session, id, outcome } })),
				({ wanted }) => wanted,
			),
		ran: (session, id, state) =>
			Effect.asVoid(asking((calls) => calls.run({ payload: { session, id, state } }))),
		shown: (session, text) =>
			Effect.asVoid(asking((calls) => calls.shown({ payload: { session, text } }))),
	}
}

/** Why a line ended. */
export interface LineEnded {
	readonly code: number
	readonly reason: string
}

/**
 * Dials the machine's line. Answers once it is up; `ended` settles when it
 * goes. Its token rides in the subprotocol list, the one place a WebSocket
 * can carry it from every runtime.
 */
export const dial = Effect.fn("Line.dial")(function* (kept: Kept) {
	const incoming = yield* Queue.unbounded<string | Uint8Array, Cause.Done>()
	const url = `${kept.door.replace(/^http/u, "ws")}/machine/socket`
	const socket = yield* Effect.acquireRelease(
		Effect.sync(() => {
			const made = new WebSocket(url, [MACHINE_PROTOCOL, tokenProtocol(kept.access)])
			made.binaryType = "arraybuffer"
			return made
		}),
		(made) => Effect.sync(() => made.close(1000)),
	)
	const ended = yield* Effect.forkScoped(
		Effect.callback<LineEnded>((resume) => {
			socket.addEventListener("close", (event) =>
				resume(Effect.succeed({ code: event.code, reason: event.reason })),
			)
		}),
	)
	socket.addEventListener("message", (event) => {
		const data: unknown = event.data
		if (typeof data === "string") {
			Queue.offerUnsafe(incoming, data)
		} else if (isBuffer(data)) {
			Queue.offerUnsafe(incoming, new Uint8Array(data))
		}
	})
	socket.addEventListener("close", () => Queue.endUnsafe(incoming))
	yield* Effect.callback<void, KiraError>((resume) => {
		socket.addEventListener("open", () => resume(Effect.void))
		socket.addEventListener("close", (event) =>
			resume(
				Effect.fail(
					kiraError(
						event.reason === ""
							? "Kira did not take this machine's line. Is it still connected in Kira?"
							: event.reason,
					),
				),
			),
		)
	})
	const line: Line = {
		incoming: Stream.fromQueue(incoming),
		send: (message) =>
			Effect.sync(() => {
				if (socket.readyState === WebSocket.OPEN) {
					socket.send(message)
				}
			}),
	}
	return { line, ended }
})
