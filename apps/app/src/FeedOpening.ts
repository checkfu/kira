import { Array as Arr, Clock, Duration, Effect, Exit, Fiber, Option, Stream } from "effect"
import type { Cause } from "effect"
import type { NonEmptyReadonlyArray } from "effect/Array"

// A feed opens on all it already holds: a long conversation is read to the page in a stream of
// stretches, and drawn stretch by stretch it builds up under the reader's eyes while the view
// scrolls to follow it. What a feed tells a page is all that was heard so far, each telling
// replacing the one before, so the stretches of an opening can be held back until it goes quiet and
// told as one, losing nothing. What comes after is told as it comes.

/** The next of what a stream tells, or its end: how a pull answers. */
type Told<A, E> = Effect.Effect<NonEmptyReadonlyArray<A>, E | Cause.Done<void>>

/**
 * `self`, whose first telling waits for the opening to go quiet (`quiet`) or to have gone on for
 * `most`, and is then the last of all it said; every telling after that goes on as it comes. For a
 * stream whose each element holds all the ones before it.
 */
const openedAtOnce = <A, E>(
	self: Stream.Stream<A, E>,
	quiet: Duration.Input,
	most: Duration.Input,
): Stream.Stream<A, E> =>
	Stream.transformPull(self, (pull: Told<A, E>) =>
		Effect.sync(() => {
			const quietMs = Duration.toMillis(Duration.fromInputUnsafe(quiet))
			const mostMs = Duration.toMillis(Duration.fromInputUnsafe(most))
			/** where the opening stands: not begun, or over, with what it has left to tell */
			let opening:
				| { readonly _tag: "Waiting" }
				| { readonly _tag: "Over" }
				| {
						readonly _tag: "Left"
						readonly fiber: Fiber.Fiber<NonEmptyReadonlyArray<A>, E | Cause.Done<void>>
				  }
				| { readonly _tag: "Ended"; readonly how: Cause.Cause<E | Cause.Done<void>> } = {
				_tag: "Waiting",
			}
			const settle = Effect.gen(function* () {
				let held = yield* pull
				// the most is counted from the first telling: a feed may be slow to say anything
				const began = yield* Clock.currentTimeMillis
				while (true) {
					const left = mostMs - ((yield* Clock.currentTimeMillis) - began)
					if (left <= 0) {
						return held
					}
					const fiber = yield* Effect.forkChild(pull)
					const heard = yield* Fiber.await(fiber).pipe(
						Effect.timeoutOption(Math.min(quietMs, left)),
					)
					if (Option.isNone(heard)) {
						// quiet: what the pull is still to bring is told next
						opening = { _tag: "Left", fiber }
						return held
					}
					if (Exit.isFailure(heard.value)) {
						opening = { _tag: "Ended", how: heard.value.cause }
						return held
					}
					held = heard.value.value
				}
			})
			return Effect.gen(function* () {
				switch (opening._tag) {
					case "Over": {
						return yield* pull
					}
					case "Left": {
						const { fiber } = opening
						opening = { _tag: "Over" }
						return yield* Fiber.join(fiber)
					}
					case "Ended": {
						const { how } = opening
						opening = { _tag: "Over" }
						return yield* Effect.failCause(how)
					}
					case "Waiting": {
						// the first telling, which is the last of what the opening said
						const held = yield* settle
						if (opening._tag === "Waiting") {
							opening = { _tag: "Over" }
						}
						return [Arr.lastNonEmpty(held)] as const
					}
				}
			})
		}),
	)

/** How long a feed that is opening must say nothing for its page to draw what it has said. */
const OPENING_QUIET = "250 millis"
/** The longest a feed that opens is held, however it goes on: then it is told as it comes. */
const OPENING_MOST = "2 seconds"

/** A feed a page opens on: what it holds is told once it has been read, and the rest as it comes. */
export const feedOpened = <A, E>(feed: Stream.Stream<A, E>): Stream.Stream<A, E> =>
	openedAtOnce(feed, OPENING_QUIET, OPENING_MOST)
