import type { Effect } from "effect"

/**
 * An app made by `createApp` leaves what its pages need open in its type (`unknown`), since any
 * page may ask for any service. A test that draws the whole app has to say its layer meets them
 * all before it can run the play: this is the one place that is said. Drawing with a need unmet
 * still fails, at run time, naming the service.
 */
export const closed = <A, E>(effect: Effect.Effect<A, E, unknown>): Effect.Effect<A, E> =>
	effect as Effect.Effect<A, E>
