import type { Definition, Problem, Step } from "./Automations.ts"

// A parallel step starts its branches at once and goes on when all are over. The agent service runs
// each branch as a chain of steps of its own, from the branch's first step to an end of the chain, so
// a chain may not meet the steps the run goes on through, nor another branch's: say so when saved.

/** The most branches the agent service starts at once. */
export const BRANCHES_MOST = 8

/** Where a step goes next, each way, without the branches a parallel step starts. */
const wayOn = (step: Step): ReadonlyArray<string | null> => {
	switch (step.kind) {
		case "if":
			return [...step.rules.map((rule) => rule.next), step.otherwise]
		case "decide":
			return Object.values(step.paths)
		case "approve":
			return [step.yes, step.no]
		case "loop":
			return [step.each, step.next]
		case "end":
			return []
		case "tool":
		case "web":
		case "code":
		case "act":
			return [step.next, step.failed ?? null]
		default:
			return [step.next]
	}
}

/** The steps reached from some, following each way on and never a parallel step's branches. */
const reachedFrom = (
	steps: Definition["steps"],
	from: ReadonlyArray<string | null>,
): ReadonlySet<string> => {
	const reached = new Set<string>()
	const pending = [...from]
	for (const name of pending) {
		const step = name === null ? undefined : steps[name]
		if (name === null || step === undefined || reached.has(name)) {
			continue
		}
		reached.add(name)
		pending.push(...wayOn(step))
	}
	return reached
}

/**
 * What a step inside another belongs to, by the step: a branch's steps to their at-once step, and
 * what a loop runs for each item to its loop. A step on the run's own path is not here.
 */
export const heldIn = (definition: Pick<Definition, "steps">): ReadonlyMap<string, string> => {
	const entries = Object.entries(definition.steps)
	return new Map([
		...entries.flatMap(([name, step]) =>
			step.kind === "parallel"
				? [...reachedFrom(definition.steps, step.branches)].flatMap((each) =>
						// a draft may lead a branch back to its own step, which is refused when it is saved
						each === name ? [] : [[each, name] as const],
					)
				: [],
		),
		// a loop inside a branch is the branch's, and what it runs is the loop's: said last, it stands
		...entries.flatMap(([name, step]) =>
			step.kind === "loop" ? [[step.each, name] as const] : [],
		),
	])
}

/** Why a parallel step cannot be sent to the agent service: too few or too many branches, or branches that meet. */
export const parallelProblems = (definition: Definition): ReadonlyArray<Problem> => {
	const problems: Array<Problem> = []
	const root = reachedFrom(definition.steps, [definition.start])
	for (const [name, step] of Object.entries(definition.steps)) {
		if (step.kind !== "parallel") {
			continue
		}
		const why = (words: string) => problems.push({ step: name, why: words })
		if (step.branches.length < 2) {
			why("An at-once step starts at least two branches.")
		}
		if (step.branches.length > BRANCHES_MOST) {
			why(`An at-once step starts at most ${BRANCHES_MOST} branches.`)
		}
		const chains = step.branches.map((branch) => reachedFrom(definition.steps, [branch]))
		step.branches.forEach((branch, at) => {
			if (definition.steps[branch] === undefined) {
				why(`It starts ${branch} at once, and there is no such step.`)
			}
			const chain = chains[at] ?? new Set<string>()
			const shared = [...chain].find(
				(each) =>
					root.has(each) || chains.some((other, otherAt) => otherAt !== at && other.has(each)),
			)
			if (shared !== undefined) {
				why(
					`The branch from ${branch} reaches ${shared}, which another path reaches too: each branch is a chain of its own.`,
				)
			}
		})
	}
	return problems
}
