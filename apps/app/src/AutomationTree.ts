import type { Definition, Step } from "@kira/board/Automations"
import type { RuleTest } from "@kira/board/RuleTests"

// An automation's steps as a tree a person builds: a step may own named branches, each an ordered
// list of steps, and a branch either ends the run or rejoins the step that follows its parent. The
// engine holds the same thing as steps that go on to one another by name; this reads that into a
// tree and writes the tree back as it was.
//
//   if        one branch for each rule (its words are the branch's label), then "Otherwise"
//   decide    one branch for each answer
//   approve   "Yes", then "No"
//   loop      "For each": the steps done for every item; it never rejoins, the loop goes on after
//   parallel  "At once": each branch a chain of its own, none rejoining; the step goes on after them all
//   filter    (an if with `filter`) one branch: the words and comparison for going on; it holds no steps
//   a step that can fail ("If it fails"): that path, when it has one
//
// Two trees can say the same graph: a step inside an approval's Yes that then ends the run, or the
// same step after the approval, which its Yes goes on to. The order the steps are written in tells
// them apart: what is inside a step's branches is written before it, what comes after it, after.
//
// A definition whose steps don't fit that shape is not read: it is written as text, and says why.

/** The pointers a step holds to the ones it goes on to; the tree holds them as its shape. */
type Pointers =
	| "next"
	| "failed"
	| "rules"
	| "otherwise"
	| "paths"
	| "yes"
	| "no"
	| "each"
	| "branches"
type Without<T> = T extends unknown ? Omit<T, Pointers> : never

/** What a step is and does, without where it goes on to. */
export type Payload = Without<Step>

/** The steps a branch holds, and whether it goes on to the step after its parent or ends the run. */
export interface FlowBranch {
	readonly label: string
	/** an if's rule as a comparison, when it is one: its label then says it in words */
	readonly test?: RuleTest
	readonly steps: ReadonlyArray<FlowStep>
	readonly rejoins: boolean
}

export interface FlowStep {
	readonly id: string
	readonly payload: Payload
	readonly branches: ReadonlyArray<FlowBranch>
}

/** A thing the tree can't write as a definition: where, and why. */
export interface Unwritten {
	readonly step: string | null
	readonly why: string
}

export const FAILED = "If it fails"
export const OTHERWISE = "Otherwise"
export const FOR_EACH = "For each"
export const AT_ONCE = "At once"

const named = (next: string | null | undefined): ReadonlyArray<string> =>
	typeof next === "string" ? [next] : []

/** Every step the one given goes on to, by name. */
const exitsOf = (step: Step): ReadonlyArray<string> => {
	switch (step.kind) {
		case "if":
			return [...step.rules.flatMap((rule) => named(rule.next)), ...named(step.otherwise)]
		case "decide":
			return Object.values(step.paths).flatMap(named)
		case "approve":
			return [...named(step.yes), ...named(step.no)]
		case "loop":
			return [...named(step.each), ...named(step.next)]
		case "parallel":
			return [...step.branches, ...named(step.next)]
		case "end":
			return []
		default:
			return [
				...named("next" in step ? step.next : null),
				...named("failed" in step ? step.failed : null),
			]
	}
}

/**
 * What a step is and does, without where it goes on to. Every other field of a kind comes along, so
 * one it gains later is kept without this having to know it.
 */
export const payloadOf = (step: Step): Payload => {
	switch (step.kind) {
		case "agent":
		case "transform":
		case "wait":
		case "sub": {
			const { next: _next, ...rest } = step
			return rest
		}
		case "tool":
		case "web":
		case "code":
		case "act": {
			const { next: _next, failed: _failed, ...rest } = step
			return rest
		}
		case "if": {
			const { rules: _rules, otherwise: _otherwise, ...rest } = step
			return rest
		}
		case "decide": {
			const { paths: _paths, ...rest } = step
			return rest
		}
		case "approve": {
			const { yes: _yes, no: _no, ...rest } = step
			return rest
		}
		case "loop": {
			const { each: _each, next: _next, ...rest } = step
			return rest
		}
		case "parallel": {
			const { branches: _branches, next: _next, ...rest } = step
			return rest
		}
		default:
			return step
	}
}

/** Where a branch goes first: its first step, else where it rejoins, else nowhere. */
const entryOf = (branch: FlowBranch | undefined, cont: string | null): string | null =>
	branch === undefined ? null : (branch.steps[0]?.id ?? (branch.rejoins ? cont : null))

/** A step of a list, as far as where its paths go: those of a kind that only goes on by a path. */
type Leaves<S> = (step: S) => {
	/** `forks`: it goes on only by its paths; `ends`: nowhere; `on`: past it, whatever its paths do */
	readonly way: "forks" | "ends" | "on"
	readonly paths: ReadonlyArray<{ readonly steps: ReadonlyArray<S>; readonly rejoins: boolean }>
}

/**
 * Where a list of steps comes out, told the same way of the tree and of the form. `goesPast`: a run
 * can come to its end and go on to what follows. `mayGoPast`: it would, were each path at its end
 * said to go on; not so where each comes to an end step.
 */
export const outOf = <S>(leaves: Leaves<S>) => {
	const past =
		(asSaid: boolean) =>
		(list: ReadonlyArray<S>): boolean => {
			const last = list.at(-1)
			if (last === undefined) {
				return true
			}
			const { way, paths } = leaves(last)
			return (
				way === "on" ||
				(way === "forks" &&
					paths.some((path) => (path.rejoins || !asSaid) && past(asSaid)(path.steps)))
			)
		}
	return { goesPast: past(true), mayGoPast: past(false) }
}

/** How a step of a kind is left; a filter goes on to the step after it. */
export const wayOf = (kind: string): "forks" | "ends" | "on" =>
	kind === "end"
		? "ends"
		: kind === "if" || kind === "decide" || kind === "approve"
			? "forks"
			: "on"

export const { goesPast, mayGoPast } = outOf((step: FlowStep) => ({
	way: step.payload.kind === "if" && step.payload.filter === true ? "on" : wayOf(step.payload.kind),
	paths: step.branches,
}))

/** The tree a definition's steps are, or why they are not one. */
export const flowOf = (
	definition: Definition,
): { readonly flow: ReadonlyArray<FlowStep> } | { readonly why: string } => {
	const steps = definition.steps
	const used = new Set<string>()
	const refusals = new Array<string>()
	const refuse = (why: string): null => {
		refusals.push(why)
		return null
	}

	/** Every step reached from one, itself included. */
	const reach = (from: string | null): Set<string> => {
		const seen = new Set<string>()
		const queue = from === null ? [] : [from]
		for (let id = queue.pop(); id !== undefined; id = queue.pop()) {
			const step = steps[id]
			if (seen.has(id) || step === undefined) {
				continue
			}
			seen.add(id)
			queue.push(...exitsOf(step))
		}
		return seen
	}

	/**
	 * Where a fork's branches come together: the step more than one of them reaches first, which
	 * reaches every other such step. None is null; steps that come together in two places are not
	 * a tree, and is undefined.
	 */
	const joinOf = (exits: ReadonlyArray<string | null>): string | null | undefined => {
		const reached = exits.map(reach)
		const shared = [...new Set(reached.flatMap((each) => [...each]))].filter(
			(id) => reached.filter((each) => each.has(id)).length > 1,
		)
		if (shared.length === 0) {
			return null
		}
		return shared.find((id) => shared.every((other) => reach(id).has(other)))
	}

	const places = new Map(Object.keys(steps).map((id, at) => [id, at]))
	/**
	 * Where a fork goes on when no two of its paths come together: the first step they reach that is
	 * written after it. Text written by hand, each step before the ones it leads to, reads the same
	 * way where one path goes on; where more do, each path keeps its own steps.
	 */
	const afterOf = (id: string, exits: ReadonlyArray<string | null>): string | null => {
		const placeOf = (each: string) => places.get(each) ?? 0
		const later = [...new Set(exits.flatMap((exit) => [...reach(exit)]))].filter(
			(each) => placeOf(each) > placeOf(id),
		)
		return later.find((each) => later.every((other) => reach(each).has(other))) ?? null
	}

	interface Listed {
		readonly steps: ReadonlyArray<FlowStep>
		readonly end: string | null
	}

	const readList = (start: string | null, stop: ReadonlySet<string>): Listed | null => {
		const out: Array<FlowStep> = []
		let at = start
		while (at !== null && !stop.has(at)) {
			const step = steps[at]
			if (step === undefined) {
				return refuse(`A step goes on to "${at}", which isn't there, so it is written as text.`)
			}
			if (used.has(at)) {
				return refuse(
					"Two of its paths share a step without coming together after it, so it is written as text.",
				)
			}
			used.add(at)
			const read = readStep(at, step, stop)
			if (read === null) {
				return null
			}
			out.push(read.step)
			at = read.next
		}
		return { steps: out, end: at }
	}

	const readBranch = (
		label: string,
		start: string | null,
		stop: ReadonlySet<string>,
	): FlowBranch | null => {
		const list = readList(start, stop)
		return list === null ? null : { label, steps: list.steps, rejoins: list.end !== null }
	}

	/** The branches of a step that goes on to different places, and where they come together. */
	const readFork = (
		id: string,
		labels: ReadonlyArray<string>,
		exits: ReadonlyArray<string | null>,
		outer: ReadonlySet<string>,
	): { readonly branches: ReadonlyArray<FlowBranch>; readonly next: string | null } | null => {
		const shared = joinOf(exits)
		if (shared === undefined) {
			return refuse(
				"Some of its paths come together in more than one place, so it is written as text.",
			)
		}
		const join = shared ?? afterOf(id, exits)
		const stop = join === null ? outer : new Set([join])
		const branches: Array<FlowBranch> = []
		for (const [at, label] of labels.entries()) {
			const branch = readBranch(label, exits[at] ?? null, stop)
			if (branch === null) {
				return null
			}
			// where every path ends, the list they are in does: each then reads as a new one is made, on
			// to whatever is added after the step, but for an approval's No
			const open = join === null && goesPast(branch.steps)
			const declined = steps[id]?.kind === "approve" && at === 1
			branches.push(open ? { ...branch, rejoins: !declined } : branch)
		}
		return { branches, next: join }
	}

	const readStep = (
		id: string,
		step: Step,
		outer: ReadonlySet<string>,
	): { readonly step: FlowStep; readonly next: string | null } | null => {
		const only = (payload: Payload, next: string | null) => ({
			step: { id, payload, branches: [] as ReadonlyArray<FlowBranch> },
			next,
		})
		/** a step that can fail: the failure path, which rejoins the step after this one */
		const failing = (payload: Payload, next: string | null, failed: string | null | undefined) => {
			if (failed === undefined) {
				return only(payload, next)
			}
			const branch = readBranch(FAILED, failed, next === null ? outer : new Set([next]))
			return branch === null ? null : { step: { id, payload, branches: [branch] }, next }
		}
		switch (step.kind) {
			case "agent":
			case "transform":
			case "wait":
			case "sub":
				return only(payloadOf(step), step.next)
			case "end":
				return only(step, null)
			case "tool":
			case "web":
			case "code":
			case "act":
				return failing(payloadOf(step), step.next, step.failed)
			case "if": {
				if (step.filter === true) {
					// a filter: one rule, whose way on is the step after it, and no otherwise
					const rule = step.rules.at(0)
					return rule === undefined || step.rules.length !== 1 || step.otherwise !== null
						? refuse("A filter has one comparison and no otherwise, so it is written as text.")
						: {
								step: {
									id,
									payload: { kind: "if", filter: true },
									branches: [
										{
											label: rule.when,
											...(rule.test === undefined ? {} : { test: rule.test }),
											steps: [],
											rejoins: true,
										},
									],
								},
								next: rule.next,
							}
				}
				const fork = readFork(
					id,
					[...step.rules.map((rule) => rule.when), OTHERWISE],
					[...step.rules.map((rule) => rule.next), step.otherwise],
					outer,
				)
				return fork === null
					? null
					: {
							step: {
								id,
								payload: { kind: "if" },
								branches: fork.branches.map((branch, at) => {
									const test = step.rules[at]?.test
									return test === undefined ? branch : { ...branch, test }
								}),
							},
							next: fork.next,
						}
			}
			case "decide": {
				const fork = readFork(id, Object.keys(step.paths), Object.values(step.paths), outer)
				return fork === null
					? null
					: {
							step: {
								id,
								payload: { kind: "decide", question: step.question },
								branches: fork.branches,
							},
							next: fork.next,
						}
			}
			case "approve": {
				const fork = readFork(id, ["Yes", "No"], [step.yes, step.no], outer)
				return fork === null
					? null
					: {
							step: {
								id,
								payload: { kind: "approve", message: step.message },
								branches: fork.branches,
							},
							next: fork.next,
						}
			}
			case "loop": {
				const body = readBranch(FOR_EACH, step.each, new Set())
				return body === null
					? null
					: {
							step: {
								id,
								payload: { kind: "loop", items: step.items, max: step.max },
								branches: [{ ...body, rejoins: false }],
							},
							next: step.next,
						}
			}
			case "parallel": {
				// each branch is a chain of its own that ends where it ends: none comes back
				const branches: Array<FlowBranch> = []
				for (const start of step.branches) {
					const branch = readBranch(AT_ONCE, start, new Set())
					if (branch === null) {
						return null
					}
					branches.push({ ...branch, rejoins: false })
				}
				return { step: { id, payload: { kind: "parallel" }, branches }, next: step.next }
			}
		}
	}

	const list = readList(definition.start, new Set())
	if (list === null) {
		return {
			why:
				refusals.at(0) ??
				"Its steps aren't in a shape the builder shows, so it is written as text.",
		}
	}
	if (used.size !== Object.keys(steps).length) {
		return { why: "Some of its steps aren't reached from its start, so it is written as text." }
	}
	return { flow: list.steps }
}

/** Every step of a tree, branches included, in the order they read. */
export const stepsOfFlow = (flow: ReadonlyArray<FlowStep>): ReadonlyArray<FlowStep> =>
	flow.flatMap((step) => [step, ...step.branches.flatMap((branch) => stepsOfFlow(branch.steps))])

/**
 * The steps a tree says, wired to one another by name, and the one that starts it; or the first
 * thing in it a definition can't take. A branch that rejoins goes on to the step after its
 * parent; one that doesn't ends the run.
 */
export const stepsOf = (
	flow: ReadonlyArray<FlowStep>,
): { readonly start: string; readonly steps: Record<string, Step> } | Unwritten => {
	const first = flow[0]
	if (first === undefined) {
		return { step: null, why: "Add a step: an automation does at least one thing." }
	}
	const out: Record<string, Step> = {}
	const problems = new Array<Unwritten>()
	const refuse = (step: string, why: string) => {
		problems.push({ step, why })
	}

	const writeList = (list: ReadonlyArray<FlowStep>, after: string | null): void => {
		for (const [at, each] of list.entries()) {
			const cont = list[at + 1]?.id ?? after
			if (out[each.id] !== undefined) {
				refuse(each.id, "Two steps have the same name.")
				continue
			}
			for (const branch of each.branches) {
				writeList(branch.steps, branch.rejoins ? cont : null)
			}
			const [one, two] = each.branches
			const payload = each.payload
			switch (payload.kind) {
				case "agent":
				case "transform":
				case "wait":
				case "sub":
					out[each.id] = { ...payload, next: cont }
					break
				case "end":
					out[each.id] = payload
					break
				case "tool":
				case "web":
				case "code":
				case "act": {
					const failed = each.branches.length === 0 ? {} : { failed: entryOf(one, cont) }
					out[each.id] = { ...payload, next: cont, ...failed }
					break
				}
				case "if":
					if (payload.filter === true) {
						const rule = each.branches.at(0)
						if (rule === undefined || each.branches.length !== 1) {
							refuse(each.id, "A filter has one comparison.")
							break
						}
						out[each.id] = {
							kind: "if",
							filter: true,
							rules: [
								{
									when: rule.label,
									next: cont,
									...(rule.test === undefined ? {} : { test: rule.test }),
								},
							],
							otherwise: null,
						}
						break
					}
					if (each.branches.length < 1) {
						refuse(each.id, "An if has at least its otherwise path.")
						break
					}
					out[each.id] = {
						kind: "if",
						rules: each.branches.slice(0, -1).map((branch) => ({
							when: branch.label,
							next: entryOf(branch, cont),
							...(branch.test === undefined ? {} : { test: branch.test }),
						})),
						otherwise: entryOf(each.branches.at(-1), cont),
					}
					break
				case "decide": {
					const labels = each.branches.map((branch) => branch.label)
					if (new Set(labels).size !== labels.length) {
						refuse(each.id, "Two answers read the same.")
						break
					}
					out[each.id] = {
						kind: "decide",
						question: payload.question,
						paths: Object.fromEntries(
							each.branches.map((branch) => [branch.label, entryOf(branch, cont)]),
						),
					}
					break
				}
				case "approve":
					out[each.id] = {
						kind: "approve",
						message: payload.message,
						yes: entryOf(one, cont),
						no: entryOf(two, cont),
					}
					break
				case "loop": {
					const body = entryOf(one, null)
					if (body === null) {
						refuse(each.id, "A loop needs a step to do for each item.")
						break
					}
					out[each.id] = {
						kind: "loop",
						items: payload.items,
						max: payload.max,
						each: body,
						next: cont,
					}
					break
				}
				case "parallel": {
					const starts = each.branches.map((branch) => entryOf(branch, null))
					const named = starts.filter((start) => start !== null)
					if (named.length !== starts.length || named.length < 2) {
						refuse(each.id, "An at-once step has at least two branches, each with a step to do.")
						break
					}
					out[each.id] = { kind: "parallel", branches: named, next: cont }
					break
				}
			}
		}
	}
	writeList(flow, null)
	return problems.at(0) ?? { start: first.id, steps: out }
}
