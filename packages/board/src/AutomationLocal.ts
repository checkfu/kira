import type { Schema } from "effect"
import { fillText } from "./AutomationFill.ts"
import { STEP_WORDS, stepsInOrder } from "./AutomationOrder.ts"
import type { Definition, Step } from "./Automations.ts"
import { comparisonsOf } from "./RuleTests.ts"
import type { RuleComparison, RuleTest } from "./RuleTests.ts"
import { isList } from "./JsonValues.ts"

// A run kira drives itself, with no agent service: the steps that need no model and no outside
// call, read here as pure decisions. What a step does next is decided from the trigger's body and
// what the steps before it gave; what it does to kira (an action, a wait, an approval, another
// automation) is the runner's, which calls the one act executor (ActRun.ts) for an action, so a
// local run and one on the agent service are held, marked and chained the same.

type Json = Schema.Json

/** The kinds of step kira runs itself: they need no model, no connection and nothing outside. */
const LOCAL_STEPS: ReadonlySet<Step["kind"]> = new Set([
	"act",
	"if",
	"wait",
	"sub",
	"end",
	"approve",
	"chat",
])

/**
 * The first step kira's own runner can't run, by its id, its kind and its place as its page numbers
 * it (the first is 1): the one that needs the agent service. None when every step is one kira runs
 * itself. SEEN: "Step 2, For each" of a For each at step 1, whose item's step was kept before it.
 */
export const needsHostAt = (
	definition: Definition,
): { readonly step: string; readonly kind: Step["kind"]; readonly number: number } | undefined => {
	const steps = stepsInOrder(definition)
	const at = steps.findIndex(({ step }) => !LOCAL_STEPS.has(step.kind))
	const found = steps[at]
	return found === undefined
		? undefined
		: { step: found.name, kind: found.step.kind, number: at + 1 }
}

/** That step in words: "Step 1, For each, needs the agent service". */
export const needsHostWords = (needs: {
	readonly number: number
	readonly kind: Step["kind"]
}): string => {
	const word = STEP_WORDS[needs.kind]
	return `Step ${needs.number}, ${word.slice(0, 1).toUpperCase()}${word.slice(1)}, needs the agent service`
}

/** Whether every step of a definition is one kira runs itself: then its runs need no agent service. */
export const localSafe = (definition: Definition): boolean =>
	Object.values(definition.steps).every((step) => LOCAL_STEPS.has(step.kind))

export const returnsLocally = (definition: Definition | undefined): boolean =>
	definition !== undefined &&
	localSafe(definition) &&
	Object.values(definition.steps).some((step) => step.kind === "end" && step.result !== undefined)

/** What a step reads: the trigger's body, and what each step before it gave back. */
export interface Scope {
	readonly trigger: Json | null
	readonly outputs: ReadonlyMap<string, Json>
}

/**
 * A text filled in as the host fills it: each placeholder once, in one pass, and one it can't find
 * as nothing. What a value holds is never read again: someone's words that hold `{{name}}` come
 * out as those very characters.
 */
export const fillAll = (text: string, scope: Scope): string => fillText(text, scope, "")

/** An action's input with each string filled in, as the pieces the agent service sends are. */
export const fillInput = (input: Json, scope: Scope): Json => {
	if (typeof input === "string") {
		return fillAll(input, scope)
	}
	if (isList(input)) {
		return input.map((each) => fillInput(each, scope))
	}
	if (typeof input === "object" && input !== null) {
		return Object.fromEntries(
			Object.entries(input).map(([key, each]) => [key, fillInput(each, scope)]),
		)
	}
	return input
}

const numberOf = (text: string): number | undefined => {
	const found = Number(text)
	return text.trim() !== "" && Number.isFinite(found) ? found : undefined
}

/** One comparison, as the agent service judges it: text, and numbers where both read as one. */
const holds = (comparison: RuleComparison, scope: Scope): boolean => {
	const value = fillAll(comparison.value, scope)
	const to = comparison.to === undefined ? "" : String(comparison.to)
	const [left, right] = [numberOf(value), numberOf(to)]
	switch (comparison.op) {
		case "is":
			return left !== undefined && right !== undefined ? left === right : value === to
		case "isNot":
			return left !== undefined && right !== undefined ? left !== right : value !== to
		case "contains":
			return value.includes(to)
		case "gt":
			return left !== undefined && right !== undefined && left > right
		case "gte":
			return left !== undefined && right !== undefined && left >= right
		case "lt":
			return left !== undefined && right !== undefined && left < right
		case "lte":
			return left !== undefined && right !== undefined && left <= right
		case "isNotEmpty":
			return value !== ""
	}
}

/** A rule's test: every comparison holds, or any one does. */
export const testHolds = (test: RuleTest, scope: Scope): boolean =>
	"all" in test
		? comparisonsOf(test).every((each) => holds(each, scope))
		: comparisonsOf(test).some((each) => holds(each, scope))

/** Whether the step at `id` is a filter whose comparison does not hold: the run ends there, filtered out. */
export const filtersOut = (definition: Definition, id: string, scope: Scope): boolean => {
	const step = definition.steps[id]
	return (
		step?.kind === "if" &&
		step.filter === true &&
		!step.rules.some((rule) => rule.test !== undefined && testHolds(rule.test, scope))
	)
}

/** What a step does when its turn comes. */
export type Turn =
	| {
			readonly _tag: "Act"
			readonly command: string
			readonly input: Json
			readonly next: string | null
			readonly failed: string | null
	  }
	| { readonly _tag: "Go"; readonly to: string | null }
	| { readonly _tag: "Wait"; readonly seconds: number; readonly to: string | null }
	| {
			readonly _tag: "Chat"
			readonly prompt: string
			readonly bot: string | null
			readonly runsIn: "chat" | "local"
			/** the model its own chat runs on; null for the bot's */
			readonly model: string | null
			readonly queue: boolean
			readonly to: string | null
	  }
	| {
			readonly _tag: "Ask"
			readonly message: string
			readonly yes: string | null
			readonly no: string | null
	  }
	| {
			readonly _tag: "Sub"
			readonly requireResult: boolean
			readonly automation: string
			readonly to: string | null
	  }
	| { readonly _tag: "End"; readonly result: string | null }
	| { readonly _tag: "Cannot"; readonly why: string }

/** What the step at `id` does, given what the run holds. */
export const turnOf = (definition: Definition, id: string, scope: Scope): Turn => {
	const step = definition.steps[id]
	if (step === undefined) {
		return { _tag: "Cannot", why: `${id} is not a step.` }
	}
	switch (step.kind) {
		case "act":
			return {
				_tag: "Act",
				command: step.command,
				input: fillInput(step.input, scope),
				next: step.next,
				failed: step.failed ?? null,
			}
		case "if": {
			// the first rule that holds; a rule with a comparison is that comparison, one with only text
			// holds when the text reads as true
			const found = step.rules.find((rule) =>
				rule.test === undefined
					? ["true"].includes(fillAll(rule.when, scope).trim())
					: testHolds(rule.test, scope),
			)
			return { _tag: "Go", to: found === undefined ? step.otherwise : found.next }
		}
		case "wait":
			return { _tag: "Wait", seconds: step.seconds, to: step.next }
		case "approve":
			return { _tag: "Ask", message: fillAll(step.message, scope), yes: step.yes, no: step.no }
		case "sub":
			return {
				_tag: "Sub",
				requireResult: step.requireResult === true,
				automation: step.automation,
				to: step.next,
			}
		case "end":
			return {
				_tag: "End",
				result: step.result === undefined ? null : fillAll(step.result, scope),
			}
		case "chat":
			return {
				_tag: "Chat",
				prompt: fillAll(step.prompt, scope),
				bot: step.bot ?? null,
				runsIn: step.model === undefined ? (step.runsIn ?? "chat") : "local",
				model: step.model ?? null,
				queue: step.queue === true,
				to: step.next,
			}
		default:
			return { _tag: "Cannot", why: `A ${step.kind} step needs the agent service.` }
	}
}
