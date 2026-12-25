import type { Cause } from "effect"
import { Clock, Context, Effect, Layer, Option, PubSub, Queue, Ref, Schema, Stream } from "effect"
import { BotAtWork } from "@kira/board/AtWork"
import { POINT_GAP_MS } from "@kira/board/LiveLine"
import { AppCommand } from "./AppCommand.ts"
import { KiraClient } from "./Kira.ts"
import { waitToRetry } from "./RetryWait.ts"

/** Where open pages hold their WebSocket: it sends the last change's number as text when it moves. */
export const LIVE_PATH = "/api/live"

/** Waits before connecting again: doubling from the first to the longest. */
const FIRST_RECONNECT = 1000
const LONGEST_RECONNECT = 30_000
/** While the socket is down, how often the page asks for the pulse instead. */
const POLL_GAP = 3000
const POLL_GAP_HIDDEN = 20_000

/** The workspace changed: the number of its last change, and the calls whose answers stand as they were. */
export interface Pulse {
	readonly pulse: number
	/** none where it is not known: then everything is read again */
	readonly kept: ReadonlyArray<string>
}
/** A change as the workspace says it: what is kept is so for a page that had heard of `since`. */
const Moved = Schema.Struct({
	pulse: Schema.Int,
	since: Schema.Int,
	kept: Schema.Array(Schema.String),
})
export type Moved = typeof Moved.Type
/** A pulse on its own, or a change with what it left. */
const movedIn = (data: unknown): number | Moved | undefined => {
	if (typeof data !== "string") {
		return undefined
	}
	if (data.startsWith("{")) {
		return data.includes('"kept"')
			? Option.getOrUndefined(Schema.decodeOption(Schema.fromJsonString(Moved))(data))
			: undefined
	}
	const pulse = Number(data)
	return Number.isSafeInteger(pulse) ? pulse : undefined
}

/**
 * Each change once, as it comes, however many times it is said. One that does not follow on from
 * the last this page heard of may have others before it, so nothing is known to be kept.
 */
export const heard = <E, R>(
	said: Stream.Stream<number | Moved, E, R>,
): Stream.Stream<Pulse, E, R> =>
	said.pipe(
		Stream.map((each) => (typeof each === "number" ? { pulse: each } : each)),
		Stream.changesWith((a, b) => a.pulse === b.pulse),
		Stream.mapAccum(
			() => Option.none<number>(),
			(last, each) => [
				Option.some(each.pulse),
				[
					{
						pulse: each.pulse,
						kept: "kept" in each && Option.contains(last, each.since) ? each.kept : [],
					},
				],
			],
		),
	)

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
/** A message in a home's thread was saved: the workspace's nudge to the pages on that home. */
const Nudge = Schema.Struct({ here: Schema.String, thread: Schema.String })
const nudgeIn = (data: unknown): string | undefined =>
	typeof data === "string" && data.startsWith("{") && data.includes('"thread"')
		? Schema.decodeOption(Schema.fromJsonString(Nudge))(data).pipe((found) =>
				found._tag === "Some" ? found.value.thread : undefined,
			)
		: undefined
/** An agent asked what only an open page knows of a record: the look to answer (kira/Looks.ts). */
const Look = Schema.Struct({ here: Schema.String, look: Schema.String })
const lookIn = (data: unknown): typeof Look.Type | undefined =>
	typeof data === "string" && data.startsWith("{") && data.includes('"look"')
		? Schema.decodeOption(Schema.fromJsonString(Look))(data).pipe((found) =>
				found._tag === "Some" ? found.value : undefined,
			)
		: undefined
/** A bot changed the record, or said it is done with it. */
const workIn = (data: unknown): BotAtWork | undefined =>
	typeof data === "string" && data.startsWith("{") && data.includes('"bot"')
		? Schema.decodeOption(Schema.fromJsonString(BotAtWork))(data).pipe((found) =>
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
	/** the path this page has in front of its person; null while it is hidden */
	front: string | null
	readonly told: PubSub.PubSub<Told>
	readonly points: PubSub.PubSub<typeof Point.Type>
	readonly paced: Paced
	/** the homes whose threads the workspace says changed, as it says so */
	readonly threads: PubSub.PubSub<string>
	/** the looks this page is asked to answer, as the workspace asks */
	readonly looks: PubSub.PubSub<typeof Look.Type>
	/** what bots do to the record, as the workspace says it */
	readonly works: PubSub.PubSub<BotAtWork>
}

/** A page's points, paced: when the last went, and the latest held back to go after it. */
export interface Paced {
	last: number
	held: { readonly id: string; readonly said: string } | null
	timer: ReturnType<typeof setTimeout> | null
}

/** What pacing needs of the line: where to send, and which record the page is on. */
interface PointLine {
	readonly socket: { readonly send: (said: string) => void } | null
	readonly here: string | null
	readonly paced: Paced
}

const sayHere = (line: Line) => {
	try {
		line.socket?.send(JSON.stringify({ here: line.here }))
	} catch {
		// a socket on its way down: the next one says it
	}
}

const sayFront = (line: Line) => {
	try {
		line.socket?.send(JSON.stringify({ front: line.front }))
	} catch {
		// a socket on its way down: the next one says it
	}
}

const sendPoint = (line: PointLine, said: string) => {
	try {
		line.socket?.send(said)
	} catch {
		// a socket on its way down: the next move says it
	}
}

/**
 * Sends a point now, or holds it back until POINT_GAP_MS after the last one went: the room drops
 * what goes past its limit, and a point held back is replaced by a later one, so the last place
 * a gesture reached always arrives.
 */
export const pointPaced = (line: PointLine, id: string, said: string, now: number) => {
	const paced = line.paced
	const wait = paced.last + POINT_GAP_MS - now
	if (wait <= 0 && paced.timer === null) {
		paced.last = now
		sendPoint(line, said)
		return
	}
	paced.held = { id, said }
	if (paced.timer === null) {
		paced.timer = setTimeout(
			() => {
				paced.timer = null
				const held = paced.held
				paced.held = null
				// said only while the page is still on the record it was said for
				if (held !== null && line.here === held.id) {
					paced.last = Date.now()
					sendPoint(line, held.said)
				}
			},
			Math.max(0, wait),
		)
	}
}

const offerTo = (queue: Queue.Queue<number | Moved, Cause.Done>) => (pulse: number | Moved) =>
	Effect.sync(() => Queue.offerUnsafe(queue, pulse))

/** One connection's pulses, ending when the socket closes. */
const connection = (url: string, opened: Effect.Effect<void>, line: Line) =>
	Stream.callback<number | Moved>((queue) =>
		Effect.acquireRelease(
			Effect.sync(() => {
				const socket = new WebSocket(url)
				socket.addEventListener("open", () => {
					line.socket = socket
					if (line.here !== null) {
						sayHere(line)
					}
					if (line.front !== null) {
						sayFront(line)
					}
					Effect.runFork(opened)
				})
				socket.addEventListener("message", (event) => {
					const pulse = movedIn(event.data)
					if (pulse !== undefined) {
						Queue.offerUnsafe(queue, pulse)
						return
					}
					const point = pointIn(event.data)
					if (point !== undefined) {
						Effect.runFork(PubSub.publish(line.points, point))
						return
					}
					const nudged = nudgeIn(event.data)
					if (nudged !== undefined) {
						Effect.runFork(PubSub.publish(line.threads, nudged))
						return
					}
					const look = lookIn(event.data)
					if (look !== undefined) {
						Effect.runFork(PubSub.publish(line.looks, look))
						return
					}
					const work = workIn(event.data)
					if (work !== undefined) {
						Effect.runFork(PubSub.publish(line.works, work))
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
 * The workspace's pulse: the number of its last change, each time it moves, and what that left.
 * It comes over a WebSocket to the workspace, through the gate like every
 * call to /api; while the socket is down the page asks for it now and then,
 * so a list is never stale for long. A number may come more than once.
 */
const pulses = (line: Line) =>
	Effect.gen(function* () {
		const client = yield* KiraClient
		const url = `${location.protocol === "https:" ? "wss:" : "ws:"}//${location.host}${LIVE_PATH}`
		return Stream.callback<number | Moved>((queue) =>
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
						waitToRetry(Math.min(FIRST_RECONNECT * 2 ** count, LONGEST_RECONNECT)),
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
		).pipe(heard)
	})

/** The page's one line to the workspace, shared by the pulse and by who is here. */
class LiveLine extends Context.Service<LiveLine, Line>()("kira/LiveLine") {
	static readonly layer = Layer.effect(
		LiveLine,
		Effect.map(
			Effect.all([
				PubSub.unbounded<Told>(),
				PubSub.sliding<typeof Point.Type>(256),
				PubSub.sliding<string>(64),
				PubSub.sliding<typeof Look.Type>(16),
				PubSub.sliding<BotAtWork>(64),
			]),
			([told, points, threads, looks, works]): Line => ({
				socket: null,
				here: null,
				front: null,
				told,
				points,
				threads,
				looks,
				works,
				paced: { last: 0, held: null, timer: null },
			}),
		),
	)
}

/**
 * The workspace's pulse, as the screens ask for it. A service so that what carries it can
 * differ: the browser's socket here, and in a test whatever the test's world sends.
 */
export class Pulses extends Context.Service<Pulses, Stream.Stream<Pulse>>()("kira/Pulses") {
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
		 * Says which path this page has in front of its person, or null while it is hidden: what they are
		 * looking at is not also sent to their devices.
		 */
		readonly front: (path: string | null) => Effect.Effect<void>
		/**
		 * Says where this page points on the record it is on: any small JSON value, the page's own
		 * shape (a doc's caret, a canvas's pointer), or null for nowhere. Said only while `on(id)`
		 * runs; the workspace passes it to the others there and keeps nothing.
		 */
		readonly point: (id: string, at: unknown) => Effect.Effect<void>
		/** Where the others on the record point, each time one of them moves. */
		readonly points: (id: string) => Stream.Stream<Pointed>
		/**
		 * Each time a message in this home's thread is saved, by anyone: heard only while this page
		 * is on the home (`on(id)`, here or by another part of the page), and only as a nudge to
		 * read the thread again, never the message itself.
		 */
		readonly nudges: (id: string) => Stream.Stream<void>
		/** Each look an agent asks of this page while it is on the record: the id to answer it by. */
		readonly looks: (id: string) => Stream.Stream<string>
		/** Each time a bot changes the record this page is on, or says it is done with it. */
		readonly works: (id: string) => Stream.Stream<BotAtWork>
	}
>()("kira/Presence") {
	static readonly layer = Layer.effect(
		Presence,
		Effect.map(LiveLine, (line) => ({
			front: (path: string | null) =>
				Effect.sync(() => {
					if (line.front !== path) {
						line.front = path
						sayFront(line)
					}
				}),
			point: (id: string, at: unknown) =>
				Effect.flatMap(Clock.currentTimeMillis, (now) =>
					Effect.sync(() => {
						if (line.here === id) {
							pointPaced(line, id, JSON.stringify({ at: at ?? null }), now)
						}
					}),
				),
			nudges: (id: string) =>
				Stream.fromPubSub(line.threads).pipe(
					Stream.filter((thread) => thread === id),
					Stream.map(() => undefined),
				),
			looks: (id: string) =>
				Stream.fromPubSub(line.looks).pipe(
					Stream.filter((look) => look.here === id),
					Stream.map(({ look }) => look),
				),
			works: (id: string) =>
				Stream.fromPubSub(line.works).pipe(Stream.filter((work) => work.here === id)),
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
export class PointAt extends AppCommand.Service<PointAt>()("kira/PointAt", {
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
