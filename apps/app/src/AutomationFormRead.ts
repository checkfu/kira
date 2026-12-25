import { BLANK_DATE, formDate } from "./AutomationDateForm.ts"
import { paceOf } from "./AutomationPaceFields.ts"
import { BLANK_QUEUE, formQueue } from "./AutomationQueueForm.ts"
import { tableApart } from "./AutomationRowPick.ts"
import { tellsOf } from "./AutomationTells.ts"
import { AT_ONCE, FOR_EACH, OTHERWISE, flowOf } from "./AutomationTree.ts"
import type { FlowStep, Payload } from "./AutomationTree.ts"
import { formWaited } from "./AutomationWaited.ts"
import { headerRows } from "./WebHeadersForm.ts"
import { conditionsOf } from "@kira/board/Automations"
import type { Definition, Trigger } from "@kira/board/Automations"
import { operatorOf, valueAsKept } from "@kira/board/Conditions"
import { Option } from "effect"
import type {
	Form,
	FormBranch,
	FormCondition,
	FormKind,
	FormStep,
	FormTrigger,
} from "./AutomationFormShape.ts"

/** A step of a kind with nothing filled in. */
export const blankStep = (id: string, kind: FormKind): FormStep => ({
	id,
	kind,
	prompt: "",
	method: "GET",
	url: "",
	headers: [],
	body: "",
	script: "",
	tools: [],
	connection: "",
	tool: "",
	input: "{}",
	seconds: "60",
	result: "",
	command: "",
	question: "",
	message: "",
	items: "",
	max: "10",
	automation: "",
})

/** The paths a new step of a kind starts with: an if has a rule and its otherwise, a decide two answers. */
export const blankBranches = (id: string, kind: FormKind): ReadonlyArray<FormBranch> => {
	const branch = (label: string, rejoins = true): FormBranch => ({
		owner: id,
		label,
		rejoins,
		steps: [],
	})
	switch (kind) {
		case "if":
			return [branch(""), branch(OTHERWISE)]
		case "decide":
			return [branch("Yes"), branch("No")]
		case "approve":
			return [branch("Yes"), branch("No", false)]
		case "loop":
			return [branch(FOR_EACH, false)]
		// a filter's one path is the words it goes on by; the run ends there when they don't hold
		case "filter":
			return [branch("")]
		// each of an at-once step's branches is a chain of its own, none coming back
		case "parallel":
			return [branch(AT_ONCE, false), branch(AT_ONCE, false)]
		default:
			return []
	}
}

export const BLANK_TRIGGER: FormTrigger = {
	kind: "manual",
	runOn: null,
	cron: "0 9 * * 1-5",
	timezone: "UTC",
	on: "issue",
	project: "",
	when: "any",
	whenField: "",
	waited: formWaited(),
	table: "",
	conditions: [],
	any: [],
	once: null,
	through: "",
	catchUp: false,
	date: BLANK_DATE,
	queue: BLANK_QUEUE,
}

/** A step read from the tree as the form holds it; none for a kind the form doesn't show. */
const formStep = (id: string, payload: Payload): Option.Option<FormStep> => {
	const blank = (kind: FormKind) => blankStep(id, kind)
	switch (payload.kind) {
		case "agent":
			return Option.some({
				...blank("agent"),
				prompt: payload.prompt,
				...(payload.bot === undefined ? {} : { bot: payload.bot }),
			})
		case "chat":
			return Option.some({
				...blank("chat"),
				prompt: payload.prompt,
				...(payload.bot === undefined ? {} : { bot: payload.bot }),
				...(payload.runsIn === "local" ? { runsIn: payload.runsIn } : {}),
				...(payload.model === undefined ? {} : { model: payload.model }),
			})
		case "tool": {
			const picked = typeof payload.action === "object" && payload.action !== null
			const operation =
				picked &&
				"operation" in payload.action &&
				typeof payload.action.operation === "object" &&
				payload.action.operation !== null &&
				"name" in payload.action.operation &&
				typeof payload.action.operation.name === "string"
					? payload.action.operation.name
					: null
			const toolName =
				picked && "tool" in payload.action && typeof payload.action.tool === "string"
					? payload.action.tool
					: (operation ?? payload.tool ?? "")
			return Option.some({
				...blank("tool"),
				connection: payload.connection ?? "",
				tool: toolName,
				// a new answer field: an older server says nothing of the action picked (rule 7)
				...(picked ? { action: JSON.stringify(payload.action, null, 2) } : {}),
				input: JSON.stringify(payload.input, null, 2),
			})
		}
		case "web":
			return Option.some({
				...blank("web"),
				method: payload.method,
				url: payload.url,
				headers: headerRows(payload.headers),
				body: payload.body ?? "",
				...(payload.retries === undefined ? {} : { retries: payload.retries }),
			})
		case "code":
			return Option.some({ ...blank("code"), script: payload.script, tools: payload.tools })
		case "act":
			return Option.some({
				...blank("act"),
				command: payload.command,
				input: JSON.stringify(payload.input, null, 2),
				...(payload.retries === undefined ? {} : { retries: payload.retries }),
			})
		case "wait":
			return Option.some({ ...blank("wait"), seconds: String(payload.seconds) })
		case "end":
			return Option.some({ ...blank("end"), result: payload.result ?? "" })
		case "if":
			return Option.some(blank(payload.filter === true ? "filter" : "if"))
		case "transform":
			return Option.some({ ...blank("transform"), template: payload.template })
		case "parallel":
			return Option.some(blank("parallel"))
		case "decide":
			return Option.some({ ...blank("decide"), question: payload.question })
		case "approve":
			return Option.some({ ...blank("approve"), message: payload.message })
		case "loop":
			return Option.some({
				...blank("loop"),
				items: payload.items,
				max: String(payload.max),
			})
		case "sub":
			return Option.some({
				...blank("sub"),
				automation: payload.automation,
				...(payload.mapping
					? {
							mapping: payload.mapping
								.map(
									(field) =>
										field.name +
										" = " +
										(field.kind === "literal"
											? JSON.stringify(field.value)
											: "{{" + field.value + "}}"),
								)
								.join("\n"),
						}
					: {}),
				...(payload.requireResult ? { requireResult: "1" } : {}),
			})
		default:
			return Option.none()
	}
}

/**
 * A list of steps from the tree, each with its branches taken into the form's list of them; none
 * when a step is of a kind the form doesn't show.
 */
const formSteps = (
	list: ReadonlyArray<FlowStep>,
	into: Array<FormBranch>,
): ReadonlyArray<FormStep> | null => {
	const out: Array<FormStep> = []
	for (const each of list) {
		const shown = formStep(each.id, each.payload)
		if (Option.isNone(shown)) {
			return null
		}
		out.push(shown.value)
		// each branch is listed before the ones inside its steps; one owner's keep their order
		for (const branch of each.branches) {
			const at = into.length
			into.push({
				owner: each.id,
				label: branch.label,
				...(branch.test === undefined ? {} : { test: branch.test }),
				rejoins: branch.rejoins,
				steps: [],
			})
			const inside = formSteps(branch.steps, into)
			if (inside === null) {
				return null
			}
			const held = into[at]
			if (held !== undefined) {
				into[at] = { ...held, steps: inside }
			}
		}
	}
	return out
}

/**
 * A trigger's conditions as the builder holds them: the field, the operator, and what it is
 * compared with as one value (an "is one of" as its values, joined by commas; an "is empty" as none).
 */
export const formConditions = (
	trigger: Parameters<typeof conditionsOf>[0],
): ReadonlyArray<FormCondition> =>
	conditionsOf(trigger).map((condition): FormCondition => ({
		field: condition.field,
		op: operatorOf(condition),
		value: valueAsKept(condition),
	}))

const formTrigger = (trigger: Trigger): FormTrigger | null => {
	switch (trigger.kind) {
		case "manual":
			return {
				...BLANK_TRIGGER,
				kind: "manual",
				runOn: trigger.on ?? null,
				...(trigger.inputs ? { inputs: trigger.inputs.join(", ") } : {}),
			}
		case "webhook":
			// a board from before sends none: the check is nothing, as it always was
			return { ...BLANK_TRIGGER, kind: trigger.kind, verification: trigger.verification }
		case "email":
			return { ...BLANK_TRIGGER, kind: trigger.kind }
		case "schedule":
			return {
				...BLANK_TRIGGER,
				kind: "schedule",
				cron: trigger.cron,
				timezone: trigger.timezone,
				once: trigger.once ?? null,
				through: trigger.through ?? "",
				catchUp: trigger.catchUp ?? false,
			}
		case "event": {
			const conditions = formConditions(trigger)
			return {
				...BLANK_TRIGGER,
				kind: "event",
				on: trigger.on,
				project: trigger.project ?? "",
				when: trigger.when?.kind ?? "any",
				whenField:
					trigger.when?.kind === "happens"
						? trigger.when.event
						: trigger.when?.kind === "changed" && trigger.when.field !== undefined
							? trigger.when.field
							: "",
				waited: formWaited(trigger.when?.kind === "happens" ? trigger.when.after : undefined),
				...tableApart(trigger.on, conditions),
				any: formConditions({ conditions: trigger.any }),
			}
		}
		case "date": {
			const conditions = formConditions(trigger)
			return {
				...BLANK_TRIGGER,
				kind: "date",
				on: trigger.on,
				project: trigger.project ?? "",
				timezone: trigger.timezone ?? BLANK_TRIGGER.timezone,
				...tableApart(trigger.on, conditions),
				any: formConditions({ conditions: trigger.any }),
				date: formDate(trigger),
			}
		}
		case "queue": {
			const queue = formQueue(trigger)
			return queue === null ? null : { ...BLANK_TRIGGER, kind: "queue", queue }
		}
	}
}

/**
 * A definition as the form, or why the form can't hold it: it then is written as text. The form
 * holds the steps as a tree: a path of steps, some of which branch into paths of their own.
 */
export const formOf = (definition: Definition): { form: Form } | { why: string } => {
	const trigger = formTrigger(definition.trigger)
	if (trigger === null) {
		return {
			why: "It starts from a queue with a filter the builder has no field for.",
		}
	}
	const read = flowOf(definition)
	if ("why" in read) {
		return { why: read.why }
	}
	const branches: Array<FormBranch> = []
	const steps = formSteps(read.flow, branches)
	if (steps === null) {
		return {
			why: "It has a kind of step the builder doesn't show.",
		}
	}
	return {
		form: {
			trigger,
			steps,
			// left out while there are none: a straight path is the form it always was
			...(branches.length === 0 ? {} : { branches }),
			bot: definition.bot,
			budget: (definition.budget / 100).toFixed(2),
			errorLimit: definition.errorLimit === undefined ? "" : String(definition.errorLimit),
			...tellsOf(definition.notify),
			...paceOf(definition),
		},
	}
}
