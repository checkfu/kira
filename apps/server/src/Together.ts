import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"

/** What this needs of a Durable Object's storage. */
interface Storage {
	readonly transaction: <A>(work: () => Promise<A>) => Promise<A>
}

/** Thrown for the storage alone, so that it takes back what was written. */
const TAKEN_BACK = new Error("taken back")

/**
 * Runs `work`, which may wait for things, as one transaction of the object's database: all that it
 * writes, or none when it fails. The object does nothing else meanwhile.
 */
export const togetherIn =
	(storage: Storage) =>
	<A, E, R>(work: Effect.Effect<A, E, R>): Effect.Effect<A, E, R> =>
		Effect.flatMap(Effect.context<R>(), (context) =>
			Effect.promise(async () => {
				const came: Array<Exit.Exit<A, E>> = []
				try {
					await storage.transaction(async () => {
						const exit = await Effect.runPromiseExitWith(context)(work)
						came.push(exit)
						if (Exit.isFailure(exit)) {
							throw TAKEN_BACK
						}
					})
				} catch (error) {
					if (error !== TAKEN_BACK) {
						throw error
					}
				}
				return came
			}).pipe(Effect.flatMap(([exit]) => exit ?? Effect.die("the transaction ran nothing"))),
		)
