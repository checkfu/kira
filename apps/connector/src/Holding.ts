import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import type * as Schedule from "effect/Schedule"
import type * as Scope from "effect/Scope"
import type { CoreError } from "./Core.ts"
import type { LineEnded } from "./Line.ts"

// Holding the line to Kira: herdr-core and the line are each got anew for every try, and whichever of
// the two goes first ends it. So a herdr-core that was stopped or put in its place by a newer one is
// started again, as a line that dropped is dialed again. Only a sign-in that is over ends it all.

/** This machine's sign-in is over: dialing again cannot help. */
export class SignedOut extends Data.TaggedError("SignedOut")<{ readonly message: string }> {}

/** What can go wrong in one try and be better in the next. */
interface Passing {
	readonly _tag: string
	readonly message: string
}

/** Whether another try may go better. */
const passes = <E extends Passing>(error: E | SignedOut): error is E => error._tag !== "SignedOut"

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
	/** when to try again */
	readonly again: Schedule.Schedule<unknown>
	readonly say: (line: string) => Effect.Effect<void>
}): Effect.Effect<
	never,
	CoreError | SignedOut,
	Exclude<R, Scope.Scope> | Exclude<RC, Scope.Scope>
> => {
	const once = Effect.gen(function* () {
		const mine = yield* core
		const { ended } = yield* start(mine)
		const { code, reason } = yield* Effect.raceFirst(ended, mine.lost)
		yield* say(`The line to Kira closed (${code}${reason === "" ? "" : `: ${reason}`}).`)
	}).pipe(
		Effect.scoped,
		Effect.catchIf(passes, (error) => say(error.message)),
	)
	return Effect.gen(function* () {
		// one that is not on this machine is said at once, to whoever started this: trying again is no help
		yield* Effect.scoped(core)
		yield* Effect.repeat(once, again)
		return yield* Effect.never
	})
}
