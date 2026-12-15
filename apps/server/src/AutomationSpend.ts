import * as Effect from "effect/Effect"
import type { Checkfu, CheckfuRun } from "./Checkfu.ts"
import { faultOf } from "./HostWhy.ts"

// What a run of an automation spent. The agent service prices each model request as it is made,
// from its model's own price, and keeps it on the session that made it: an agent step's session is
// asked for that. What a step asks of a model with no session (an If's question, a check before an
// outward step) comes with its tokens and no price, and so do requests of a model the service has
// no price for: those are counted at one stated rate.

/** What was spent: its tokens, and its cost in millionths of a dollar. */
export interface Spend {
	readonly tokens: number
	readonly micros: number
}
export const NOTHING: Spend = { tokens: 0, micros: 0 }

/** The rate where the service gives no price: dollars a million tokens, which is millionths a token. */
export const UNPRICED = { input: 3, output: 15 } as const

const plus = (one: Spend, other: Spend): Spend => ({
	tokens: one.tokens + other.tokens,
	micros: one.micros + other.micros,
})
const sum = (spends: ReadonlyArray<Spend>): Spend => spends.reduce(plus, NOTHING)

/** Tokens with no price, at the stated rate. */
export const unpriced = (input: number, output: number): Spend => ({
	tokens: input + output,
	micros: Math.ceil(input * UNPRICED.input + output * UNPRICED.output),
})

type HostStep = CheckfuRun["steps"][number]

/** What a step asked of a model itself: its own words, the check before it, and its criteria. */
const ownOf = (step: HostStep): Spend =>
	unpriced(
		(step.input_tokens ?? 0) +
			(step.guard?.input_tokens ?? 0) +
			(step.criteria ?? []).reduce((tokens, each) => tokens + (each.input_tokens ?? 0), 0),
		step.output_tokens ?? 0,
	)

/**
 * What each step of a run spent, in the run's order. A session more than one step worked in is
 * counted at the last of them. `most` is given each reading, nothing for a session that can't be read
 * or is gone, and answers what to count for it: a session's spend only goes up, so whoever kept an
 * earlier reading counts the higher. With none kept, each counts as it was read.
 */
export const spendsOf = (
	checkfu: Pick<Checkfu, "sessionSpend">,
	run: CheckfuRun,
	most: (session: string, micros: number) => number = (_, micros) => micros,
): Effect.Effect<ReadonlyArray<Spend>> =>
	Effect.forEach(
		run.steps,
		(step, at) => {
			const session = step.session_id
			const counted =
				session !== undefined &&
				!run.steps.slice(at + 1).some((later) => later.session_id === session)
			return counted
				? checkfu.sessionSpend(session).pipe(
						Effect.catch((error) =>
							Effect.as(
								Effect.logWarning("automations: what a step spent could not be read", {
									run: run.id,
									step: step.node,
									...faultOf(error),
								}),
								NOTHING,
							),
						),
						Effect.map((spend) =>
							plus(ownOf(step), { ...spend, micros: most(session, spend.micros) }),
						),
					)
				: Effect.succeed(ownOf(step))
		},
		{ concurrency: 4 },
	)

/** A run's whole spend in cents, as its budget is: any part of a cent counts as one. */
export const centsOf = (spends: ReadonlyArray<Spend>): number =>
	Math.ceil(sum(spends).micros / 10_000)
