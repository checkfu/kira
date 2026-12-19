import { heldIn } from "./AutomationParallel.ts"
import type { Definition, Step } from "./Automations.ts"

// The order an automation's steps are read and numbered in, and what each kind is called: one place
// for the page that lists them and for the words that name one, so both say the same number.

/** One step where the reading puts it: how far in, and the path that leads to it. */
interface PlacedStep {
	readonly name: string
	readonly step: Step
	/** 0 on the main path; one more for each branch, loop or path it sits in */
	readonly depth: number
	/** the path from the step before, in words: "If it fails", "Yes", "For each item"; null on the main path */
	readonly via: string | null
	/** every way out of it, in the order a person reads them, whether or not the step it goes to sits under it */
	readonly ways: ReadonlyArray<Way>
}

/** The loop or at-once step a path stops inside, and where that goes on to once it is all over. */
export interface Inside {
	readonly kind: "loop" | "parallel"
	readonly to: string | null
	readonly number: number | null
}

/** One way out of a step. */
export interface Way {
	/** the path in words: "If it fails", "Yes"; null on the main path */
	readonly via: string | null
	/** the step it goes to; null where the path stops: the run ends, or what it is inside goes on */
	readonly to: string | null
	/** that step's place in the reading (1 for the first); null where the path stops */
	readonly number: number | null
	/** where it stops, when it stops inside a loop or an at-once step, which goes on from there itself */
	readonly inside: Inside | null
	/** the step it goes to is set in right under this one, so the page shows it there and needs no line */
	readonly under: boolean
}

/** The main path on: no words, the same depth. */
const on = (to: string | null) => [{ to, via: null }]
/** Where a step goes when it fails, if it says. */
const failing = (failed: string | null | undefined) =>
	failed === undefined ? [] : [{ to: failed, via: "If it fails" }]

/** Where a step goes next, each way, in the order a person reads them: the main path first, then what branches off it. */
const waysOut = (
	step: Step,
): ReadonlyArray<{ readonly to: string | null; readonly via: string | null }> => {
	switch (step.kind) {
		case "agent":
		case "transform":
		case "wait":
		case "chat":
		case "sub":
			return on(step.next)
		case "tool":
		case "web":
		case "code":
		case "act":
			return [...on(step.next), ...failing(step.failed)]
		case "if":
			return [
				...step.rules.map((rule) => ({ to: rule.next, via: `If ${rule.when}` })),
				{ to: step.otherwise, via: step.filter === true ? "Filtered out" : "Otherwise" },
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
 * The steps in the order a run takes them from the start: each once, after the last step that leads
 * to it, so a step several paths join at comes after all of them and never under the first alone.
 * All that branches off a step, or that a loop holds, comes right after it and before the main path
 * goes on; a way that goes back to a step already on the path (a retry) does not move anything. A step nothing leads to comes last, said to
 * be unreached. Every step says each way out of it, and which step that is.
 */
export const stepsInOrder = (
	definition: Pick<Definition, "start" | "steps">,
): ReadonlyArray<PlacedStep> => {
	const ways = (name: string) => {
		const step = definition.steps[name]
		return step === undefined ? [] : waysOut(step)
	}
	const known = (to: string | null): to is string =>
		to !== null && definition.steps[to] !== undefined
	// 1. walk from the start, main path first: the order they are done with, and the ways
	// that lead back to a step still being walked (a retry or a loop), which are left out of the order
	const finished: Array<string> = []
	const walking = new Set<string>()
	const seen = new Set<string>()
	const back = new Set<string>()
	const walk = (name: string) => {
		seen.add(name)
		walking.add(name)
		ways(name).forEach((way, at) => {
			if (!known(way.to)) {
				return
			}
			if (walking.has(way.to)) {
				back.add(`${name}\u0000${at}`)
			} else if (!seen.has(way.to)) {
				walk(way.to)
			}
		})
		walking.delete(name)
		finished.push(name)
	}
	if (known(definition.start)) {
		walk(definition.start)
	}
	// 2. the ways into each step, but for those that go back
	const into = new Map<string, number>()
	for (const name of finished) {
		ways(name).forEach((way, at) => {
			if (known(way.to) && !back.has(`${name}\u0000${at}`)) {
				into.set(way.to, (into.get(way.to) ?? 0) + 1)
			}
		})
	}
	// 3. each step goes after the last step that leads to it, and all that sits under a step before
	// what comes after it: a path's steps and a loop's own stand together, never among another's
	const order: Array<string> = []
	const parent = new Map<string, { from: string; at: number }>()
	const place = (name: string) => {
		order.push(name)
		const next = ways(name).map((way, at) => ({ ...way, at }))
		// two ways may go to one step: it is come to by the first of them
		const ready = [
			...next.filter(({ via }) => via !== null),
			...next.filter(({ via }) => via === null),
		].flatMap(({ to, at }) => {
			if (!known(to) || back.has(`${name}\u0000${at}`)) {
				return []
			}
			const left = (into.get(to) ?? 0) - 1
			into.set(to, left)
			if (parent.get(to)?.from !== name) {
				parent.set(to, { from: name, at })
			}
			return left === 0 ? [to] : []
		})
		ready.forEach(place)
	}
	if (known(definition.start)) {
		place(definition.start)
	}
	const holders = heldIn(definition)
	/** What a path that stops at this step is inside of; null on the run's own path, where it ends the run. */
	const insideOf = (name: string): Inside | null => {
		const holder = definition.steps[holders.get(name) ?? ""]
		return holder?.kind === "loop" || holder?.kind === "parallel"
			? {
					kind: holder.kind,
					to: known(holder.next) ? holder.next : null,
					number: known(holder.next) ? (numbers.get(holder.next) ?? null) : null,
				}
			: null
	}
	const depths = new Map<string, number>()
	const numbers = new Map<string, number>(order.map((name, at) => [name, at + 1]))
	const placedAs = (name: string, step: Step) => {
		const from = parent.get(name)
		const via = from === undefined ? null : (ways(from.from).at(from.at)?.via ?? null)
		const depth = from === undefined ? 0 : (depths.get(from.from) ?? 0) + (via === null ? 0 : 1)
		depths.set(name, depth)
		const own = ways(name).map((way, at) => ({
			via: way.via,
			to: known(way.to) ? way.to : null,
			number: known(way.to) ? (numbers.get(way.to) ?? null) : null,
			inside: known(way.to) ? null : insideOf(name),
			under: known(way.to) && parent.get(way.to)?.from === name && parent.get(way.to)?.at === at,
		}))
		return { name, step, depth, via, ways: own } satisfies PlacedStep
	}
	const placed = order.flatMap((name) => {
		const step = definition.steps[name]
		return step === undefined ? [] : [placedAs(name, step)]
	})
	for (const [name, step] of Object.entries(definition.steps)) {
		if (!seen.has(name)) {
			placed.push({
				name,
				step,
				depth: 0,
				via: "Not reached from the start",
				ways: ways(name).map((way) => ({
					via: way.via,
					to: known(way.to) ? way.to : null,
					number: null,
					inside: null,
					under: false,
				})),
			})
		}
	}
	return placed
}

/** Each kind of step as a person reads it: a bot works, not an agent. */
export const STEP_WORDS = {
	agent: "bot",
	tool: "tool",
	act: "action in kira",
	web: "web request",
	code: "code",
	if: "if",
	decide: "decide",
	transform: "format",
	loop: "for each",
	wait: "wait",
	approve: "approval",
	sub: "automation",
	chat: "message",
	parallel: "at once",
	end: "end",
} as const satisfies Record<Step["kind"], string>
