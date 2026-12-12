import { MACHINE_PROTOCOL, tokenProtocol } from "@kira/wire/Machine"
import type * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as FetchHttpClient from "effect/http/FetchHttpClient"
import * as HttpClient from "effect/http/HttpClient"
import * as HttpClientRequest from "effect/http/HttpClientRequest"
import * as Queue from "effect/Queue"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import type { Kira, KiraError, Line, MachineProjects, MachineSession } from "./Bridge.ts"
import type { Kept } from "./SignIn.ts"

/**
 * The machine's side of Kira: its line, a WebSocket it dials out on, and
 * the two things it asks the board. Nothing on the machine listens for
 * Kira; the machine always calls.
 */

const isBuffer = Schema.is(Schema.instanceOf(ArrayBuffer))

const kiraError = (message: string): KiraError => ({ _tag: "KiraError", message })

const Sessions = Schema.Struct({
	sessions: Schema.Array(
		Schema.Struct({
			id: Schema.String,
			title: Schema.String,
			harness: Schema.String,
			terminal: Schema.NullOr(Schema.String),
			state: Schema.optionalKey(Schema.NullOr(Schema.String)),
			prompt: Schema.optionalKey(Schema.NullOr(Schema.String)),
			project: Schema.optionalKey(
				Schema.NullOr(Schema.Struct({ id: Schema.String, title: Schema.String })),
			),
		}),
	),
})

const Projects = Schema.Struct({
	projects: Schema.Array(Schema.Struct({ id: Schema.String, title: Schema.String })),
})

/** The board, asked as this machine. */
export const kiraOf = (kept: Kept): Kira & MachineProjects => {
	const call = (request: HttpClientRequest.HttpClientRequest) =>
		Effect.gen(function* () {
			const http = yield* HttpClient.HttpClient
			const response = yield* Effect.mapError(
				http.execute(request.pipe(HttpClientRequest.bearerToken(kept.access))),
				() => kiraError("Kira could not be reached"),
			)
			const body = yield* Effect.mapError(response.text, () =>
				kiraError("Kira's answer could not be read"),
			)
			return response.status < 300
				? body
				: yield* Effect.fail({
						...kiraError(`Kira answered ${response.status}: ${body.slice(0, 200)}`),
						status: response.status,
					})
		}).pipe(Effect.provide(FetchHttpClient.layer))
	return {
		sessions: Effect.flatMap(call(HttpClientRequest.get(`${kept.door}/machine/sessions`)), (body) =>
			Effect.mapError(Schema.decodeEffect(Schema.fromJsonString(Sessions))(body), () =>
				kiraError("Kira's sessions were not understood"),
			),
		).pipe(Effect.map(({ sessions }): ReadonlyArray<MachineSession> => sessions)),
		projects: (name) =>
			Effect.flatMap(
				call(
					HttpClientRequest.get(`${kept.door}/machine/projects`).pipe(
						HttpClientRequest.setUrlParam("name", name),
					),
				),
				(body) =>
					Effect.mapError(Schema.decodeEffect(Schema.fromJsonString(Projects))(body), () =>
						kiraError("Kira's projects were not understood"),
					),
			).pipe(Effect.map(({ projects }) => projects)),
		told: (session, state, why) =>
			Effect.asVoid(
				call(
					HttpClientRequest.post(`${kept.door}/machine/told`).pipe(
						HttpClientRequest.bodyJsonUnsafe(
							why === undefined ? { session, state } : { session, state, why },
						),
					),
				),
			),
		placed: (session, terminal) =>
			Effect.asVoid(
				call(
					HttpClientRequest.post(`${kept.door}/machine/placed`).pipe(
						HttpClientRequest.bodyJsonUnsafe({ session, terminal }),
					),
				),
			),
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
export const dial = (kept: Kept) =>
	Effect.gen(function* () {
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
