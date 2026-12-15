import * as Effect from "effect/Effect"
import type { Checkfu, CheckfuError, CheckfuRun, OfRun, WaitAt } from "./Checkfu.ts"
import { faultOf } from "./HostWhy.ts"

// A run's at-once branches. The agent service runs each branch as a run of its own inside the run:
// the run read plainly says nothing of what its branches did, only what they wait at. Here they are
// read and put where they belong, so what a run spent, changed and did counts all of it.

/** A run with its branches' steps in their place, and the sessions still at work. */
export interface WholeRun extends CheckfuRun {
	/** sessions of steps the host doesn't list yet: an agent step is listed once it is over */
	readonly working: ReadonlyArray<OfRun>
}

/** The most branches of one run that are read: the host reads no more of a run either. */
const BRANCHES_READ = 256

type Steps = CheckfuRun["steps"]

/** The longest answer kept apart that is read, in bytes: a longer one is shown by how it begins. */
const OUTPUT_READ = 256 * 1024

/** The branches these steps started, in the order they are written. */
const startedBy = (steps: Steps): ReadonlyArray<string> =>
	steps.flatMap((step) => Object.values(step.branch_runs ?? {}))

/** Steps with each branch's own after the step that started it, branches within branches too. */
const placed = (steps: Steps, branches: Map<string, Steps>): Steps =>
	steps.flatMap((step) => [
		step,
		...startedBy([step]).flatMap((id) => {
			const own = branches.get(id) ?? []
			// each branch has one place
			branches.delete(id)
			return placed(own, branches)
		}),
	])

/**
 * A run and all its branches did. A branch is found by the step that started it once that is over,
 * and before then by what it waits at and the sessions it opened. What can't be read just now is
 * left out and the log says so: a run's spend only goes up, so what was read before stands.
 *
 * The agent service keeps a step's answer of more than 2 KB apart from the run. With `outputs` each
 * is read too, for whoever shows them.
 */
export const wholeRun = (
	checkfu: Pick<Checkfu, "automationRun" | "runSessions" | "stepOutput">,
	run: CheckfuRun,
	{ outputs = false }: { readonly outputs?: boolean } = {},
): Effect.Effect<WholeRun> =>
	Effect.gen(function* () {
		const unread = (what: string) => (error: CheckfuError) =>
			Effect.logWarning(`automations: ${what} could not be read`, {
				run: run.id,
				...faultOf(error),
			})
		/** Steps with the answers kept apart put back, each read by its place among them. */
		const answered = (steps: Steps, branch?: string) =>
			Effect.forEach(
				steps,
				(step, at) => {
					const kept = step.stored_output
					if (!outputs || kept === undefined || step.output !== undefined) {
						return Effect.succeed(step)
					}
					const begins = { ...step, output: `${kept.preview ?? ""}…` }
					return kept.size_bytes > OUTPUT_READ
						? Effect.succeed(begins)
						: checkfu.stepOutput(run.id, at + 1, branch).pipe(
								Effect.map((output) => ({ ...step, output })),
								Effect.catch((error) => Effect.as(unread("what a step gave back")(error), begins)),
							)
				},
				{ concurrency: 4 },
			)
		const sessions = yield* checkfu
			.runSessions(run)
			.pipe(Effect.catch((error) => Effect.as(unread("the sessions of a run")(error), [])))
		const branches = new Map<string, Steps>()
		let found = [
			...startedBy(run.steps),
			...(run.branch_waits ?? []).map((wait) => wait.branch_id),
			...sessions.flatMap(({ branch }) => (branch === null ? [] : [branch])),
		]
		while (found.length > 0) {
			const ids = [...new Set(found)]
				.filter((id) => !branches.has(id))
				.slice(0, BRANCHES_READ - branches.size)
			const read = yield* Effect.forEach(
				ids,
				(id) =>
					checkfu.automationRun(run.id, id).pipe(
						Effect.flatMap((answer) => answered(answer.branch_steps?.steps ?? [], id)),
						Effect.catch((error) =>
							Effect.as(unread("a branch of a run")(error), [] satisfies Steps),
						),
						Effect.map((steps) => [id, steps] as const),
					),
				{ concurrency: 4 },
			)
			for (const [id, steps] of read) {
				branches.set(id, steps)
			}
			found = read.flatMap(([, steps]) => startedBy(steps))
		}
		const under = placed(yield* answered(run.steps), branches)
		// a branch still going has no step that says it started it yet: its steps come last
		const going = [...branches.keys()].flatMap((id) => {
			const own = branches.get(id) ?? []
			branches.delete(id)
			return placed(own, branches)
		})
		const steps = [...under, ...going]
		const listed = new Set(steps.map((step) => step.session_id))
		return {
			...run,
			steps,
			working: sessions.filter(({ id }) => !listed.has(id)),
		}
	})

/**
 * Every step a run that is over came to, with each answer whole and each branch's steps after the
 * step that started it: what a retry goes on from. One that can't be read fails this, so nothing is
 * taken as not done; an answer past OUTPUT_READ is left without one.
 */
export const stepsWhole = (
	checkfu: Pick<Checkfu, "automationRun" | "stepOutput">,
	run: CheckfuRun,
	branch?: string,
): Effect.Effect<Steps, CheckfuError> =>
	Effect.map(
		Effect.forEach(
			branch === undefined ? run.steps : (run.branch_steps?.steps ?? []),
			(step, at) =>
				Effect.gen(function* () {
					const kept = step.stored_output
					const whole =
						kept === undefined || step.output !== undefined || kept.size_bytes > OUTPUT_READ
							? step
							: { ...step, output: yield* checkfu.stepOutput(run.id, at + 1, branch) }
					const under = yield* Effect.forEach(startedBy([step]), (id) =>
						Effect.flatMap(checkfu.automationRun(run.id, id), (answer) =>
							stepsWhole(checkfu, answer, id),
						),
					)
					return [whole, ...under.flat()]
				}),
			{ concurrency: 4 },
		),
		(steps) => steps.flat(),
	)

/** One thing a run waits at, and where. */
export interface Waiting extends WaitAt {
	readonly kind: string
	readonly message: string
}

/** All a run waits at now: its own step, or one in each branch that waits. None while it doesn't. */
export const waitsOf = (run: CheckfuRun): ReadonlyArray<Waiting> => {
	if (run.status !== "waiting") {
		return []
	}
	const own = run.wait === undefined ? [] : [run.wait]
	return [
		...own.map(({ node, kind, visit, message }) => ({
			node,
			kind,
			visit: visit ?? 1,
			message: message ?? "",
		})),
		...(run.branch_waits ?? []).map(({ node, kind, visit, message, branch_id }) => ({
			node,
			kind,
			visit: visit ?? 1,
			message: message ?? "",
			branch: branch_id,
		})),
	]
}

/** The step a run is said to wait at: one that wants a person first, else the first. */
export const waitingOnOf = (waits: ReadonlyArray<Waiting>): string | null =>
	(waits.find((wait) => wait.kind === "approval") ?? waits[0])?.node ?? null
