import { exitsOf, InputNames, StepId } from "@kira/board/AutomationDefinition"
import type { Definition } from "@kira/board/AutomationDefinition"
import { formatProblems } from "@kira/board/AutomationFormat"
import { RuleTest, testProblem, comparisonsOf } from "@kira/board/RuleTests"
import { Option, Schema } from "effect"
import { formOf, nameWords, savedOf } from "./AutomationForm.ts"

export const TEMPLATE_BYTES = 65_536
export const TOO_LARGE = "Choose a template up to 64 KiB."
const format = "kira.automation.v1"
const words = Schema.String.check(Schema.isMaxLength(4000))
const next = Schema.NullOr(StepId)
const PortableStep = Schema.Union([
	Schema.Struct({ kind: Schema.Literal("transform"), template: words, next }),
	Schema.Struct({ kind: Schema.Literal("end"), result: Schema.optional(words) }),
	Schema.Struct({
		kind: Schema.Literal("if"),
		rules: Schema.Array(
			Schema.Struct({ when: words, test: Schema.optional(RuleTest), next }),
		).check(Schema.isMinLength(1), Schema.isMaxLength(10)),
		otherwise: next,
		filter: Schema.optional(Schema.Literal(true)),
	}),
])
const Template = Schema.Struct({
	format: Schema.Literal(format),
	trigger: Schema.Struct({ kind: Schema.Literal("manual"), inputs: Schema.optional(InputNames) }),
	start: StepId,
	steps: Schema.Record(StepId, PortableStep),
})
const decode = Schema.decodeUnknownOption(Template, { onExcessProperty: "error" })
const same = Schema.toEquivalence(Template)
const parse = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Unknown))
const project = ({ trigger, start, steps }: Definition) => ({ format, trigger, start, steps })
const fits = (text: string) => new TextEncoder().encode(text).length <= TEMPLATE_BYTES

// Only outputs available on every incoming path may be read at a join.
const check = ({ trigger, start, steps }: typeof Template.Type): string | undefined => {
	const names = Object.keys(steps)
	if (names.length === 0 || names.length > 32) {
		return "A template needs 1 to 32 steps."
	}
	if (!Object.hasOwn(steps, start)) {
		return `Missing first step ${start}.`
	}
	const before = new Map<string, Array<string>>(names.map((name) => [name, []]))
	for (const [id, step] of Object.entries(steps)) {
		if (id === "constructor" || id === "prototype") {
			return `Reserved step name ${id}.`
		}
		for (const edge of exitsOf(step)) {
			if (edge === null) {
				continue
			}
			const incoming = before.get(edge)
			if (!incoming) {
				return `${id} points to missing step ${edge}.`
			}
			incoming.push(id)
		}
	}
	const after = new Map<string, Set<string>>()
	while (after.size < names.length) {
		const entry = Array.from(before).find(
			([name, parents]) => !after.has(name) && parents.every((parent) => after.has(parent)),
		)
		if (!entry) {
			return "The template contains a cycle."
		}
		const [name, parents] = entry
		if (name !== start && parents.length === 0) {
			return `${name} cannot be reached.`
		}
		const known = new Set(
			names.filter(
				(id) => parents.length > 0 && parents.every((parent) => after.get(parent)?.has(id)),
			),
		)
		const step = steps[name]
		if (!step) {
			return "Missing step."
		}
		const fields: Array<[string, string]> = []
		if (step.kind === "if") {
			for (const [i, rule] of step.rules.entries()) {
				const at = `${name}.rules[${i}]`
				fields.push([at + ".when", rule.when])
				if (rule.test) {
					const why = testProblem(rule.test)
					if (why) {
						return `${at} ${why}`
					}
					for (const [index, c] of comparisonsOf(rule.test).entries()) {
						fields.push([`${at}.test[${index}].value`, c.value])
						if (typeof c.to === "string") {
							fields.push([`${at}.test[${index}].to`, c.to])
						}
					}
				}
			}
		} else if (step.kind === "transform") {
			const why = formatProblems(step.template)[0]
			if (why) {
				return `${name}.template ${why}`
			}
			fields.push([name + ".template", step.template])
		} else if (step.result !== undefined) {
			fields.push([name + ".result", step.result])
		}
		for (const [where, text] of fields) {
			const hole = /\{\{([^{}]+)\}\}/gu
			if (/\{\{|\}\}/u.test(text.replaceAll(hole, ""))) {
				return `Incomplete reference in ${where}.`
			}
			for (const match of text.matchAll(hole)) {
				const [path = "", ...chain] = (match[1] ?? "").split("|").map((part) => part.trim())
				const [root, key, field, ...rest] = path.split(".")
				if (
					field &&
					key &&
					rest.length === 0 &&
					(chain.length === 0 || step.kind === "transform") &&
					((root === "trigger" && key === "body" && trigger.inputs?.includes(field)) ||
						(root === "nodes" && field === "output" && known.has(key)))
				) {
					continue
				}
				return `Unsupported reference in ${where} — ${path}.`
			}
		}
		if (step.kind === "transform") {
			known.add(name)
		}
		after.set(name, known)
	}
	return undefined
}

type Review =
	| { error: string; text?: never; definition?: never }
	| { definition: Definition; text: string; error?: never }
const review = (value: unknown): Review => {
	const decoded = decode(value)
	if (Option.isNone(decoded)) {
		return { error: "Choose a kira v1 manual template with only conditions, Format and End steps." }
	}
	const template = decoded.value
	const why = check(template)
	if (why) {
		return { error: why }
	}
	const { trigger, start, steps } = template
	const definition: Definition = { trigger, start, steps, budget: 100, bot: "" }
	const read = formOf(definition)
	if ("why" in read) {
		return { error: read.why }
	}
	const saved = savedOf(read.form)
	if ("refused" in saved) {
		return { error: saved.refused }
	}
	const written = decode(project(saved.definition))
	if (Option.isNone(written) || !same(template, written.value)) {
		return { error: "The builder cannot preserve this graph exactly." }
	}
	const text = JSON.stringify(template, null, 2)
	return fits(text) ? { definition, text } : { error: TOO_LARGE }
}

export const readTemplate = (text: string): Review => {
	if (!fits(text)) {
		return { error: TOO_LARGE }
	}
	const value = parse(text)
	return Option.isNone(value) ? { error: "This file is not valid JSON." } : review(value.value)
}

export const templateOf = (definition: Definition): Review => {
	if (definition.trigger.kind !== "manual") {
		return { error: "Only an automation run by hand can be exported." }
	}
	if (definition.trigger.on !== undefined) {
		return {
			error:
				"Only an automation that appears nowhere in particular can be exported; this one is run on a record.",
		}
	}
	for (const [name, step] of Object.entries(definition.steps)) {
		if (step.kind !== "if" && step.kind !== "transform" && step.kind !== "end") {
			return {
				error: `Only If, Format and End steps can be exported, and “${nameWords(name)}” is another kind.`,
			}
		}
	}
	return review(project(definition))
}
