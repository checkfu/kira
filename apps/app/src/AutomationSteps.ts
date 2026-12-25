import type { Definition, Step } from "@kira/board/Automations"
import { toolNameOf } from "@kira/board/AutomationTools"
import { actWords } from "@kira/board/ActCatalog"
import { STEP_WORDS, stepsInOrder } from "@kira/board/AutomationOrder"
import type { Way } from "@kira/board/AutomationOrder"
import { heldIn } from "@kira/board/AutomationParallel"
import type { EventOn } from "@kira/board/AutomationEvents"
import { startedWords } from "@kira/board/FieldWords"
import { cellPath } from "@kira/board/RowEvents"
import { isRecord } from "@kira/board/JsonValues"
import { RECORD_VIEWS } from "@kira/board/Questions"
import { comparisonsOf } from "@kira/board/RuleTests"
import { modelLabel } from "./Code.ts"
import { nameWords, unnamed } from "./AutomationForm.ts"
import { actionGives } from "./AutomationSample.ts"
import { waitWords } from "./AutomationWait.ts"
import { listed } from "./ScheduleWords.ts"
import { plural } from "./Plural.ts"

// An automation's steps as a person reads them: in the order a run takes them from its start, each
// path, loop and branch set in under the step it leaves from, and what each step fills in at run time.

/** The step a path goes to, by its number and name: "step 6, Done"; null where it goes to none. */
const stepNumbered = ({ to, number }: Pick<Way, "to" | "number">): string | null =>
	to === null || number === null ? null : `step ${number}, ${nameWords(to)}`

/**
 * A way out that does not lead to the step set in right under it, as a line on the step: where the
 * path goes, by the number a person reads, or that it ends the run. "If it fails, goes to step 6, Done".
 * A path that stops inside a loop or a branch ends that item or that branch, and the run goes on.
 */
export const wayWords = (definition: Definition, way: Way): string => {
	const next = stepNumbered(way)
	const after = way.inside === null ? null : stepNumbered(way.inside)
	const where =
		next !== null
			? `goes to ${next}`
			: way.inside === null
				? "ends the run"
				: way.inside.kind === "loop"
					? `goes on to the next item${after === null ? "" : `, and after the last to ${after}`}`
					: // the way on says where to; each other way out of the branch needs only its own end
						`ends this branch${after === null || way.via !== null ? "" : `; when every branch is done, goes to ${after}`}`
	return way.via === null
		? `${where.charAt(0).toUpperCase()}${where.slice(1)}`
		: `${inWords(definition, way.via)}, ${where}`
}

const FILLED = /\{\{\s*([^}]+?)\s*\}\}/gu

/** The texts a step fills in from the run, as written. */
const textsOf = (step: Step): ReadonlyArray<string> => {
	switch (step.kind) {
		case "agent":
		case "chat":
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

/** What a run a filter stopped at `step` says: done, filtered out, and at which step. */
export const filteredWords = (definition: Definition | undefined, step: string): string =>
	definition === undefined ? "Filtered out" : `Filtered out at ${stepCalled(definition, step)}`

/** What a step fills in at run time that can't be said from the definition, in words. */
export const FILLED_WHEN_IT_RUNS = "a value filled in when it runs"

/** A step a filled-in path names, as words read it: "step 1, Work", and whether a bot writes it. */
export interface NamedStep {
	readonly called: string
	readonly writes: boolean
	/** the parts of what it gives back, each with its name */
	readonly gives?: ReadonlyMap<string, string> | undefined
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
		const label = step?.gives?.get(rest.join("."))
		if (step !== undefined && label !== undefined) {
			return label + " from " + step.called
		}
		return step === undefined
			? FILLED_WHEN_IT_RUNS
			: `what ${step.called}, ${step.writes ? "wrote" : "gave"}`
	}
	if (root === "trigger" && id === "index") {
		return "the item's place in the list"
	}
	if (root === "trigger" && id === "item") {
		return rest.length === 0 ? "the item" : `the ${rest.join(" ")} of the item`
	}
	if (root === "trigger" && id === "body") {
		const [field] = rest
		return field === undefined
			? "what started it"
			: `the ${rest.length === 1 ? startedWords(on, field) : cellPath(on, rest).join(" ")} of what started it`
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
const filledWords = (definition: Definition, path: string): string =>
	pathWords(
		path,
		(id) => {
			const step = definition.steps[id]
			return step === undefined
				? undefined
				: {
						called: stepCalled(definition, id),
						writes: step.kind === "agent",
						gives: step.kind === "act" ? actionGives(step.command) : undefined,
					}
		},
		recordStarting(definition.trigger),
	)

/** A text with each thing it fills in at run time said in words: never a `{{…}}`. */
export const inWords = (definition: Definition, text: string): string =>
	text.replaceAll(FILLED, (_, path: string) => filledWords(definition, pathOf(path)))

/** Words and what is filled in when it runs, in order: each fill said in words, marked as one. */
const filledParts = (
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
	/** a bot's name, by its id; none for one this page doesn't know */
	named: (bot: string) => string | undefined = () => undefined,
	/** the app a connection is, by its id; none for one this page doesn't know */
	connected: (connection: string) => string | undefined = () => undefined,
): ReadonlyArray<{ readonly words: string; readonly filled: boolean }> =>
	step.kind === "agent"
		? filledParts(definition, step.prompt)
		: step.kind === "decide"
			? filledParts(definition, step.question)
			: [{ words: stepSentence(definition, step, titled, named, connected), filled: false }]

/** ", using what step 1, Work, wrote": what a step fills in that its sentence doesn't show. */
/** What is said of a step's retries: nothing without any. */
const retrying = (step: Step): string =>
	(step.kind === "web" || step.kind === "act") && step.retries !== undefined
		? `; tried ${step.retries.times === 1 ? "once more" : `${step.retries.times} more times`} if it fails, ${plural(step.retries.backoffSeconds, "second")} apart`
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
	/** a bot's name, by its id; none for one this page doesn't know */
	named: (bot: string) => string | undefined = () => undefined,
	/** the app a connection is, by its id; none for one this page doesn't know */
	connected: (connection: string) => string | undefined = () => undefined,
): string => {
	switch (step.kind) {
		case "agent":
			return inWords(definition, step.prompt)
		case "chat": {
			// a word to the bot whose chat it is; it waits for what the bot says back
			const to = named(step.bot ?? definition.bot) ?? "its bot"
			const on = step.model === undefined ? "" : `, on ${modelLabel(step.model)}`
			return `Says to ${to}${on}: “${inWords(definition, step.prompt)}”`
		}
		case "tool": {
			// the action by its name — an API action's is its operation's — and the app by the name
			// this page knows it by, never its connection id where one is given
			const action = toolNameOf(step)
			const app = step.connection === null ? undefined : connected(step.connection)
			return `Calls ${action ?? "a tool picked when it runs"} in ${app ?? step.connection ?? "an app picked when it runs"}${using(definition, step)}`
		}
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
		case "end": {
			// an end inside a branch ends that branch, and the run goes on
			const held = heldIn(definition)
			const ends = Object.entries(definition.steps).some(
				([name, each]) => each === step && held.has(name),
			)
				? "Ends this branch"
				: "Ends the run"
			return step.result === undefined || step.result === ""
				? ends
				: `${ends}, answering ${inWords(definition, step.result)}`
		}
	}
}
