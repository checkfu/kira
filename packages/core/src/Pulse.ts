import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Queue from "effect/Queue"
import * as Ref from "effect/Ref"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"

/**
 * The pulse (spec §3, How a screen stays fresh): one small row per member
 * that moves when something they may see moved. A page reads its lists
 * again only when its pulse moved. The pulse room pushes it to each open
 * page; while a page's socket is down, the page asks for it.
 */

/** Where a page reaches the pulse: a WebSocket to the room, or a plain GET while the socket is down. */
export const PULSE_PATH = "/api/pulse"

/**
 * The member the gate fixed on a socket, set by the server on the request it
 * hands the room. Whatever a client sends in it is replaced.
 */
export const MEMBER_HEADER = "x-kira-member"

/**
 * One member's pulse: how far History has come for what they may see.
 * Every member sees every record until audiences land, so for now it is how
 * far History has come. It holds no record and nothing of another member's.
 */
export const Pulse = Schema.Struct({ history: Schema.Int })
export type Pulse = typeof Pulse.Type

export const samePulse = Schema.toEquivalence(Pulse)

/** A pulse as it travels: JSON text, on the socket and in a poll's answer. */
export const PulseJson = Schema.fromJsonString(Pulse)

/** Writes close together become one push: at most one push every 250 ms, 4 a second to a page. */
export const PUSH_GAP = 250

/** How often a page asks for its pulse while its socket is down: in front, and in the background. */
export const POLL_GAP = 3000
export const POLL_GAP_HIDDEN = 20_000

/** The wait before connecting again, doubling from the first to the longest while the socket stays down. */
const FIRST_RECONNECT = 1000
const LONGEST_RECONNECT = 30_000

/** What a pulse socket says: it is open, or here is the member's pulse. */
export type PulseSignal =
	| { readonly _tag: "Opened" }
	| { readonly _tag: "Pulsed"; readonly pulse: Pulse }

/** The socket closed or could not open, or a poll got no answer. */
export class PulseDown extends Data.TaggedError("PulseDown")<{ readonly cause: unknown }> {}

/** How a page reaches its pulse. The browser gives a WebSocket and a fetch; tests give fakes. */
export interface PulseLine<R = never> {
	/** One socket to the room, from connecting until it closes, when the stream ends or fails. */
	readonly connect: Stream.Stream<PulseSignal, PulseDown, R>
	/** The member's pulse, asked for once. */
	readonly read: Effect.Effect<Pulse, PulseDown, R>
	/** Whether the page is in the background. */
	readonly hidden: Effect.Effect<boolean, never, R>
}

/**
 * The member's pulse each time it moves. The room pushes it while the socket
 * is open. While the socket is closed the page connects again, and asks for
 * the pulse every 3 seconds (every 20 in the background) until the socket is
 * back, then stops asking (PollOnlyWhenPushIsDown). The first pulse is where
 * it stands now, not a move. Never fails: a failed read waits for the next.
 */
export const pulses = <R>(line: PulseLine<R>): Stream.Stream<Pulse, never, R> =>
	Stream.callback<Pulse, never, R>((queue) => {
		const offer = (pulse: Pulse) => Effect.sync(() => Queue.offerUnsafe(queue, pulse))
		return Effect.gen(function* () {
			const open = yield* Ref.make(false)
			const downs = yield* Ref.make(0)
			const socket = line.connect.pipe(
				Stream.runForEach((signal) =>
					signal._tag === "Opened"
						? Effect.andThen(Ref.set(open, true), Ref.set(downs, 0))
						: offer(signal.pulse),
				),
				Effect.ignoreCause,
				Effect.ensuring(Ref.set(open, false)),
				Effect.andThen(Ref.getAndUpdate(downs, (count) => count + 1)),
				Effect.flatMap((count) =>
					Effect.sleep(Math.min(FIRST_RECONNECT * 2 ** count, LONGEST_RECONNECT)),
				),
				Effect.forever,
			)
			const poll = Effect.gen(function* () {
				yield* Effect.sleep((yield* line.hidden) ? POLL_GAP_HIDDEN : POLL_GAP)
				if (!(yield* Ref.get(open))) {
					yield* line.read.pipe(Effect.flatMap(offer), Effect.ignoreCause)
				}
			}).pipe(Effect.forever)
			yield* Effect.forkScoped(socket)
			yield* Effect.forkScoped(poll)
		})
	}).pipe(Stream.changesWith(samePulse))
