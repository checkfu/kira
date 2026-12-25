import { LINE_REPLACED } from "@kira/wire/Machine"
import * as Data from "effect/Data"
import * as Effect from "effect/Effect"
import * as Duration from "effect/Duration"
import * as Schedule from "effect/Schedule"
import type * as Scope from "effect/Scope"
import type { KiraError } from "./Bridge.ts"
import type { LineEnded } from "./Line.ts"

// Holding the line to kira: the line is got anew for every try. A line that dropped is dialed
// again, a little later each time. Only a sign-in that is over, a connector too old, or another that
// took this one's place ends it all.

/** This machine's sign-in is over: dialing again cannot help. */
export class SignedOut extends Data.TaggedError("SignedOut")<{ readonly message: string }> {}

/** This connector is older than kira takes: only updating it helps. */
class TooOld extends Data.TaggedError("TooOld")<{ readonly message: string }> {}

/**
 * Another connector dialed in as this machine. Each would take the line back from the other for as long
 * as both run, with agents of both in the same folders, so this one ends.
 */
class Replaced extends Data.TaggedError("Replaced")<{ readonly message: string }> {}
const REPLACED =
	"This connector stopped, since another one is running for this machine. Stop the other one, then start this one again."

/**
 * What a first call kira refused means for this try: a sign-in that is over (401), or a
 * connector too old for this kira (426), ends them all; one
 * kira refused for a reason that may pass (403: a workspace nobody has started yet, say) says why and
 * is made again; an answer not heard, or any other, leaves the try to go on.
 */
export const refusedFirst = (
	failure: KiraError,
	signedOut: string,
): SignedOut | TooOld | KiraError | undefined =>
	failure.status === 401
		? new SignedOut({ message: signedOut })
		: failure.status === 426
			? new TooOld({ message: failure.message })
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
const passes = ({ _tag }: Passing): boolean =>
	_tag !== "SignedOut" && _tag !== "TooOld" && _tag !== "Replaced"

export const holding = <E extends Passing, R>({
	start,
	again,
	say,
}: {
	/** Dials, and answers once the line is up; `ended` settles when it goes or is of no more use. */
	readonly start: () => Effect.Effect<
		{ readonly ended: Effect.Effect<LineEnded, E> },
		E | SignedOut | TooOld,
		R
	>
	/** when to try again after a try that failed, or a line that soon went; one that ends, ends it all */
	readonly again: Schedule.Schedule<unknown>
	readonly say: (line: string) => Effect.Effect<void>
}): Effect.Effect<never, E | Dropped | SignedOut | TooOld | Replaced, Exclude<R, Scope.Scope>> => {
	const once = Effect.gen(function* () {
		const { ended } = yield* start()
		const [up, { code, reason }] = yield* Effect.timed(ended)
		if (code === LINE_REPLACED) {
			return yield* new Replaced({ message: REPLACED })
		}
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
	return Effect.forever(Effect.andThen(once, Effect.sleep("1 second")))
}
