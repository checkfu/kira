import { Effect, Fiber } from "effect"

// A command's run belongs to the component that issued it and ends with it. Most changes are
// asked for by a page that stays to hear the answer; a few are asked for as the page goes: an
// inbox row followed to another page marks its notice read in the same click. On the network the
// answer comes after the page is gone, so the call was cut and the change never landed.

/**
 * A change that must land though the page that asked for it is gone before the answer. The call
 * runs on a fiber of its own, which the page's leaving cannot cut, and `after` (the reads it
 * changes, read again) runs there once it lands: a run cut short applies no `invalidates`. A
 * page still showing hears the answer as before.
 */
export const outliving = <A, E, R, R2>(
	call: Effect.Effect<A, E, R>,
	after: Effect.Effect<void, never, R2>,
) =>
	call.pipe(
		Effect.tap(() => after),
		Effect.forkDetach,
		Effect.flatMap(Fiber.join),
	)
