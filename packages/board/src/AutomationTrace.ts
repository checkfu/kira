import { actWords } from "./ActCatalog.ts"
import { BACK, botLoopOf, ITEM, MORE } from "./AutomationBotLoop.ts"
import { decisionsIn, JUDGE, ofDecision } from "./AutomationDecide.ts"
import { filledIn, runInput } from "./AutomationFill.ts"
import { stepsInOrder } from "./AutomationOrder.ts"
import { heldIn } from "./AutomationParallel.ts"
import { OUTPUT_MOST, shownOutput } from "./AutomationGraph.ts"
import { toolNameOf } from "./AutomationTools.ts"
import type { Definition, Step, Traced, TraceStep } from "./Automations.ts"
import { isList, isRecord } from "./JsonValues.ts"
import { requestWords } from "./WebHeaders.ts"
import { Option, Schema } from "effect"

type Json = Schema.Json

// A run's steps as a person reads them. Checkfu answers each step it ran with what went wrong
// there and what it gave back, and keeps no step's filled-in input. So beside each, kira puts the
// step as its version wrote it, and that text filled in from what it holds (AutomationFill.ts),
// never a value it would have to guess. Steps of the version the run never came to are listed
// after, saying so.

/** A step Checkfu ran, with nothing yet of what its version wrote. */
export const ranStep = (
	ran: Pick<TraceStep, "step"> & Partial<Omit<TraceStep, "step">>,
): TraceStep => ({
	failed: null,
	output: null,
	kind: null,
	written: null,
	filled: null,
	reached: true,
	tookMs: null,
	tokens: null,
	micros: null,
	went: null,
	failedAs: null,
	within: null,
	item: null,
	...ran,
})

const cut = (text: string): string =>
	text.length > OUTPUT_MOST ? `${text.slice(0, OUTPUT_MOST)}…` : text

const shownText = (value: Json): string => {
	const shown = shownOutput(value)
	return typeof shown === "string" ? shown : JSON.stringify(shown, null, 2)
}

const cutOrNone = (text: string | null): string | null => (text === null ? null : cut(text))

/**
 * A step as its version wrote it, as text a person reads: its words, its request, its rules.
 * Nothing in it is filled in, and a tool's input goes through the same hiding as an output.
 */
const wordsOf = (step: Step): string | null => {
	switch (step.kind) {
		case "agent":
			return step.prompt
		case "tool":
			return `${step.connection ?? "(no app)"} · ${toolNameOf(step) ?? "(no tool)"}\n${shownText(step.input)}`
		case "web":
			return requestWords(step)
		case "code":
			return step.script
		case "act":
			return actWords(step.command, step.input)
		case "chat":
			return step.prompt
		case "if":
			return [
				...step.rules.map((rule) => `If ${rule.when}: ${rule.next ?? "end"}`),
				`Otherwise: ${step.otherwise ?? "end"}`,
			].join("\n")
		case "decide":
			return [
				step.question,
				...Object.entries(step.paths).map(([answer, next]) => `${answer}: ${next ?? "end"}`),
			].join("\n")
		case "transform":
			return step.template
		case "loop":
			return `For each of ${step.items}, at most ${step.max}: ${step.each}`
		case "wait":
			return `${step.seconds} seconds`
		case "approve":
			return step.message
		case "sub":
			return step.automation
		case "parallel":
			return step.branches.join(", ")
		case "end":
			return step.result ?? null
	}
}

/** The same, cut as an output is. */
export const writtenOf = (step: Step): string | null => cutOrNone(wordsOf(step))

/** How Checkfu names a loop that failed before any item began: its list was none, or too long. */
const NONE_BEGAN: ReadonlySet<string> = new Set([
	"workflow_each_items_invalid",
	"workflow_step_limit",
])

/**
 * What a loop ran for each item, which Checkfu keeps no steps of: it answers the loop with what
 * each item gave back, in their order, or with the first failure alone. So each answer is one time
 * the inner step ran; a loop that failed ran it, and which item failed is not said.
 */
const eachTime = (step: TraceStep, definition: Definition): ReadonlyArray<TraceStep> => {
	const wrote = definition.steps[step.step]
	if (wrote?.kind !== "loop" || definition.steps[wrote.each]?.kind === "agent") {
		return []
	}
	if (step.failed !== null) {
		return step.failedAs !== null && NONE_BEGAN.has(step.failedAs)
			? []
			: [ranStep({ step: wrote.each, failed: step.failed, within: step.step })]
	}
	const gave = step.output
	return isList(gave)
		? gave.map((output, at) =>
				ranStep({
					step: wrote.each,
					output,
					within: step.step,
					item: { at: at + 1, of: gave.length },
				}),
			)
		: [ranStep({ step: wrote.each, within: step.step })]
}

/**
 * A run's steps with each loop of a bot's step as the one loop its version wrote: the steps that go
 * round (AutomationBotLoop.ts) are put away, and each time the bot worked is for the item it had.
 * The loop stands where it began, and is not done until its last step is.
 */
const loopsAsWritten = (
	definition: Definition,
	ran: ReadonlyArray<TraceStep>,
): ReadonlyArray<TraceStep> => {
	const loops = Object.entries(definition.steps).flatMap(([name]) => {
		const each = botLoopOf(definition, name)?.loop.each
		return each === undefined ? [] : [{ name, each }]
	})
	return loops.reduce<ReadonlyArray<TraceStep>>((steps, { name, each }) => {
		const items = steps.filter(({ step }) => step === `${name}${ITEM}`)
		const [first] = items
		if (first === undefined) {
			return steps
		}
		const told = items.map(({ output }) => (isRecord(output) ? output["of"] : undefined))
		const of = told.find((count) => typeof count === "number")
		const failed = steps.find(
			({ step, failed: why }) => why !== null && [each, `${name}${ITEM}`, name].includes(step),
		)
		const over = steps.find(({ step }) => step === name)
		const loop = ranStep({
			step: name,
			output: over?.output ?? null,
			failed: failed?.failed ?? null,
			failedAs: failed?.failedAs ?? null,
			reached: over !== undefined || failed !== undefined,
		})
		let at = 0
		return steps.flatMap((step) => {
			// which item, as the step that takes it says: a retry goes on at a later one than the first
			if (step.step === `${name}${ITEM}` && isRecord(step.output)) {
				const { index } = step.output
				at = typeof index === "number" ? index : at
			}
			if (step === first) {
				return [loop]
			}
			if (step.step === each) {
				at += 1
				return [{ ...step, within: name, item: of === undefined ? null : { at, of } }]
			}
			return [name, `${name}${ITEM}`, `${name}${MORE}`, `${name}${BACK}`].includes(step.step)
				? []
				: [step]
		})
	}, ran)
}

/** What some steps took between them; null when none of them says. */
const inAll = (steps: ReadonlyArray<TraceStep>, field: "tookMs" | "tokens" | "micros") =>
	steps.reduce<number | null>(
		(sum, step) => (step[field] === null ? sum : (sum ?? 0) + step[field]),
		null,
	)

/** The answer a decision gave: none while it has none, or gave one that is not among its own. */
const answerOf = (output: Json | null): string | null => {
	const answer = output !== null && isRecord(output) ? output["answer"] : undefined
	return typeof answer === "string" && answer !== "" ? answer : null
}

/**
 * A run's steps with each decision as the one step its version wrote: what asked, what read the
 * answer and the tests that went its way (AutomationDecide.ts) are one, with all they took.
 */
const decisionsAsWritten = (
	definition: Definition,
	ran: ReadonlyArray<TraceStep>,
): ReadonlyArray<TraceStep> =>
	decisionsIn(definition).reduce<ReadonlyArray<TraceStep>>((steps, name) => {
		const own = steps.filter(({ step }) => ofDecision(name, step))
		const [first] = own
		// a run from before a decision was asked so has the one step
		if (first?.step !== `${name}${JUDGE}`) {
			return steps
		}
		const output = own.findLast(({ step }) => step === name)?.output ?? null
		const failed = own.find((step) => step.failed !== null)
		const answer = answerOf(output)
		const one = ranStep({
			step: name,
			output: failed === undefined && answer !== null ? output : null,
			failed: failed?.failed ?? null,
			failedAs: failed?.failedAs ?? null,
			reached: answer !== null || failed !== undefined,
			tookMs: inAll(own, "tookMs"),
			tokens: inAll(own, "tokens"),
			micros: inAll(own, "micros"),
			went: failed === undefined ? answer : null,
		})
		return steps.flatMap((step) =>
			step === first ? [one] : ofDecision(name, step.step) ? [] : [step],
		)
	}, ran)

/** A step with what it gave back as a trace shows it. */
const shown = (step: TraceStep): TraceStep =>
	step.output === null ? step : { ...step, output: shownOutput(step.output) }

/**
 * The steps Checkfu ran, each with what its version wrote, then the version's steps the run never
 * came to. A step inside a loop or an at-once step stands under it, run or not. With no version to
 * read, the steps stand as Checkfu ran them. What a step gave back comes here whole, so a later
 * step can be filled in from it, and is cut as it leaves. `trigger` is the body the run started
 * with; null when it isn't known.
 */
export const withWritten = (
	definition: Definition | null,
	ran: ReadonlyArray<TraceStep>,
	trigger: Json | null = null,
): ReadonlyArray<TraceStep> => {
	if (definition === null) {
		return ran.map(shown)
	}
	const holders = heldIn(definition)
	const all = loopsAsWritten(definition, decisionsAsWritten(definition, ran)).flatMap((step) => [
		step,
		...eachTime(step, definition),
	])
	const filled = filledIn(definition, all, trigger, wordsOf)
	const rows = all.map((step, index): TraceStep => {
		const wrote = definition.steps[step.step]
		// a yes kira put before a step stands where that step does
		const within = step.within ?? holders.get(step.step.replace(/__[a-z]+$/u, "")) ?? null
		return wrote === undefined
			? { ...shown(step), within }
			: {
					...shown(step),
					...(wrote.kind === "decide" ? { output: answerOf(step.output) ?? step.output } : {}),
					within,
					kind: wrote.kind,
					written: writtenOf(wrote),
					filled: cutOrNone(filled[index] ?? null),
				}
	})
	/** Whether a row stands inside this step, or inside one that does. */
	const inside = (row: TraceStep, name: string): boolean => {
		for (let at = row.within; at !== null; at = holders.get(at) ?? null) {
			if (at === name) {
				return true
			}
		}
		return false
	}
	const came = new Set(all.map((step) => step.step))
	// in the order they are read, so a step that holds others is put in before them
	for (const { name, step: wrote } of stepsInOrder(definition)) {
		if (came.has(name)) {
			continue
		}
		const within = holders.get(name) ?? null
		const row = ranStep({
			step: name,
			kind: wrote.kind,
			written: writtenOf(wrote),
			reached: false,
			within,
		})
		// an at-once step is listed once it is over: until then, over what its branches did
		const first = rows.findIndex((each) => inside(each, name))
		const last =
			within === null
				? -1
				: rows.findLastIndex((each) => each.step === within || inside(each, within))
		rows.splice(first >= 0 ? first : last >= 0 ? last + 1 : rows.length, 0, row)
	}
	return rows
}

/** What a run started with, as a trace shows it: read as JSON where it is, hidden and cut as an output is. */
export const startedWith = (input: string | null): Json | null => {
	if (input === null || input.trim() === "") {
		return null
	}
	return Option.match(Schema.decodeOption(Schema.fromJsonString(Schema.Json))(input), {
		onNone: () => cut(input),
		onSome: shownOutput,
	})
}

/** A run's steps and what it started with, as its page and an agent's read of it show them. */
export const traceShown = (traced: Traced, ran: ReadonlyArray<TraceStep>) => ({
	steps: withWritten(traced.definition, ran, runInput(traced.run, traced.input)),
	started: startedWith(traced.input),
})
