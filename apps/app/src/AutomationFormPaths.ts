import { stepsInOrder } from "@kira/board/AutomationOrder"
import type { Step } from "@kira/board/Automations"
import type { Form, FormBranch, FormStep, Within } from "./AutomationForm.ts"
import { outOf, wayOf } from "./AutomationTree.ts"

// Where a step is in a form: on its path, or inside one of the branches of another step. Every list
// of steps is addressed the same way, so a change names its list and a place in it.

/** Every step of the form, those on its path and those inside branches. */
export const allSteps = (form: Form): ReadonlyArray<FormStep> => [
	...form.steps,
	...(form.branches ?? []).flatMap((branch) => branch.steps),
]

/** The branches of a step, each with its place among them. */
const ownedBy = (form: Form, owner: string) =>
	(form.branches ?? []).flatMap((branch, at) => (branch.owner === owner ? [{ branch, at }] : []))

/** The steps in a list: the path of the form, or the branch a place names. */
export const stepsIn = (form: Form, within: Within | undefined): ReadonlyArray<FormStep> =>
	within === undefined
		? form.steps
		: (ownedBy(form, within.owner).at(within.branch)?.branch.steps ?? [])

/** The form with the steps of a list put in place of what it held; a list there isn't, none. */
export const withSteps = (
	form: Form,
	within: Within | undefined,
	steps: ReadonlyArray<FormStep>,
): Form => {
	if (within === undefined) {
		return { ...form, steps }
	}
	const held = ownedBy(form, within.owner).at(within.branch)
	return held === undefined
		? form
		: {
				...form,
				branches: (form.branches ?? []).map((branch, at) =>
					at === held.at ? { ...branch, steps } : branch,
				),
			}
}

/** Where a step is: the list that holds it and its place there. */
interface Located {
	readonly within: Within | undefined
	readonly index: number
}

export const locate = (form: Form, id: string): Located | undefined => {
	const onPath = form.steps.findIndex((step) => step.id === id)
	if (onPath >= 0) {
		return { within: undefined, index: onPath }
	}
	for (const [at, branch] of (form.branches ?? []).entries()) {
		const index = branch.steps.findIndex((step) => step.id === id)
		if (index >= 0) {
			const place = (form.branches ?? [])
				.slice(0, at)
				.filter((each) => each.owner === branch.owner).length
			return { within: { owner: branch.owner, branch: place }, index }
		}
	}
	return undefined
}

/**
 * The steps that have run when a step of a list is reached: those before it in its list, and those
 * before its owner and the owner itself, on up to the start of the path.
 */
export const stepsRunBefore = (
	form: Form,
	within: Within | undefined,
	at: number,
): ReadonlyArray<FormStep> => {
	const mine = stepsIn(form, within).slice(0, Math.max(0, at))
	if (within === undefined) {
		return mine
	}
	const owner = locate(form, within.owner)
	return owner === undefined
		? mine
		: [...stepsRunBefore(form, owner.within, owner.index + 1), ...mine]
}

/** Where a step goes, and nothing else of it: enough to be put in order, filled in or not. */
const shapeOf = (step: FormStep, held: ReadonlyArray<FormBranch>, next: string | null): Step => {
	const entries = held.map((branch) => branch.steps[0]?.id ?? (branch.rejoins ? next : null))
	const going = entries.flatMap((entry) => entry ?? [])
	const [first] = entries
	switch (step.kind) {
		case "end":
			return { kind: "end" }
		case "loop":
			return typeof first === "string"
				? { kind: "loop", items: "", max: 1, each: first, next }
				: { kind: "wait", seconds: 1, next }
		case "parallel":
			return { kind: "parallel", branches: going, next }
		case "filter":
			return { kind: "if", rules: [{ when: "", next }], otherwise: first ?? null, filter: true }
		case "if":
		case "decide":
		case "approve":
			return { kind: "if", rules: entries.map((to) => ({ when: "", next: to })), otherwise: null }
		default:
			return {
				kind: "code",
				script: "",
				tools: [],
				next,
				...(first === undefined ? {} : { failed: first }),
			}
	}
}

/**
 * Each step's number, the one its page, a problem and a run give it (`stepsInOrder`): no two steps
 * have the same, whatever paths they are on, and it doesn't wait for the draft to be filled in.
 */
export const stepNumbers = (form: Form): ReadonlyMap<string, number> => {
	const shapes = (
		list: ReadonlyArray<FormStep>,
		after: string | null,
	): ReadonlyArray<[string, Step]> =>
		list.flatMap((step, at) => {
			const next = list[at + 1]?.id ?? after
			const held = branchesHeld(form, step.id)
			return [
				[step.id, shapeOf(step, held, next)] satisfies [string, Step],
				...held.flatMap((branch) => shapes(branch.steps, branch.rejoins ? next : null)),
			]
		})
	const order = stepsInOrder({
		start: form.steps[0]?.id ?? "",
		steps: Object.fromEntries(shapes(form.steps, null)),
	})
	return new Map(order.map(({ name }, at) => [name, at + 1]))
}

const outs = (form: Form) =>
	outOf((step: FormStep) => ({ way: wayOf(step.kind), paths: branchesHeld(form, step.id) }))

/** Where a path that stops at a step stops: the run, or the item or the branch it is inside of. */
export type Ends = "run" | "item" | "branch"

/** What ends where a path of a step does: a loop's item and an at-once branch end there, else the run. */
export const endsAt = (form: Form, owner: string): Ends => {
	const within = locate(form, owner)?.within
	if (within === undefined) {
		return "run"
	}
	const around = allSteps(form).find((step) => step.id === within.owner)
	return around?.kind === "loop"
		? "item"
		: around?.kind === "parallel"
			? "branch"
			: endsAt(form, within.owner)
}

/** Whether a list of steps is a loop's: the one step it runs for each item. */
export const isLooped = (form: Form, within: Within | undefined): boolean =>
	within !== undefined && allSteps(form).find((step) => step.id === within.owner)?.kind === "loop"

/** Whether a step follows this one, for its paths to go on to: in its list, or after the steps around it. */
const isFollowed = (form: Form, id: string): boolean => {
	const at = locate(form, id)
	if (at === undefined) {
		return false
	}
	if (at.index < stepsIn(form, at.within).length - 1) {
		return true
	}
	const around = at.within === undefined ? undefined : heldAt(form, at.within)
	return around !== undefined && afterPath(form, around) === "goes on"
}

const heldAt = (form: Form, within: Within): FormBranch | undefined =>
	branchesHeld(form, within.owner)[within.branch]

/**
 * What a path comes to, by what the steps do and not by how each was said to end: "nothing to
 * choose" where no step follows or its last steps all end it. So one graph is always drawn one way:
 * a path that ends, and one whose last step's paths all end, are the same.
 */
export const afterPath = (
	form: Form,
	branch: FormBranch,
): "goes on" | "ends" | "nothing to choose" => {
	const { goesPast, mayGoPast } = outs(form)
	return !isFollowed(form, branch.owner) || !mayGoPast(branch.steps)
		? "nothing to choose"
		: branch.rejoins && goesPast(branch.steps)
			? "goes on"
			: "ends"
}

/**
 * The form with a path said to go on, or to end. To go on it needs a way through its last step: where
 * every path of that one ends, they go on too, but an approval's No.
 */
export const withPathAfter = (form: Form, within: Within, rejoins: boolean): Form => {
	const held = ownedBy(form, within.owner).at(within.branch)
	if (held === undefined) {
		return form
	}
	const said: Form = {
		...form,
		branches: (form.branches ?? []).map((branch, at) =>
			at === held.at ? { ...branch, rejoins } : branch,
		),
	}
	const last = held.branch.steps.at(-1)
	const { goesPast, mayGoPast } = outs(said)
	if (!rejoins || last === undefined || goesPast(held.branch.steps)) {
		return said
	}
	const open = branchesHeld(said, last.id).flatMap((branch, at) =>
		mayGoPast(branch.steps) ? [at] : [],
	)
	// an approval's No goes on only where its Yes can't
	return (last.kind === "approve" ? open.slice(0, 1) : open).reduce(
		(each, branch) => withPathAfter(each, { owner: last.id, branch }, true),
		said,
	)
}

/** A step's id, and the ids of every step inside its branches, and theirs. */
const idsWithin = (form: Form, step: FormStep): ReadonlyArray<string> => [
	step.id,
	...ownedBy(form, step.id).flatMap(({ branch }) =>
		branch.steps.flatMap((each) => idsWithin(form, each)),
	),
]

/** The form without the branches owned by steps of those ids. */
const withoutBranchesOf = (form: Form, ids: ReadonlyArray<string>): Form => {
	const kept = (form.branches ?? []).filter((branch) => !ids.includes(branch.owner))
	const { branches: _held, ...rest } = form
	return kept.length === 0 ? rest : { ...rest, branches: kept }
}

/** The form without a step of a list, and without every path that step held. */
export const withoutStep = (form: Form, within: Within | undefined, index: number): Form => {
	const list = stepsIn(form, within)
	const gone = list[index]
	if (gone === undefined) {
		return form
	}
	const ids = idsWithin(form, gone)
	return withoutBranchesOf(
		withSteps(
			form,
			within,
			list.filter((_, at) => at !== index),
		),
		ids,
	)
}

/** The form without one branch of a step, and without every path inside it. */
export const withoutBranch = (form: Form, owner: string, place: number): Form => {
	const held = ownedBy(form, owner).at(place)
	if (held === undefined) {
		return form
	}
	const inside = held.branch.steps.flatMap((each) => idsWithin(form, each))
	return withoutBranchesOf(
		{ ...form, branches: (form.branches ?? []).filter((_, at) => at !== held.at) },
		inside,
	)
}

/** The form with a branch added to a step, after the ones it has or before its last. */
export const withBranch = (
	form: Form,
	owner: string,
	branch: FormBranch,
	beforeLast: boolean,
): Form => {
	const held = ownedBy(form, owner)
	const all = form.branches ?? []
	const last = held.at(-1)
	const at = last === undefined ? all.length : beforeLast ? last.at : last.at + 1
	return { ...form, branches: [...all.slice(0, at), branch, ...all.slice(at)] }
}

/** The branches a step holds, in order, each with its place. */
export const branchesHeld = (form: Form, owner: string): ReadonlyArray<FormBranch> =>
	ownedBy(form, owner).map(({ branch }) => branch)
