import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Duration from "effect/Duration"
import * as Schedule from "effect/Schedule"
import type * as Scope from "effect/Scope"
import type { KiraError } from "./Bridge.ts"
import type { CoreError } from "./Core.ts"
import type { LineEnded } from "./Line.ts"

// Holding the line to kira: herdr-core and the line are each got anew for every try, and whichever of
// the two goes first ends it. So a herdr-core that was stopped or put in its place by a newer one is
// started again, as a line that dropped is dialed again. Only a sign-in that is over ends it all.

/** This machine's sign-in is over: dialing again cannot help. */
export class SignedOut extends Data.TaggedError("SignedOut")<{ readonly message: string }> {}

/**
 * What a first call kira refused means for this try: a sign-in that is over (401) ends them all; one
 * kira refused for a reason that may pass (403: a workspace nobody has started yet, say) says why and
 * is made again; an answer not heard, or any other, leaves the try to go on.
 */
export const refusedFirst = (
	failure: KiraError,
	signedOut: string,
): SignedOut | KiraError | undefined =>
	failure.status === 401
		? new SignedOut({ message: signedOut })
		: failure.status === 403
			? failure
			: undefined

/** The line went too soon to be counted as one that held: the next try waits longer. */
export class Dropped extends Data.TaggedError("Dropped")<{ readonly message: string }> {}

/** How long a line has to be up for the waits to start from the shortest again. */
export const STEADY = Duration.minutes(1)

/** When to dial again: soon, then later each time up to a minute, and not all machines at once. */
export const REDIAL = Schedule.min([
	Schedule.exponential("1 second"),
	Schedule.spaced("60 seconds"),
]).pipe(Schedule.jittered)

/** What can go wrong in one try and be better in the next. */
interface Passing {
	readonly _tag: string
	readonly message: string
}

/** Whether another try may go better. */
const passes = (error: Passing): boolean => error._tag !== "SignedOut"

export const holding = <
	C extends { readonly lost: Effect.Effect<never, CoreError> },
	E extends Passing,
	R,
	RC,
>({
	core,
	start,
	again,
	say,
}: {
	/** herdr-core, for one try */
	readonly core: Effect.Effect<C, CoreError, RC>
	/** Dials, and answers once the line is up; `ended` settles when it goes or is of no more use. */
	readonly start: (
		core: C,
	) => Effect.Effect<{ readonly ended: Effect.Effect<LineEnded, E> }, E | SignedOut, R>
	/** when to try again after a try that failed, or a line that soon went; one that ends, ends it all */
	readonly again: Schedule.Schedule<unknown>
	readonly say: (line: string) => Effect.Effect<void>
}): Effect.Effect<
	never,
	E | CoreError | Dropped | SignedOut,
	Exclude<R, Scope.Scope> | Exclude<RC, Scope.Scope>
> => {
	const once = Effect.gen(function* () {
		const mine = yield* core
		const { ended } = yield* start(mine)
		const [up, { code, reason }] = yield* Effect.timed(Effect.raceFirst(ended, mine.lost))
		const message = `The line to kira closed (${code}${reason === "" ? "" : `: ${reason}`}).`
		if (Duration.isLessThan(up, STEADY)) {
			return yield* new Dropped({ message })
		}
		return yield* say(message)
	}).pipe(
		Effect.scoped,
		// a sign-in that is over is said once, by the program as it ends
		Effect.tapError((error) => (passes(error) ? say(error.message) : Effect.void)),
		Effect.retry({ schedule: again, while: passes }),
	)
	return Effect.gen(function* () {
		// one that is not on this machine is said at once, to whoever started this: trying again is no help
		yield* Effect.scoped(core)
		return yield* Effect.forever(Effect.andThen(once, Effect.sleep("1 second")))
	})
}
