import { Command } from "effect/ui"
import type { Cause } from "effect"
import { Context, Effect, Layer, PubSub, Queue, Ref, Schema, Stream } from "effect"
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

/** Who is on a record, as the workspace tells the pages that have it open. */
const Told = Schema.Struct({ here: Schema.String, people: Schema.Array(Schema.String) })
type Told = typeof Told.Type
/** Where someone else on a record points, as the workspace passes it on; null when they stop. */
const Point = Schema.Struct({
	here: Schema.String,
	from: Schema.String,
	tab: Schema.Finite,
	at: Schema.Unknown,
})
/** One other page's point on a record: whose it is, which of their tabs, and the value they sent. */
export interface Pointed {
	readonly from: string
	readonly tab: number
	/** what that page sent, its own shape; null when it points nowhere now */
	readonly at: unknown
}
const pointIn = (data: unknown): typeof Point.Type | undefined =>
	typeof data === "string" && data.startsWith("{") && data.includes('"from"')
		? Schema.decodeOption(Schema.fromJsonString(Point))(data).pipe((found) =>
				found._tag === "Some" ? found.value : undefined,
			)
		: undefined
const toldIn = (data: unknown): Told | undefined =>
	typeof data === "string" && data.startsWith("{")
		? Schema.decodeOption(Schema.fromJsonString(Told))(data).pipe((found) =>
				found._tag === "Some" ? found.value : undefined,
			)
		: undefined

/**
 * What the page's one socket carries besides the pulse: where this page is, said to the
 * workspace, and who the workspace says is there. Held here because the socket comes and goes:
 * where the page is is said again each time one opens.
 */
interface Line {
	socket: WebSocket | null
	here: string | null
	readonly told: PubSub.PubSub<Told>
	readonly points: PubSub.PubSub<typeof Point.Type>
}

const sayHere = (line: Line) => {
	try {
		line.socket?.send(JSON.stringify({ here: line.here }))
	} catch {
		// a socket on its way down: the next one says it
	}
}

const offerTo = (queue: Queue.Queue<number, Cause.Done>) => (pulse: number) =>
	Effect.sync(() => Queue.offerUnsafe(queue, pulse))

/** One connection's pulses, ending when the socket closes. */
const connection = (url: string, opened: Effect.Effect<void>, line: Line) =>
	Stream.callback<number>((queue) =>
		Effect.acquireRelease(
			Effect.sync(() => {
				const socket = new WebSocket(url)
				socket.addEventListener("open", () => {
					line.socket = socket
					if (line.here !== null) {
						sayHere(line)
					}
					Effect.runFork(opened)
				})
				socket.addEventListener("message", (event) => {
					const pulse = pulseIn(event.data)
					if (pulse !== undefined) {
						Queue.offerUnsafe(queue, pulse)
						return
					}
					const point = pointIn(event.data)
					if (point !== undefined) {
						Effect.runFork(PubSub.publish(line.points, point))
						return
					}
					const told = toldIn(event.data)
					if (told !== undefined) {
						Effect.runFork(PubSub.publish(line.told, told))
					}
				})
				// An error is followed by a close: either way the socket is down.
				socket.addEventListener("close", () => {
					if (line.socket === socket) {
						line.socket = null
					}
					Queue.endUnsafe(queue)
				})
				// A page on its way out (closed, loaded anew, or kept for the back button) says so
				// with a close of its own: the workspace then tells the others at once, rather
				// than when it notices the line is dead. A page brought back connects again.
				const leave = () => socket.close()
				window.addEventListener("pagehide", leave)
				return { socket, leave }
			}),
			({ socket, leave }) =>
				Effect.sync(() => {
					window.removeEventListener("pagehide", leave)
					socket.close()
				}),
		),
	)

/**
 * The workspace's pulse: the number of its last change, each time it moves.
 * It comes over a WebSocket to the workspace, through the gate like every
 * call to /api; while the socket is down the page asks for it now and then,
 * so a list is never stale for long. A number may come more than once.
 */
const pulses = (line: Line) =>
	Effect.gen(function* () {
		const client = yield* KiraClient
		const url = `${location.protocol === "https:" ? "wss:" : "ws:"}//${location.host}${LIVE_PATH}`
		return Stream.callback<number>((queue) =>
			Effect.gen(function* () {
				const offer = offerTo(queue)
				const open = yield* Ref.make(false)
				const downs = yield* Ref.make(0)
				const opened = Effect.andThen(Ref.set(open, true), Ref.set(downs, 0))
				const socket = connection(url, opened, line).pipe(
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

/** The page's one line to the workspace, shared by the pulse and by who is here. */
class LiveLine extends Context.Service<LiveLine, Line>()("kira/LiveLine") {
	static readonly layer = Layer.effect(
		LiveLine,
		Effect.map(
			Effect.all([PubSub.unbounded<Told>(), PubSub.sliding<typeof Point.Type>(256)]),
			([told, points]): Line => ({ socket: null, here: null, told, points }),
		),
	)
}

/**
 * The workspace's pulse, as the screens ask for it. A service so that what carries it can
 * differ: the browser's socket here, and in a test whatever the test's world sends.
 */
export class Pulses extends Context.Service<Pulses, Stream.Stream<number>>()("kira/Pulses") {
	static readonly layer = Layer.effect(Pulses, Effect.flatMap(LiveLine, pulses)).pipe(
		Layer.provide(LiveLine.layer),
	)
}

/**
 * Who else has a record open. `on(id)` says this page is on the record for as long as the
 * stream runs, and gives the people there (this person among them) each time that changes. It
 * knows nothing of what the id names: a doc's page and a design file's canvas ask alike. It
 * rides the socket the pulse comes over, so it is as live as that is, and nothing of it is kept.
 */
export class Presence extends Context.Service<
	Presence,
	{
		readonly on: (id: string) => Stream.Stream<ReadonlyArray<string>>
		/**
		 * Says where this page points on the record it is on: any small JSON value, the page's own
		 * shape (a doc's caret, a canvas's pointer), or null for nowhere. Said only while `on(id)`
		 * runs; the workspace passes it to the others there and keeps nothing.
		 */
		readonly point: (id: string, at: unknown) => Effect.Effect<void>
		/** Where the others on the record point, each time one of them moves. */
		readonly points: (id: string) => Stream.Stream<Pointed>
	}
>()("kira/Presence") {
	static readonly layer = Layer.effect(
		Presence,
		Effect.map(LiveLine, (line) => ({
			point: (id: string, at: unknown) =>
				Effect.sync(() => {
					if (line.here !== id) {
						return
					}
					try {
						line.socket?.send(JSON.stringify({ at: at ?? null }))
					} catch {
						// a socket on its way down: the next move says it
					}
				}),
			points: (id: string) =>
				Stream.fromPubSub(line.points).pipe(
					Stream.filter((point) => point.here === id),
					Stream.map(({ from, tab, at }): Pointed => ({ from, tab, at })),
				),
			on: (id: string) =>
				Stream.fromPubSub(line.told).pipe(
					Stream.filter((told) => told.here === id),
					Stream.map((told) => told.people),
					Stream.onStart(
						Effect.sync(() => {
							line.here = id
							sayHere(line)
						}),
					),
					// leaving says so, unless the page is already on another record
					Stream.ensuring(
						Effect.sync(() => {
							if (line.here === id) {
								line.here = null
								sayHere(line)
							}
						}),
					),
				),
		})),
	).pipe(Layer.provide(LiveLine.layer))
}

/** Says where this page points on a record to the others there: `Presence.point`, as a command. */
export class PointAt extends Command.Service<PointAt>()("kira/PointAt", {
	args: { id: Schema.String, at: Schema.Unknown },
	success: Schema.Void,
	error: Schema.Never,
}) {
	static readonly layer = this.toLayer(
		Effect.map(
			Effect.service(Presence),
			(presence) =>
				({ id, at }) =>
					presence.point(id, at),
		),
	)
}
