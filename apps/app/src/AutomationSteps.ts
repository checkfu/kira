import type { Definition, Step } from "@kira/board/Automations"

// An automation's steps as a person reads them: in the order a run takes them from its start, each
// path, loop and branch set in under the step it leaves from, and what each step fills in at run time.

/** One step where the reading puts it: how far in, and the path that leads to it. */
export interface PlacedStep {
	readonly name: string
	readonly step: Step
	/** 0 on the main path; one more for each branch, loop or path it sits in */
	readonly depth: number
	/** the path from the step before, in words: "If it fails", "Yes", "For each item"; null on the main path */
	readonly via: string | null
}

/** The main path on: no words, the same depth. */
const on = (to: string | null) => [{ to, via: null }]
/** Where a step goes when it fails, if it says. */
const failing = (failed: string | null | undefined) =>
	failed === undefined ? [] : [{ to: failed, via: "If it fails" }]

/** Where a step goes next, each way, in the order a person reads them: branches first, then on. */
const waysOut = (
	step: Step,
): ReadonlyArray<{ readonly to: string | null; readonly via: string | null }> => {
	switch (step.kind) {
		case "agent":
		case "transform":
		case "wait":
		case "sub":
			return on(step.next)
		case "tool":
		case "web":
		case "code":
			return [...failing(step.failed), ...on(step.next)]
		case "if":
			return [
				...step.rules.map((rule) => ({ to: rule.next, via: `If ${rule.when}` })),
				{ to: step.otherwise, via: "Otherwise" },
			]
		case "decide":
			return Object.entries(step.paths).map(([answer, to]) => ({ to, via: `“${answer}”` }))
		case "approve":
			return [
				{ to: step.yes, via: "Yes" },
				{ to: step.no, via: "No" },
			]
		case "loop":
			return [{ to: step.each, via: "For each item" }, ...on(step.next)]
		case "parallel":
			return [...step.branches.map((to) => ({ to, via: "At once" })), ...on(step.next)]
		case "end":
			return []
	}
}

/**
 * The steps in the order a run takes them from its start: each once, where it is first reached.
 * A step nothing leads to comes last, said to be unreached.
 */
export const stepsInOrder = (definition: Definition): ReadonlyArray<PlacedStep> => {
	const placed: Array<PlacedStep> = []
	const seen = new Set<string>()
	const visit = (name: string | null, depth: number, via: string | null) => {
		const step = name === null ? undefined : definition.steps[name]
		if (name === null || step === undefined || seen.has(name)) {
			return
		}
		seen.add(name)
		placed.push({ name, step, depth, via })
		for (const way of waysOut(step)) {
			// the main path goes on at the same depth; every other way is set in
			visit(way.to, way.via === null ? depth : depth + 1, way.via)
		}
	}
	visit(definition.start, 0, null)
	for (const [name, step] of Object.entries(definition.steps)) {
		if (!seen.has(name)) {
			placed.push({ name, step, depth: 0, via: "Not reached from the start" })
		}
	}
	return placed
}

const FILLED = /\{\{\s*([^}]+?)\s*\}\}/gu

/** The texts a step fills in from the run, as written. */
const textsOf = (step: Step): ReadonlyArray<string> => {
	switch (step.kind) {
		case "agent":
			return [step.prompt]
		case "tool":
			return [JSON.stringify(step.input)]
		case "web":
			return [step.url, step.body ?? ""]
		case "code":
			return [step.script]
		case "if":
			return step.rules.map((rule) => rule.when)
		case "decide":
			return [step.question]
		case "transform":
			return [step.template]
		case "loop":
			return [step.items]
		case "approve":
			return [step.message]
		case "end":
			return [step.result ?? ""]
		case "wait":
		case "sub":
		case "parallel":
			return []
	}
}

/** What a step fills in at run time, each once in the order written: `trigger.body.title`. */
export const filledIn = (step: Step): ReadonlyArray<string> => [
	...new Set(
		textsOf(step).flatMap((text) => [...text.matchAll(FILLED)].map((found) => found[1] ?? "")),
	),
]
