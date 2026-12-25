import * as Clock from "effect/Clock"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"

// The agent service away: what a failed call says of it, and how kira's clocks spare it, and each other.

/** What of a failed call tells whether the service was there. */
interface Failed {
	readonly status: number
	readonly unanswered?: true
	readonly kiras?: true
}

/** What stands before the service answers for it while it is down: 502 to 504, and the network's own 52x and 530. */
const isDown = (status: number): boolean =>
	(status >= 502 && status <= 504) || (status >= 520 && status <= 530)

/** Whether the service was not there to say yes or no: the same call may well do once it is back. */
export const isAway = (error: Failed): boolean =>
	error.kiras !== true && (error.unanswered === true || isDown(error.status))

/**
 * How many times in a row a try failed, with this failure. One that did not reach the service is not
 * one more: a service that was away for an hour has said no to nothing, so nobody is told that it keeps
 * failing, and it is tried again as soon after as a first failure is. One the service took and never
 * answered (504) is one more: that may be this one thing's own doing.
 */
export const failedAgain = (before: number, error: Failed): number =>
	error.unanswered === true && error.status !== 504 ? Math.max(1, before) : before + 1

/** Whether a call is made by a clock, in the ring that every other clock waits for. */
export const InRing = Context.Reference<boolean>("kira/HostAway/InRing", {
	defaultValue: () => false,
})

/** How many calls in a row go unanswered before the clocks take the service to be away. */
const AWAY_AFTER = 3
/** How long the clocks then ask nothing: one call of theirs goes after that, to see. */
export const SPARED_FOR = 60_000

/**
 * Holds the clocks' calls back while the service is away. A ring runs its clocks one after another, and
 * each call may wait most of a minute for an answer: with much on the service, one ring would last many
 * minutes, and what needs no service (a schedule, a backup) would wait for it. So after a few calls in a
 * row that nobody answered, a clock's call fails at once as `away` for a minute; then one goes, and its
 * answer lets the rest go again. A call a person waits for is always made.
 */
export const makeSparing = <E extends Failed>(away: E) => {
	let missed = 0
	let sparedUntil = 0
	return <A, R>(call: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
		Effect.gen(function* () {
			if (missed >= AWAY_AFTER && (yield* InRing)) {
				const now = yield* Clock.currentTimeMillis
				if (now < sparedUntil) {
					return yield* Effect.fail(away)
				}
				sparedUntil = now + SPARED_FOR
			}
			const answered = yield* call.pipe(
				Effect.tapError((error) =>
					Effect.map(Clock.currentTimeMillis, (now) => {
						missed = isAway(error) ? missed + 1 : 0
						sparedUntil = now + SPARED_FOR
					}),
				),
			)
			missed = 0
			return answered
		})
}
