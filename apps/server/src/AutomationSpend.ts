import * as Effect from "effect/Effect"
import type { WholeRun } from "./AutomationBranches.ts"
import type { Checkfu, CheckfuRun, OfRun } from "./Checkfu.ts"
import { faultOf } from "./HostWhy.ts"

// What a run of an automation spent. The agent service prices each model request as it is made,
// from its model's own price, and keeps it on the session that made it: an agent step's session is
// asked for that. What a step asks of a model with no session (an If's question, a check before an
// outward step) comes with its tokens and no price, and so do requests of a model the service has
// no price for: those are counted at one stated rate.
//
// The prices newer releases list with their models can't take its place: a step doesn't say which
// model it asked, and a session's requests are priced from that same list already.

/** What was spent: its tokens, and its cost in millionths of a dollar. */
export interface Spend {
	readonly tokens: number
	readonly micros: number
}
export const NOTHING: Spend = { tokens: 0, micros: 0 }

/** What a session spent, and whether the service had a price for every request it made. */
export interface SessionSpend extends Spend {
	readonly priced: boolean
}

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

/** What to count for a session read to have spent so much: see `spendsOf`. */
type Most = (session: string, micros: number) => number

/** What a session spent, counted as `most` says. One that can't be read just now is logged. */
const ofSession = (
	checkfu: Pick<Checkfu, "sessionSpend">,
	session: string,
	about: { readonly run: string; readonly step?: string },
	most: Most,
): Effect.Effect<Spend & { readonly priced: boolean | null }> =>
	checkfu.sessionSpend(session).pipe(
		Effect.catch((error) =>
			Effect.as(
				Effect.logWarning("automations: what a step spent could not be read", {
					...about,
					...faultOf(error),
				}),
				{ ...NOTHING, priced: null },
			),
		),
		Effect.map((spend) => ({ ...spend, micros: most(session, spend.micros) })),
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
	most: Most = (_, micros) => micros,
): Effect.Effect<ReadonlyArray<Spend>> =>
	Effect.forEach(
		run.steps,
		(step, at) => {
			const session = step.session_id
			const counted =
				session !== undefined &&
				!run.steps.slice(at + 1).some((later) => later.session_id === session)
			return counted
				? Effect.map(ofSession(checkfu, session, { run: run.id, step: step.node }, most), (spend) =>
						plus(ownOf(step), spend),
					)
				: Effect.succeed(ownOf(step))
		},
		{ concurrency: 4 },
	)

/** A cent in millionths of a dollar. */
const CENT = 10_000

/** A run's whole spend in cents, as its budget is: any part of a cent counts as one. */
export const centsOf = (spends: ReadonlyArray<Spend>): number =>
	Math.ceil(sum(spends).micros / CENT)

/** A session still at work, and what it spent so far. */
export interface Worked extends OfRun {
	readonly micros: number
	/** every request so far had a price; null when that could not be read just now */
	readonly priced: boolean | null
}

/** What a whole run spent so far: its steps, its branches' and those still at work. */
export interface RunSpend {
	readonly micros: number
	/** the same in cents, as its budget is */
	readonly cents: number
	readonly working: ReadonlyArray<Worked>
}

/** Reads what a whole run spent so far. `most` is as for `spendsOf`. */
export const spentBy = (
	checkfu: Pick<Checkfu, "sessionSpend">,
	run: WholeRun,
	most: Most,
): Effect.Effect<RunSpend> =>
	Effect.gen(function* () {
		const steps = yield* spendsOf(checkfu, run, most)
		const working = yield* Effect.forEach(
			run.working,
			(session) =>
				Effect.map(ofSession(checkfu, session.id, { run: run.id }, most), (spend) => ({
					...session,
					...spend,
				})),
			{ concurrency: 4 },
		)
		const all = [...steps, ...working]
		return { micros: sum(all).micros, cents: centsOf(all), working }
	})

/**
 * The limit each session at work is to be told, where it is not the one it has: what the run's
 * budget leaves once all else the run spent is taken off. The host then stops the session itself,
 * between one request and the next.
 *
 * A limited session is refused every request once one had no price, and a request whose provider
 * failed has none. So a limit is told only where it is near enough to matter, from half the budget
 * on, and only to a session whose requests all had a price; one that met a request without loses
 * it. Kira counts that one's spend at the stated rate, as it does every session's.
 */
export const limitsFor = (
	spend: RunSpend,
	budget: number,
): ReadonlyArray<{ readonly session: string; readonly limit: number | null }> => {
	const most = budget * CENT
	return spend.working.flatMap(({ id, micros, priced, limit: told }) => {
		if (priced === null) {
			return []
		}
		const near = spend.micros >= most / 2
		const limit = priced && near ? Math.max(0, Math.floor(most - (spend.micros - micros))) : null
		return limit === told ? [] : [{ session: id, limit }]
	})
}
