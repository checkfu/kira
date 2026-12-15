import { actWords } from "./ActCatalog.ts"
import { filledIn } from "./AutomationFill.ts"
import { OUTPUT_MOST, shownOutput } from "./AutomationGraph.ts"
import type { Definition, Step, TraceStep } from "./Automations.ts"
import { requestWords } from "./WebHeaders.ts"
import { Option, Schema } from "effect"

type Json = Schema.Json

// A run's steps as a person reads them. Checkfu answers each step it ran with what went wrong
// there and what it gave back, and keeps no step's filled-in input. So beside each, Kira puts the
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
			return `${step.connection ?? "(no app)"} · ${step.tool ?? "(no tool)"}\n${shownText(step.input)}`
		case "web":
			return requestWords(step)
		case "code":
			return step.script
		case "act":
			return actWords(step.command, step.input)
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

/**
 * The steps Checkfu ran, each with what its version wrote, then the version's steps the run never
 * came to. With no version to read, the steps stand as Checkfu ran them. What a step gave back comes
 * here whole, so a later step can be filled in from it, and is cut as it leaves. `trigger` is the
 * body the run started with; null when it isn't known.
 */
export const withWritten = (
	definition: Definition | null,
	ran: ReadonlyArray<TraceStep>,
	trigger: Json | null = null,
): ReadonlyArray<TraceStep> => {
	const shown = ran.map((step) =>
		step.output === null ? step : { ...step, output: shownOutput(step.output) },
	)
	if (definition === null) {
		return shown
	}
	const filled = filledIn(definition, ran, trigger, wordsOf)
	const came = new Set(ran.map((step) => step.step))
	return [
		...shown.map((step, index) => {
			const wrote = definition.steps[step.step]
			return wrote === undefined
				? step
				: {
						...step,
						kind: wrote.kind,
						written: writtenOf(wrote),
						filled: cutOrNone(filled[index] ?? null),
					}
		}),
		...Object.entries(definition.steps)
			.filter(([id]) => !came.has(id))
			.map(([id, wrote]) =>
				ranStep({ step: id, kind: wrote.kind, written: writtenOf(wrote), reached: false }),
			),
	]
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
