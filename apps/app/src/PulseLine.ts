import type { Cause } from "effect"
import { Context, Effect, Layer, Queue, Ref, Stream } from "effect"
import { KiraClient } from "./Kira.ts"

/** Where open pages hold their WebSocket: it sends the last change's number as text when it moves. */
export const LIVE_PATH = "/api/live"

/** Waits before connecting again: doubling from the first to the longest. */
const FIRST_RECONNECT = 1000
const LONGEST_RECONNECT = 30_000
/** While the socket is down, how often the page asks for the pulse instead. */
const POLL_GAP = 3000
const POLL_GAP_HIDDEN = 20_000

const pulseIn = (data: unknown): number | undefined => {
	const pulse = typeof data === "string" ? Number(data) : Number.NaN
	return Number.isSafeInteger(pulse) ? pulse : undefined
}

const offerTo = (queue: Queue.Queue<number, Cause.Done>) => (pulse: number) =>
	Effect.sync(() => Queue.offerUnsafe(queue, pulse))

/** One connection's pulses, ending when the socket closes. */
const connection = (url: string, opened: Effect.Effect<void>) =>
	Stream.callback<number>((queue) =>
		Effect.acquireRelease(
			Effect.sync(() => {
				const socket = new WebSocket(url)
				socket.addEventListener("open", () => {
					Effect.runFork(opened)
				})
				socket.addEventListener("message", (event) => {
					const pulse = pulseIn(event.data)
					if (pulse !== undefined) {
						Queue.offerUnsafe(queue, pulse)
					}
				})
				// An error is followed by a close: either way the socket is down.
				socket.addEventListener("close", () => {
					Queue.endUnsafe(queue)
				})
				return socket
			}),
			(socket) => Effect.sync(() => socket.close()),
		),
	)

/**
 * The workspace's pulse: the number of its last change, each time it moves.
 * It comes over a WebSocket to the workspace, through the gate like every
 * call to /api; while the socket is down the page asks for it now and then,
 * so a list is never stale for long. A number may come more than once.
 */
const pulses = Effect.gen(function* () {
	const client = yield* KiraClient
	const url = `${location.protocol === "https:" ? "wss:" : "ws:"}//${location.host}${LIVE_PATH}`
	return Stream.callback<number>((queue) =>
		Effect.gen(function* () {
			const offer = offerTo(queue)
			const open = yield* Ref.make(false)
			const downs = yield* Ref.make(0)
			const opened = Effect.andThen(Ref.set(open, true), Ref.set(downs, 0))
			const socket = connection(url, opened).pipe(
				Stream.runForEach(offer),
				Effect.ignoreCause,
				Effect.ensuring(Ref.set(open, false)),
				Effect.andThen(Ref.getAndUpdate(downs, (count) => count + 1)),
				Effect.flatMap((count) =>
					Effect.sleep(Math.min(FIRST_RECONNECT * 2 ** count, LONGEST_RECONNECT)),
				),
				Effect.forever,
			)
			const poll = Effect.gen(function* () {
				yield* Effect.sleep(document.visibilityState === "hidden" ? POLL_GAP_HIDDEN : POLL_GAP)
				if (!(yield* Ref.get(open))) {
					yield* client.Pulse().pipe(Effect.flatMap(offer), Effect.ignoreCause)
				}
			}).pipe(Effect.forever)
			yield* Effect.forkScoped(socket)
			yield* Effect.forkScoped(poll)
		}),
	).pipe(Stream.changes)
})

/**
 * The workspace's pulse, as the screens ask for it. A service so that what carries it can
 * differ: the browser's socket here, and in a test whatever the test's world sends.
 */
export class Pulses extends Context.Service<Pulses, Stream.Stream<number>>()("kira/Pulses") {
	static readonly layer = Layer.effect(Pulses, pulses)
}
