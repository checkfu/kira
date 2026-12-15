import type { Definition, Step } from "@kira/board/Automations"
import { nameWords, unnamed } from "./AutomationForm.ts"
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

/** What a text fills in at run time, each once in the order written: `trigger.body.title`. */
export const pathsIn = (text: string): ReadonlyArray<string> => [
	...new Set([...text.matchAll(FILLED)].map((found) => found[1] ?? "")),
]

/** What a step fills in at run time, each once in the order written: `trigger.body.title`. */
export const filledIn = (step: Step): ReadonlyArray<string> => [
	...new Set(textsOf(step).flatMap((text) => pathsIn(text))),
]

/** Each kind of step as a person reads it: a bot works, not an agent. */
export const STEP_WORDS = {
	agent: "bot",
	tool: "tool",
	web: "web request",
	code: "code",
	if: "if",
	decide: "decide",
	transform: "transform",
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
): string => {
	const [root, id, ...rest] = path.split(".")
	if (root === "nodes" && id !== undefined) {
		const step = stepNamed(id)
		return step === undefined
			? FILLED_WHEN_IT_RUNS
			: `what ${step.called}, ${step.writes ? "wrote" : "gave"}`
	}
	if (root === "trigger" && id === "body") {
		return rest.length === 0 ? "what started it" : `the ${rest.join(" ")} of what started it`
	}
	return FILLED_WHEN_IT_RUNS
}

/**
 * What one thing filled in at run time is, in words, read against the definition's steps: another
 * step's output is what that step wrote or gave, the trigger's body is what started the run, and
 * anything else is a value filled in when it runs.
 */
export const filledWords = (definition: Definition, path: string): string =>
	pathWords(path, (id) => {
		const step = definition.steps[id]
		return step === undefined
			? undefined
			: { called: stepCalled(definition, id), writes: step.kind === "agent" }
	})

/** A text with each thing it fills in at run time said in words: never a `{{…}}`. */
export const inWords = (definition: Definition, text: string): string =>
	text.replaceAll(FILLED, (_, path: string) => filledWords(definition, path))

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
				: { words: filledWords(definition, part), filled: true },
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
): ReadonlyArray<{ readonly words: string; readonly filled: boolean }> =>
	step.kind === "agent"
		? filledParts(definition, step.prompt)
		: step.kind === "decide"
			? filledParts(definition, step.question)
			: [{ words: stepSentence(definition, step), filled: false }]

/** ", using what step 1, Work, wrote": what a step fills in that its sentence doesn't show. */
const using = (definition: Definition, step: Step): string => {
	const words = [...new Set(filledIn(step).map((path) => filledWords(definition, path)))]
	return words.length === 0 ? "" : `, using ${listed(words)}`
}

/** Where a web step sends, by its host; null when the address is filled in when it runs. */
const hostOf = (url: string): string | null => /^[a-z]+:\/\/([^/?#{}]+)/iu.exec(url)?.[1] ?? null

/**
 * What a step does, in one plain sentence for its automation's page: what it fills in at run time
 * in words, and no step's id.
 */
export const stepSentence = (definition: Definition, step: Step): string => {
	switch (step.kind) {
		case "agent":
			return inWords(definition, step.prompt)
		case "tool":
			return `Calls ${step.tool ?? "a tool picked when it runs"} in ${step.connection ?? "an app picked when it runs"}${using(definition, step)}`
		case "web":
			return `Sends a ${step.method} request to ${hostOf(step.url) ?? "an address filled in when it runs"}${using(definition, step)}`
		case "code":
			return `Runs a script${step.tools.length === 0 ? "" : ` that calls ${listed(step.tools.map((tool) => tool.tool))}`}${using(definition, step)}`
		case "if":
			return `Goes one way of ${step.rules.length + 1}, by ${step.rules.length === 1 ? "a rule" : `${step.rules.length} rules`}${using(definition, step)}`
		case "decide":
			return inWords(definition, step.question)
		case "transform":
			return `Reshapes ${inWords(definition, step.template)}`
		case "loop":
			return `For each of ${inWords(definition, step.items)}, at most ${step.max}`
		case "wait":
			return `Waits ${step.seconds} ${step.seconds === 1 ? "second" : "seconds"}`
		case "approve":
			return `Asks a person: ${inWords(definition, step.message)}`
		case "sub":
			// Checkfu cannot hand a woken run a value yet: what the other automation answers stays there
			return `Runs automation ${step.automation}; its result isn't passed on yet`
		case "parallel":
			return `Runs ${listed(step.branches.map((branch) => stepCalled(definition, branch)))} at once`
		case "end":
			return step.result === undefined || step.result === ""
				? "Ends the run"
				: `Ends the run, answering ${inWords(definition, step.result)}`
	}
}
