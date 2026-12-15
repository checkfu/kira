import type { Definition } from "@kira/board/Automations"
import type { Condition } from "@kira/board/Conditions"
import { conditionWords, PRIORITY_WORDS, STATUS_WORDS } from "@kira/board/FieldWords"
import { SettableStatus } from "@kira/board/Issues"
import { ON_TRIAGE } from "@kira/board/TriageOrder"
import type { NewTriageRule, RuleSets } from "@kira/board/TriageRules"
import { Priority } from "@kira/board/Values"
import { Schema } from "effect"
import { definitionOf, edited, Form, formOf } from "./AutomationForm.ts"
import type { FormEdit } from "./AutomationForm.ts"
import { nameIn } from "./AutomationNames.ts"
import type { Names } from "./AutomationNames.ts"
import { capitalized } from "./ScheduleWords.ts"

// A new rule of Triage's as its form has it. What it asks of an issue is the builder's own start,
// so a condition is picked here as it is there; what it sets is a pick for each field, "" for none.

const Picks = Schema.Struct({
	assignee: Schema.String,
	label: Schema.String,
	priority: Schema.String,
	project: Schema.String,
	status: Schema.String,
})
export type Pick = keyof typeof Picks.Type
export const PICKS = ["assignee", "label", "priority", "project", "status"] as const

export const RuleForm = Schema.Struct({ asks: Form, picks: Picks })
export type RuleForm = typeof RuleForm.Type

/** A start that hears every new issue; its one step only stands for the rule's own. */
const STARTER = {
	trigger: { kind: "event", on: "issue", when: { kind: "created" } },
	start: "set",
	steps: {
		set: {
			kind: "act",
			command: "IssueSetPriority",
			input: { issue: "{{trigger.body.key}}", priority: "none" },
			next: null,
		},
	},
	bot: "",
	budget: 25,
} as const satisfies Definition

/** The form as it opens: one condition begun, nothing set. */
export const newRule = (): RuleForm => {
	const shown = formOf(STARTER)
	if (!("form" in shown)) {
		throw new Error(shown.why)
	}
	return {
		asks: edited(shown.form, { _tag: "AddCondition" }),
		picks: { assignee: "", label: "", priority: "", project: "", status: "" },
	}
}

export const askedWith = (form: RuleForm, edit: FormEdit): RuleForm => ({
	...form,
	asks: edited(form.asks, edit),
})
export const pickedWith = (form: RuleForm, pick: Pick, value: string): RuleForm => ({
	...form,
	picks: { ...form.picks, [pick]: value },
})

const isPriority = Schema.is(Priority)
const isStatus = Schema.is(SettableStatus)

const setsOf = ({ picks }: RuleForm): RuleSets => ({
	assignee:
		picks.assignee === ""
			? null
			: picks.assignee === ON_TRIAGE
				? { _tag: "OnTriage" }
				: { _tag: "Person", email: picks.assignee },
	labels: picks.label === "" ? [] : [picks.label],
	priority: isPriority(picks.priority) ? picks.priority : null,
	project: picks.project === "" ? null : picks.project,
	status: isStatus(picks.status) ? picks.status : null,
})

/** A rule said whole, as its automation is named: "Its title contains "crash": urgent, Bug, to Todo". */
const titleOf = (conditions: ReadonlyArray<Condition>, sets: RuleSets, names: Names): string => {
	const nameOf = nameIn(names)
	const asks = conditions.map((condition) => conditionWords("issue", condition, nameOf))
	const does = [
		...(sets.priority === null ? [] : [PRIORITY_WORDS[sets.priority]]),
		...sets.labels.map((id) => nameOf("label", id) ?? "a label"),
		...(sets.assignee === null
			? []
			: [
					sets.assignee._tag === "OnTriage"
						? "whoever is on triage"
						: (nameOf("person", sets.assignee.email) ?? sets.assignee.email),
				]),
		...(sets.project === null ? [] : [nameOf("project", sets.project) ?? "a project"]),
		...(sets.status === null ? [] : [`to ${STATUS_WORDS[sets.status]}`]),
	]
	const said = `${asks.length === 0 ? "Every new issue" : capitalized(asks.join(" and "))}: ${does.join(", ")}`
	return said.length > 256 ? `${said.slice(0, 254).trim()}…` : said
}

/** The rule a form says, or what is missing from it. */
export const ruleOf = (
	form: RuleForm,
	bot: string,
	names: Names,
): { readonly rule: Omit<NewTriageRule, "automation"> } | { readonly missing: string } => {
	const sets = setsOf(form)
	if (Object.values(form.picks).every((value) => value === "")) {
		return { missing: "Pick at least one thing to set." }
	}
	const read = definitionOf(form.asks)
	if (!("definition" in read)) {
		return { missing: read.why }
	}
	const { trigger } = read.definition
	const conditions = trigger.kind === "event" ? (trigger.conditions ?? []) : []
	if (conditions.some((condition) => Object.values(condition).includes(""))) {
		return { missing: "Finish each condition, or take it out." }
	}
	return {
		rule: { title: titleOf(conditions, sets, names), bot, conditions, sets, after: "stop" },
	}
}
