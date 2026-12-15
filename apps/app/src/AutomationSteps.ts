import { filteredAt } from "@kira/board/Automations"
import type { Definition, Step } from "@kira/board/Automations"
import { actWords } from "@kira/board/ActCatalog"
import type { EventOn } from "@kira/board/AutomationEvents"
import { startedWords } from "@kira/board/FieldWords"
import { isRecord } from "@kira/board/JsonValues"
import { RECORD_VIEWS } from "@kira/board/Questions"
import { comparisonsOf } from "@kira/board/RuleTests"
import { nameWords, unnamed } from "./AutomationForm.ts"
import { waitWords } from "./AutomationWait.ts"
import { listed } from "./ScheduleWords.ts"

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
	/** every way out of it, in the order a person reads them, whether or not the step it goes to sits under it */
	readonly ways: ReadonlyArray<Way>
}

/** One way out of a step. */
export interface Way {
	/** the path in words: "If it fails", "Yes"; null on the main path */
	readonly via: string | null
	/** the step it goes to; null where the path ends the run */
	readonly to: string | null
	/** that step's place in the reading (1 for the first); null where the path ends the run */
	readonly number: number | null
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
 * Paths are followed main path first, then what branches off it; a way that goes back to a step
 * already on the path (a retry) does not move anything. A step nothing leads to comes last, said to
 * be unreached. Every step says each way out of it, and which step that is.
 */
export const stepsInOrder = (definition: Definition): ReadonlyArray<PlacedStep> => {
	const ways = (name: string) => {
		const step = definition.steps[name]
		return step === undefined ? [] : waysOut(step)
	}
	const known = (to: string | null): to is string =>
		to !== null && definition.steps[to] !== undefined
	// 1. walk from the start, main path first: the order found, the finishing order, and the ways
	// that lead back to a step still being walked (a retry or a loop), which are left out of the order
	const found: Array<string> = []
	const finished: Array<string> = []
	const walking = new Set<string>()
	const seen = new Set<string>()
	const back = new Set<string>()
	const walk = (name: string) => {
		seen.add(name)
		walking.add(name)
		found.push(name)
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
	// 2. how far along each step is: the longest path to it from the start
	const rank = new Map<string, number>(known(definition.start) ? [[definition.start, 0]] : [])
	const into = new Map<string, Array<{ from: string; at: number }>>()
	for (const name of finished.toReversed()) {
		ways(name).forEach((way, at) => {
			if (known(way.to) && !back.has(`${name}\u0000${at}`)) {
				rank.set(way.to, Math.max(rank.get(way.to) ?? 0, (rank.get(name) ?? 0) + 1))
				into.set(way.to, [...(into.get(way.to) ?? []), { from: name, at }])
			}
		})
	}
	// 3. each step goes after the last step that leads to it, under it; a tie goes to the one found first
	const rankOf = (name: string) => rank.get(name) ?? 0
	const order = found.toSorted(
		(a, b) => rankOf(a) - rankOf(b) || found.indexOf(a) - found.indexOf(b),
	)
	const parent = new Map<string, { from: string; at: number }>()
	for (const name of order) {
		const best = (into.get(name) ?? []).reduce<{ from: string; at: number } | undefined>(
			(chosen, each) =>
				chosen === undefined || rankOf(each.from) > rankOf(chosen.from) ? each : chosen,
			undefined,
		)
		if (best !== undefined) {
			parent.set(name, best)
		}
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
					under: false,
				})),
			})
		}
	}
	return placed
}

/**
 * A way out that does not lead to the step set in right under it, as a line on the step: where the
 * path goes, by the number a person reads, or that it ends the run. "If it fails, goes to step 6, Done".
 */
export const wayWords = (definition: Definition, way: Way): string => {
	const where =
		way.to === null || way.number === null
			? "ends the run"
			: `goes to step ${way.number}, ${nameWords(way.to)}`
	return way.via === null
		? `${where.charAt(0).toUpperCase()}${where.slice(1)}`
		: `${inWords(definition, way.via)}, ${where}`
}

const FILLED = /\{\{\s*([^}]+?)\s*\}\}/gu

/** The texts a step fills in from the run, as written. */
const textsOf = (step: Step): ReadonlyArray<string> => {
	switch (step.kind) {
		case "agent":
			return [step.prompt]
		case "tool":
		case "act":
			return [JSON.stringify(step.input)]
		case "web":
			return [step.url, ...Object.values(step.headers ?? {}), step.body ?? ""]
		case "code":
			return [step.script]
		case "if":
			// a rule with a comparison fills in what it compares, besides the words that say it
			return step.rules.flatMap((rule) =>
				rule.test === undefined
					? [rule.when]
					: comparisonsOf(rule.test).flatMap((comparison) => [
							comparison.value,
							String(comparison.to ?? ""),
						]),
			)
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

/** The path inside a `{{…}}`: a format step's formatters follow it, as in `trigger.body.title | trim`. */
const pathOf = (inside: string): string => (inside.split("|")[0] ?? "").trim()

/** What a text fills in at run time, each once in the order written: `trigger.body.title`. */
export const pathsIn = (text: string): ReadonlyArray<string> => [
	...new Set([...text.matchAll(FILLED)].map((found) => pathOf(found[1] ?? ""))),
]

/** What a step fills in at run time, each once in the order written: `trigger.body.title`. */
export const filledIn = (step: Step): ReadonlyArray<string> => [
	...new Set(textsOf(step).flatMap((text) => pathsIn(text))),
]

/** Each kind of step as a person reads it: a bot works, not an agent. */
export const STEP_WORDS = {
	agent: "bot",
	tool: "tool",
	act: "Kira action",
	web: "web request",
	code: "code",
	if: "if",
	decide: "decide",
	transform: "format",
	loop: "for each",
	wait: "wait",
	approve: "approval",
	sub: "automation",
	parallel: "at once",
	end: "end",
} as const satisfies Record<Step["kind"], string>

const KIND_WORDS = new Map<string, string>(Object.entries(STEP_WORDS))

/**
 * A step's title, as its automation's page heads its row and a run names it: "write_summary" is
 * "Write summary", and a step never named reads as its kind, "Bot". `kind` is null when a run
 * doesn't say it.
 */
export const stepTitle = (name: string, kind: string | null): string => {
	const words = kind === null ? undefined : KIND_WORDS.get(kind)
	return kind !== null && words !== undefined && unnamed(name, kind)
		? nameWords(words)
		: nameWords(name)
}

/** A step as a person reads it on its automation's page: "step 1, Work", by where a run takes it. */
export const stepCalled = (definition: Definition, name: string): string => {
	const at = stepsInOrder(definition).findIndex((placed) => placed.name === name)
	return at === -1 ? nameWords(name) : `step ${at + 1}, ${nameWords(name)}`
}

/** What a run a filter stopped says: done, filtered out, and at which step; none for any other run. */
export const filteredWords = (
	definition: Definition | undefined,
	why: string | null,
): string | null => {
	const step = filteredAt(why)
	return step === null
		? null
		: definition === undefined
			? "Filtered out"
			: `Filtered out at ${stepCalled(definition, step)}`
}

/** What a step fills in at run time that can't be said from the definition, in words. */
export const FILLED_WHEN_IT_RUNS = "a value filled in when it runs"

/** A step a filled-in path names, as words read it: "step 1, Work", and whether a bot writes it. */
export interface NamedStep {
	readonly called: string
	readonly writes: boolean
}

/**
 * What one thing filled in at run time is, in words, with its steps found by `stepNamed`: a saved
 * definition's on its page, a draft's in the builder.
 */
export const pathWords = (
	path: string,
	stepNamed: (id: string) => NamedStep | undefined,
	/** the type of record that starts the run, whose fields are said by name */
	on?: EventOn,
): string => {
	const [root, id, ...rest] = path.split(".")
	if (root === "nodes" && id !== undefined) {
		const step = stepNamed(id)
		return step === undefined
			? FILLED_WHEN_IT_RUNS
			: `what ${step.called}, ${step.writes ? "wrote" : "gave"}`
	}
	if (root === "trigger" && id === "body") {
		const [field] = rest
		return field === undefined
			? "what started it"
			: `the ${rest.length === 1 ? startedWords(on, field) : rest.join(" ")} of what started it`
	}
	return FILLED_WHEN_IT_RUNS
}

/** The type of record that starts an automation's runs, where one does. */
const recordStarting = (trigger: Definition["trigger"]): EventOn | undefined => {
	switch (trigger.kind) {
		case "event":
		case "date":
		case "manual":
			return trigger.on
		case "queue":
			return RECORD_VIEWS[trigger.view]
		case "webhook":
		case "email":
		case "schedule":
			return undefined
	}
}

/**
 * What one thing filled in at run time is, in words, read against the definition's steps: another
 * step's output is what that step wrote or gave, the trigger's body is what started the run, and
 * anything else is a value filled in when it runs.
 */
export const filledWords = (definition: Definition, path: string): string =>
	pathWords(
		path,
		(id) => {
			const step = definition.steps[id]
			return step === undefined
				? undefined
				: { called: stepCalled(definition, id), writes: step.kind === "agent" }
		},
		recordStarting(definition.trigger),
	)

/** A text with each thing it fills in at run time said in words: never a `{{…}}`. */
export const inWords = (definition: Definition, text: string): string =>
	text.replaceAll(FILLED, (_, path: string) => filledWords(definition, pathOf(path)))

/** Words and what is filled in when it runs, in order: each fill said in words, marked as one. */
export const filledParts = (
	definition: Definition,
	text: string,
): ReadonlyArray<{ readonly words: string; readonly filled: boolean }> =>
	// split by a pattern with one group: the words, then each fill's path, in turn
	text
		.split(new RegExp(FILLED.source, "u"))
		.map((part, at) =>
			at % 2 === 0
				? { words: part, filled: false }
				: { words: filledWords(definition, pathOf(part)), filled: true },
		)
		.filter((part) => part.words !== "")

/**
 * A step's sentence in parts, so what it is given when it runs can be drawn as a value, not as
 * words of the sentence. SEEN: a prompt ending in its input read "…as its description. what
 * started it"
 */
export const stepSentenceParts = (
	definition: Definition,
	step: Step,
	/** another automation's title, by its id */
	titled: (automation: string) => string | undefined = () => undefined,
): ReadonlyArray<{ readonly words: string; readonly filled: boolean }> =>
	step.kind === "agent"
		? filledParts(definition, step.prompt)
		: step.kind === "decide"
			? filledParts(definition, step.question)
			: [{ words: stepSentence(definition, step, titled), filled: false }]

/** ", using what step 1, Work, wrote": what a step fills in that its sentence doesn't show. */
/** What is said of a step's retries: nothing without any. */
const retrying = (step: Step): string =>
	(step.kind === "web" || step.kind === "act") && step.retries !== undefined
		? `; tried ${step.retries.times === 1 ? "once more" : `${step.retries.times} more times`} if it fails, ${step.retries.backoffSeconds} ${step.retries.backoffSeconds === 1 ? "second" : "seconds"} apart`
		: ""

const using = (definition: Definition, step: Step, said = ""): string => {
	const words = [...new Set(filledIn(step).map((path) => filledWords(definition, path)))].filter(
		(each) => !said.includes(each),
	)
	return words.length === 0 ? "" : `, using ${listed(words)}`
}

/**
 * What an action does, with what it fills in said in its place, and what its line has no room for
 * after it. SEEN: "Post a message: Urgent: {{trigger.body.title}}, using the title of what started it"
 */
const actSentence = (definition: Definition, step: Extract<Step, { kind: "act" }>): string => {
	const { input } = step
	const said = actWords(
		step.command,
		isRecord(input)
			? Object.fromEntries(
					Object.entries(input).map(([field, value]) => [
						field,
						typeof value === "string" ? inWords(definition, value) : value,
					]),
				)
			: input,
	)
	return `${said}${using(definition, step, said)}${retrying(step)}`
}

/** Where a web step sends, by its host; null when the address is filled in when it runs. */
const hostOf = (url: string): string | null => /^[a-z]+:\/\/([^/?#{}]+)/iu.exec(url)?.[1] ?? null

/**
 * What a step does, in one plain sentence for its automation's page: what it fills in at run time
 * in words, and no step's id.
 */
export const stepSentence = (
	definition: Definition,
	step: Step,
	titled: (automation: string) => string | undefined = () => undefined,
): string => {
	switch (step.kind) {
		case "agent":
			return inWords(definition, step.prompt)
		case "tool":
			return `Calls ${step.tool ?? "a tool picked when it runs"} in ${step.connection ?? "an app picked when it runs"}${using(definition, step)}`
		case "act":
			return actSentence(definition, step)
		case "web":
			return `Sends a ${step.method} request to ${hostOf(step.url) ?? "an address filled in when it runs"}${using(definition, step)}${retrying(step)}`
		case "code":
			return `Runs a script${step.tools.length === 0 ? "" : ` that calls ${listed(step.tools.map((tool) => tool.tool))}`}${using(definition, step)}`
		case "if":
			return `Goes one way of ${step.rules.length + 1}, by ${step.rules.length === 1 ? "a rule" : `${step.rules.length} rules`}${using(definition, step)}`
		case "decide":
			return inWords(definition, step.question)
		case "transform":
			return `Makes ${inWords(definition, step.template)}`
		case "loop":
			return `For each of ${inWords(definition, step.items)}, at most ${step.max}`
		case "wait":
			return `Waits ${waitWords(String(step.seconds))}`
		case "approve":
			return `Asks a person: ${inWords(definition, step.message)}`
		case "sub":
			// Checkfu cannot hand a woken run a value yet: what the other automation answers stays there
			return `Runs ${titled(step.automation) ?? "another automation"}; its result isn't passed on yet`
		case "parallel":
			return `Runs ${listed(step.branches.map((branch) => stepCalled(definition, branch)))} at once`
		case "end":
			return step.result === undefined || step.result === ""
				? "Ends the run"
				: `Ends the run, answering ${inWords(definition, step.result)}`
	}
}
