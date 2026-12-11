import { PULSE_PATH, Pulse, PulseDown, PulseJson } from "@kira/core/Pulse"
import type { PulseLine, PulseSignal } from "@kira/core/Pulse"
import { Effect, Option, Queue, Schema, Stream } from "effect"
import { HttpClient, HttpClientResponse } from "effect/http"

const decodePulse = Schema.decodeUnknownOption(PulseJson)

/**
 * The page's line to its pulse: a WebSocket to the pulse room, through the
 * gate like every call to /api, and a plain GET for while it is down.
 */
export const browserPulseLine = Effect.gen(function* () {
	const http = (yield* HttpClient.HttpClient).pipe(HttpClient.filterStatusOk)
	const url = `${location.protocol === "https:" ? "wss:" : "ws:"}//${location.host}${PULSE_PATH}`
	return {
		connect: Stream.callback<PulseSignal>((queue) =>
			Effect.acquireRelease(
				Effect.sync(() => {
					const socket = new WebSocket(url)
					socket.addEventListener("open", () => {
						Queue.offerUnsafe(queue, { _tag: "Opened" })
					})
					socket.addEventListener("message", (event) => {
						Option.map(decodePulse(event.data), (pulse) =>
							Queue.offerUnsafe(queue, { _tag: "Pulsed", pulse }),
						)
					})
					// An error is followed by a close: either way the socket is down.
					socket.addEventListener("close", () => {
						Queue.endUnsafe(queue)
					})
					return socket
				}),
				(socket) => Effect.sync(() => socket.close()),
			),
		),
		read: http.get(PULSE_PATH).pipe(
			Effect.flatMap(HttpClientResponse.schemaBodyJson(Pulse)),
			Effect.mapError((cause) => new PulseDown({ cause })),
		),
		hidden: Effect.sync(() => document.visibilityState === "hidden"),
	} satisfies PulseLine
})
