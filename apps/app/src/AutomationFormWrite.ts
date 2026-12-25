import { InputNames, InputMap } from "@kira/board/AutomationDefinition"
import { waitsFor } from "./AutomationConditionForm.ts"
import { dateOn, dateUnwritten, offsetOf } from "./AutomationDateForm.ts"
import { isWaiting, whenOf } from "./AutomationEventPick.ts"
import { paceWritten } from "./AutomationPaceFields.ts"
import { writeQueue } from "./AutomationQueueForm.ts"
import { conditionsWithTable } from "./AutomationRowPick.ts"
import { notifyOf } from "./AutomationTells.ts"
import { OTHERWISE, payloadOf, stepsOf } from "./AutomationTree.ts"
import type { FlowBranch, FlowStep } from "./AutomationTree.ts"
import { WAITED_WRONG, waitedMinutes } from "./AutomationWaited.ts"
import { unwrittenTest } from "./RuleTestForm.ts"
import { unwrittenHeaders, withHeaders } from "./WebHeadersForm.ts"
import { actOf, actProblem } from "@kira/board/AutomationActs"
import { isDayField } from "@kira/board/AutomationDates"
import { BRANCHES_MOST } from "@kira/board/AutomationParallel"
import { Definition as DefinitionSchema, LOOP_MOST } from "@kira/board/Automations"
import type { Definition, EventCondition, Step, Trigger, EventValue } from "@kira/board/Automations"
import { subjectWords } from "@kira/board/FieldWords"
import { Option, Schema } from "effect"
import type {
	Form,
	FormBranch,
	FormCondition,
	FormStep,
	FormTrigger,
} from "./AutomationFormShape.ts"

/** What an "is more than" is compared with: a number where it is one, else the words as typed. */
const quantityOf = (value: typeof EventValue.Type): number | string => {
	const text = String(value ?? "").trim()
	return text !== "" && Number.isFinite(Number(text)) ? Number(text) : text
}

/** The values of an "is one of", as typed: split by commas, numbers where every one is a number. */
const valuesOf = (value: typeof EventValue.Type): ReadonlyArray<string | number> => {
	const each = String(value ?? "")
		.split(",")
		.map((part) => part.trim())
		.filter((part) => part !== "")
	return each.every((part) => Number.isFinite(Number(part))) ? each.map(Number) : each
}

export const writeCondition = ({ field, op, value }: FormCondition): EventCondition => {
	switch (op) {
		case "is":
			return { field, is: value }
		case "isNot":
			return { field, isNot: value }
		case "has":
			return { field, has: String(value ?? "") }
		case "hasNot":
			return { field, hasNot: String(value ?? "") }
		case "contains":
			return { field, contains: String(value ?? "") }
		case "notContains":
			return { field, notContains: String(value ?? "") }
		case "startsWith":
			return { field, startsWith: String(value ?? "") }
		case "gt":
			return { field, gt: quantityOf(value) }
		case "gte":
			return { field, gte: quantityOf(value) }
		case "lt":
			return { field, lt: quantityOf(value) }
		case "lte":
			return { field, lte: quantityOf(value) }
		case "isEmpty":
			return { field, isEmpty: true }
		case "isNotEmpty":
			return { field, isNotEmpty: true }
		case "in":
			return { field, in: valuesOf(value) }
	}
}

const writeTrigger = (trigger: FormTrigger): Trigger | { readonly why: string } => {
	switch (trigger.kind) {
		case "manual": {
			const names = trigger.inputs?.trim()
			if (names) {
				const inputs = names.split(",").map((name) => name.trim())
				if (!Schema.is(InputNames)(inputs)) {
					return {
						why: "Use up to 20 distinct, unreserved input names with lowercase letters, digits and underscores.",
					}
				}
				if (trigger.runOn !== null) {
					return { why: "Remove the record start before requiring inputs." }
				}
				return { kind: "manual", inputs }
			}
			return trigger.runOn === null ? { kind: "manual" } : { kind: "manual", on: trigger.runOn }
		}
		case "webhook":
			return {
				kind: trigger.kind,
				// a check of none decodes by default, and none is written: a definition says no more than it means
				...(trigger.verification === undefined || trigger.verification._tag === "None"
					? {}
					: { verification: trigger.verification }),
			}
		case "email":
			return { kind: trigger.kind }
		case "schedule":
			return {
				kind: "schedule",
				cron: trigger.cron.trim(),
				timezone: trigger.timezone.trim(),
				// a definition says no more than it means: a repeating line writes no once, no catch-up
				...(trigger.once === null ? {} : { once: trigger.once }),
				...(trigger.through === "" ? {} : { through: trigger.through }),
				...(trigger.catchUp ? { catchUp: true } : {}),
			}
		case "event": {
			const conditions = conditionsWithTable(trigger)
			return {
				kind: "event",
				on: trigger.on,
				...(trigger.project === "" ? {} : { project: trigger.project }),
				when: whenOf(trigger),
				...(conditions.length === 0 ? {} : { conditions: conditions.map(writeCondition) }),
				...(trigger.any.length === 0 ? {} : { any: trigger.any.map(writeCondition) }),
			}
		}
		case "queue":
			return writeQueue(trigger.queue)
		case "date": {
			const { field } = trigger.date
			const conditions = conditionsWithTable({ ...trigger, on: dateOn(trigger.on) })
			const timezone = trigger.timezone.trim()
			return {
				kind: "date",
				on: dateOn(trigger.on),
				field,
				// what isn't one is said before this is written: see `dateUnwritten`
				offset: offsetOf(trigger.date) ?? 0,
				// only a calendar day starts in a zone, and one left out is UTC
				...(isDayField(field) && timezone !== "UTC" ? { timezone } : {}),
				...(trigger.project === "" ? {} : { project: trigger.project }),
				...(conditions.length === 0 ? {} : { conditions: conditions.map(writeCondition) }),
				...(trigger.any.length === 0 ? {} : { any: trigger.any.map(writeCondition) }),
			}
		}
	}
}

/** Why a start isn't written yet: a condition with nothing picked would never hold, or always. */
const unpickedIn = (trigger: FormTrigger): string | undefined => {
	if (trigger.kind !== "event" && trigger.kind !== "date") {
		return undefined
	}
	for (const condition of [...trigger.conditions, ...trigger.any]) {
		const waits = waitsFor(trigger.on, condition)
		if (waits !== undefined) {
			return `What starts it asks about ${subjectWords(trigger.on, condition.field)} and compares it with nothing: ${waits}, or take the condition out.`
		}
	}
	return undefined
}

/** A thing typed that the definition can't take: where, and why. */
export interface Unwritten {
	readonly step: string | null
	readonly why: string
}

const readJson = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Json))

/** The action a tool step says, as the definition writes it: an MCP tool or an API operation. */
type PickedAction =
	| { readonly _tag: "Mcp"; readonly tool: string; readonly inputSchema: Schema.Json }
	| { readonly _tag: "Api"; readonly operation: Schema.Json }

/** What a picked action says, as the definition takes it; none for one that isn't either kind. */
const pickedAction = (held: Schema.Json): PickedAction | undefined => {
	const object = Option.getOrUndefined(Schema.decodeUnknownOption(Schema.JsonObject)(held))
	if (object === undefined) {
		return undefined
	}
	const tag: Schema.Json | undefined = object["_tag"]
	const tool: Schema.Json | undefined = object["tool"]
	const inputSchema: Schema.Json | undefined = object["inputSchema"] ?? object["input_schema"]
	const operation: Schema.Json | undefined = object["operation"]
	if (tag === "Mcp" && typeof tool === "string") {
		return { _tag: "Mcp", tool, inputSchema: inputSchema === undefined ? {} : inputSchema }
	}
	if (tag === "Api" && operation !== undefined) {
		return { _tag: "Api", operation }
	}
	return undefined
}

/**
 * One step as a definition holds it, or what is still to fill in. `asIs` writes what is there, empty
 * or not: how a draft half done is turned to text.
 */
const writeStep = (step: FormStep, next: string | null, asIs: boolean): Step | Unwritten => {
	switch (step.kind) {
		case "agent":
			return {
				kind: "agent",
				prompt: step.prompt,
				...(step.bot === undefined || step.bot === "" ? {} : { bot: step.bot }),
				next,
			}
		case "chat":
			return {
				kind: "chat",
				prompt: step.prompt,
				...(step.bot === undefined || step.bot === "" ? {} : { bot: step.bot }),
				...(step.runsIn === undefined || step.runsIn === "chat" ? {} : { runsIn: step.runsIn }),
				...(step.model === undefined || step.model === "" ? {} : { model: step.model }),
				next,
			}
		case "tool": {
			const read = readJson(step.input === "" ? "{}" : step.input)
			if (Option.isNone(read)) {
				return { step: step.id, why: "Its input isn't JSON." }
			}
			const input = read.value
			// the action picked, as the step keeps it; an old draft names a tool with none picked
			const picked =
				step.action === undefined || step.action === "" ? Option.none() : readJson(step.action)
			if (Option.isNone(picked) && step.action !== undefined && step.action !== "") {
				return { step: step.id, why: "Its action isn't what it was picked as." }
			}
			if (Option.isNone(picked)) {
				// an old draft that only names a tool keeps saying so, and the definition stays as it was
				return step.tool === ""
					? {
							kind: "tool",
							connection: step.connection === "" ? null : step.connection,
							action: null,
							tool: null,
							input,
							next,
						}
					: {
							kind: "tool",
							connection: step.connection === "" ? null : step.connection,
							tool: step.tool,
							input,
							next,
						}
			}
			const action = pickedAction(picked.value)
			if (action === undefined) {
				return { step: step.id, why: "Its action isn't one kira can run." }
			}
			return {
				kind: "tool",
				connection: step.connection === "" ? null : step.connection,
				action,
				tool: null,
				input,
				next,
			}
		}
		case "web": {
			const why = unwrittenHeaders(step.headers)
			if (why !== null) {
				return { step: step.id, why }
			}
			return {
				kind: "web",
				method: step.method,
				url: step.url.trim(),
				...withHeaders(step.headers),
				...(step.body === "" ? {} : { body: step.body }),
				...(step.retries === undefined ? {} : { retries: step.retries }),
				next,
			}
		}
		case "code":
			return { kind: "code", script: step.script, tools: step.tools, next }
		case "wait": {
			const seconds = Number(step.seconds.trim())
			return Number.isInteger(seconds) && seconds >= 1
				? { kind: "wait", seconds, next }
				: { step: step.id, why: "Say how long it waits, a whole number of seconds." }
		}
		case "end":
			return { kind: "end", ...(step.result === "" ? {} : { result: step.result }) }
		case "act": {
			const read = readJson(step.input === "" ? "{}" : step.input)
			if (Option.isNone(read)) {
				return { step: step.id, why: "Its input isn't JSON." }
			}
			const command = (step.command ?? "").trim()
			if (command === "" || actOf(command) === undefined) {
				return { step: step.id, why: "Pick what it does in kira." }
			}
			const problem = asIs ? null : actProblem(command, read.value)
			return problem === null
				? {
						kind: "act",
						command,
						input: read.value,
						...(step.retries === undefined ? {} : { retries: step.retries }),
						next,
					}
				: { step: step.id, why: problem }
		}
		case "if":
			return { kind: "if", rules: [], otherwise: null }
		case "filter":
			return { kind: "if", filter: true, rules: [], otherwise: null }
		case "transform": {
			const template = (step.template ?? "").trim()
			return template === "" && !asIs
				? { step: step.id, why: "Say what it makes: text, or JSON." }
				: { kind: "transform", template, next }
		}
		case "parallel":
			return { kind: "parallel", branches: [], next }
		case "decide": {
			const question = (step.question ?? "").trim()
			return question === "" && !asIs
				? { step: step.id, why: "Say what it decides." }
				: { kind: "decide", question, paths: {} }
		}
		case "approve": {
			const message = (step.message ?? "").trim()
			return message === "" && !asIs
				? { step: step.id, why: "Say what the person is asked." }
				: { kind: "approve", message, yes: null, no: null }
		}
		case "loop": {
			const items = (step.items ?? "").trim()
			const max = Number((step.max ?? "").trim())
			if (items === "" && !asIs) {
				return { step: step.id, why: "Say which list it goes through." }
			}
			return Number.isInteger(max) && max >= 1 && max <= LOOP_MOST
				? { kind: "loop", items, max, each: "x", next }
				: { step: step.id, why: `Say the most items it takes, a whole number up to ${LOOP_MOST}.` }
		}
		case "sub": {
			const automation = (step.automation ?? "").trim()
			const mapping = step.mapping?.trim()
				? step.mapping.split("\n").map((line) => {
						const index = line.indexOf("=")
						if (index < 0) {
							return undefined
						}
						const name = line.slice(0, index).trim()
						const source = line.slice(index + 1).trim()
						return source.startsWith("{{") && source.endsWith("}}")
							? { name, kind: "path", value: source.slice(2, -2).trim() }
							: { name, kind: "literal", value: Option.getOrUndefined(readJson(source)) }
					})
				: undefined
			if (mapping !== undefined && !Schema.is(InputMap)(mapping)) {
				return { step: step.id, why: "Map each name to a field or quoted text, one per line." }
			}

			return automation === ""
				? { step: step.id, why: "Pick the automation it runs." }
				: {
						kind: "sub",
						automation,
						...(mapping ? { mapping } : {}),
						...(step.requireResult === "1" ? { requireResult: true as const } : {}),
						next,
					}
		}
	}
}

const isUnwritten = (written: Step | Unwritten): written is Unwritten => "why" in written

/** The branches a step holds, in order. */
export const branchesOf = (form: Form, id: string): ReadonlyArray<FormBranch> =>
	(form.branches ?? []).filter((branch) => branch.owner === id)

/**
 * A list of the form's steps as the tree the definition is written from, or the first thing in it
 * a definition can't take. A step's paths must be the ones its kind has: an if's rules and its
 * otherwise, a decide's answers, an approval's two, a loop's one, the one a step may take on failure.
 */
const treeOf = (
	form: Form,
	list: ReadonlyArray<FormStep>,
	asIs: boolean,
): ReadonlyArray<FlowStep> | Unwritten => {
	const out: Array<FlowStep> = []
	for (const step of list) {
		const written = writeStep(step, null, asIs)
		if (isUnwritten(written)) {
			return written
		}
		const payload = payloadOf(written)
		const held = branchesOf(form, step.id)
		const refused = branchProblem(step, held)
		if (refused !== null) {
			return { step: step.id, why: refused }
		}
		const branches: Array<FlowBranch> = []
		for (const [at, branch] of held.entries()) {
			const inside = treeOf(form, branch.steps, asIs)
			if ("why" in inside) {
				return inside
			}
			branches.push({
				// an if's last path is its otherwise, whatever it was called
				label: step.kind === "if" && at === held.length - 1 ? OTHERWISE : branch.label.trim(),
				...(branch.test === undefined ? {} : { test: branch.test }),
				rejoins: branch.rejoins,
				steps: inside,
			})
		}
		out.push({ id: step.id, payload, branches })
	}
	return out
}

/** Why a step's paths aren't the ones its kind has, in words; none when they are. */
const branchProblem = (step: FormStep, held: ReadonlyArray<FormBranch>): string | null => {
	const unwritten = held.flatMap(({ test }) => (test === undefined ? [] : [unwrittenTest(test)]))
	return unwritten.find((why) => why !== null) ?? pathsProblem(step, held)
}

/** Why a step's paths aren't the ones its kind has, whatever each is taken on. */
const pathsProblem = (step: FormStep, held: ReadonlyArray<FormBranch>): string | null => {
	switch (step.kind) {
		case "if":
			return held.length < 2
				? "An if needs a path for when it holds, and its otherwise."
				: held.slice(0, -1).some((branch) => branch.label.trim() === "")
					? "Say when each path of the if is taken."
					: null
		case "decide": {
			const labels = held.map((branch) => branch.label.trim())
			return labels.length < 2
				? "A decision needs at least two answers."
				: labels.some((label) => label === "")
					? "Name each answer."
					: new Set(labels).size !== labels.length
						? "Two answers read the same."
						: null
		}
		case "filter":
			return held.length === 1 && (held.at(0)?.label.trim() ?? "") !== ""
				? null
				: "Say what a run must be like to go on."
		case "parallel":
			return held.length >= 2 && held.length <= BRANCHES_MOST
				? held.every((branch) => branch.steps.length > 0)
					? null
					: "Each at-once branch needs a step to do."
				: `An at-once step has two to ${BRANCHES_MOST} branches.`
		case "approve":
			return held.length === 2 ? null : "An approval has a Yes path and a No path."
		case "loop":
			return held.length === 1 && (held.at(0)?.steps.length ?? 0) > 0
				? null
				: "A loop needs a step to do for each item."
		case "tool":
		case "web":
		case "code":
		case "act":
			return held.length <= 1 ? null : "A step has one path for when it fails."
		default:
			return held.length === 0 ? null : "A step of this kind has no paths of its own."
	}
}

const decodeDefinition = Schema.decodeUnknownOption(DefinitionSchema)

/** The definition with what decodes by default taken back out, when it holds only the default: a
 * schedule's once and catchUp, and a webhook's signature check of none. A definition says no more
 * than it means, and an older reader that has never heard of the field still meets one. */
export const withoutDecodeDefaults = (definition: Definition): Definition => {
	const { trigger } = definition
	if (trigger.kind === "schedule" && trigger.once === null && trigger.catchUp === false) {
		const { once: _once, catchUp: _catchUp, ...rest } = trigger
		return { ...definition, trigger: rest }
	}
	if (
		trigger.kind === "webhook" &&
		typeof trigger.verification === "object" &&
		trigger.verification !== null &&
		"_tag" in trigger.verification &&
		trigger.verification._tag === "None"
	) {
		const { verification: _verification, ...rest } = trigger
		return { ...definition, trigger: rest }
	}
	return definition
}

/**
 * The definition a form says, or the first thing in it the definition can't take. Its steps run in
 * the order shown, each going on to the next; an end step ends it wherever it is.
 */
export const definitionOf = (
	form: Form,
	/** written with what is still to fill in left empty, where a definition can hold that */
	asIs = false,
): { definition: Definition } | Unwritten => {
	if (form.steps.length === 0) {
		return { step: null, why: "Add a step: an automation does at least one thing." }
	}
	const budget = Number(form.budget.trim().replace(/^\$/u, ""))
	if (form.budget.trim() === "" || !Number.isFinite(budget) || budget < 0) {
		return { step: null, why: "Say the most a run may spend, in dollars." }
	}
	const errorLimit = form.errorLimit.trim() === "" ? undefined : Number(form.errorLimit.trim())
	if (
		errorLimit !== undefined &&
		!(Number.isInteger(errorLimit) && errorLimit >= 1 && errorLimit <= 20)
	) {
		return {
			step: null,
			why: "Turning it off after failed runs takes a whole number from 1 to 20.",
		}
	}
	const paced = paceWritten(form)
	if ("why" in paced) {
		return { step: null, why: paced.why }
	}
	// a draft with no bot yet is written all the same: the saved version says "Pick who it runs as"
	// and cannot be turned on until a bot is picked
	const undated = form.trigger.kind === "date" ? dateUnwritten(form.trigger.date) : null
	if (undated !== null) {
		return { step: null, why: undated }
	}
	if (isWaiting(form.trigger) && waitedMinutes(form.trigger.waited) === undefined) {
		return { step: null, why: WAITED_WRONG }
	}
	const unasked = asIs ? undefined : unpickedIn(form.trigger)
	if (unasked !== undefined) {
		return { step: null, why: unasked }
	}
	const trigger = writeTrigger(form.trigger)
	if ("why" in trigger) {
		return { step: null, why: trigger.why }
	}
	const tree = treeOf(form, form.steps, asIs)
	if ("why" in tree) {
		return tree
	}
	const written = stepsOf(tree)
	if ("why" in written) {
		return written
	}
	const definition = decodeDefinition({
		trigger,
		start: written.start,
		steps: written.steps,
		bot: form.bot,
		budget: Math.round(budget * 100),
		...(errorLimit === undefined ? {} : { errorLimit }),
		...notifyOf(form),
		...paced.pace,
	})
	return Option.isSome(definition)
		? // the schedule's once and catchUp decode with defaults: what holds only them is written
			// without them, so a definition says no more than it means
			{
				definition: withoutDecodeDefaults(definition.value),
			}
		: {
				step: null,
				why: "Something here is too long, or a step's name isn't one a definition takes.",
			}
}
