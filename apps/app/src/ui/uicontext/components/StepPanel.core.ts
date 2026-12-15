import { UiSchema } from "effect/ui"
import { Schema } from "effect"
import { AgentOption, AgentPicture } from "./domain/AgentOption.ts"
import {
	blankRule,
	conditionsOf,
	MapperDataType,
	MapperOperator,
	ruleGroups,
	written,
} from "./domain/Conditions.ts"
import type { MapperConditions, MapperRule, RuleGroups } from "./domain/Conditions.ts"
import { Notice } from "./domain/Notice.ts"
import { Outcome } from "./domain/Outcome.ts"
import { RunStatus } from "./domain/Run.ts"
import { StepPickerApp } from "./domain/StepCatalog.ts"

// One workflow step's setup as data, on any host: which app and event it uses, the account it signs
// in with, its fields (text with pills of earlier steps' data, choices, switches, rules), and its
// test. The browser's view is StepPanel.ts, the phone's native/StepPanel.ts; both ask the app for
// every change through the same events.

export const MapperChoice = /* @__PURE__ */ Schema.Struct({
	label: Schema.optional(Schema.String),
	value: Schema.NullOr(Schema.String),
	options: Schema.Array(AgentOption),
	placeholder: Schema.optional(Schema.String),
})
export type MapperChoice = typeof MapperChoice.Type

export {
	conditionOperators,
	conditionsFromGroups,
	conditionsHold,
	conditionsOf,
	encodeConditions,
	MapperConditions,
	MapperDataType,
	MapperOperator,
	MapperRule,
	ruleGroups,
	ruleHolds,
} from "./domain/Conditions.ts"

export const MapperField = /* @__PURE__ */ Schema.Struct({
	id: Schema.String,
	label: Schema.String,
	/** text and long text take pills of data; a conditions field is a list of rules; choices are checkboxes, any number on */
	kind: Schema.Literals(["text", "long", "select", "boolean", "conditions", "choices"]),
	value: Schema.String,
	required: Schema.optional(Schema.Boolean),
	hint: Schema.optional(Schema.String),
	placeholder: Schema.optional(Schema.String),
	/** what the field expects; data of another type gets a hint */
	type: Schema.optional(MapperDataType),
	/** a select field's choices */
	options: Schema.optional(Schema.Array(AgentOption)),
	/** a select's choices come from the account: still loading, or they couldn't be loaded */
	optionsStatus: Schema.optional(Schema.Literals(["loading", "error"])),
	/** a select or yes/no field can switch to a custom value, mapped from data */
	mappable: Schema.optional(Schema.Boolean),
	/** a text field typed as it is, taking no data from earlier steps: a schema, sample text */
	plain: Schema.optional(Schema.Boolean),
	/** a conditions field's comparisons */
	operators: Schema.optional(Schema.Array(MapperOperator)),
	/** the app's reading of the value: "Not a valid email" */
	error: Schema.optional(Schema.String),
	/** a sample email shown beside a long field: marking a value in it adds the line `Name = value` */
	email: Schema.optional(
		Schema.Struct({ from: Schema.String, subject: Schema.String, body: Schema.String }),
	),
})
export type MapperField = typeof MapperField.Type

/** Data from an earlier step that a field can use. */
export const MapperData = /* @__PURE__ */ Schema.Struct({
	step: Schema.String,
	/** "1. New form response" */
	label: Schema.String,
	/** the step's app, for its icon */
	app: Schema.optional(Schema.String),
	picture: Schema.optional(AgentPicture),
	fields: Schema.Array(
		Schema.Struct({
			path: Schema.String,
			label: Schema.String,
			type: Schema.optional(MapperDataType),
			sample: Schema.optional(Schema.String),
		}),
	),
})
export type MapperData = typeof MapperData.Type

export const MapperTest = /* @__PURE__ */ Schema.Struct({
	/** the last test run's status; absent until the step is tested */
	status: Schema.optional(RunStatus),
	/** what a test does: "Testing creates a real contact and uses 1 task." */
	note: Schema.optional(Schema.String),
	/** the setup changed since the last test */
	stale: Schema.optional(Schema.Boolean),
	/** a trigger's test finds records; the person picks the one later steps use as their sample */
	samples: Schema.optional(
		Schema.Struct({
			value: Schema.NullOr(Schema.String),
			options: Schema.Array(
				Schema.Struct({
					id: Schema.String,
					label: Schema.String,
					detail: Schema.optional(Schema.String),
				}),
			),
		}),
	),
	/** what the step returned, as rows: "Contact ID", "c_8124" */
	fields: Schema.optional(
		Schema.Array(Schema.Struct({ label: Schema.String, value: Schema.String })),
	),
	/** the result, already formatted (often JSON) */
	output: Schema.optional(Schema.String),
	/** checks the test ran, each passing or failing: an AI step's test cases on each model */
	checks: Schema.optional(
		Schema.Struct({
			/** the list's heading: "Test cases" */
			label: Schema.String,
			items: Schema.Array(
				Schema.Struct({
					label: Schema.String,
					passed: Schema.Boolean,
					detail: Schema.optional(Schema.String),
				}),
			),
		}),
	),
	error: Schema.optional(Schema.String),
})
export type MapperTest = typeof MapperTest.Type

/** Choose what the step does from a catalog (Step Picker) instead of the `app` and `event` lists. */
export const MapperCatalog = /* @__PURE__ */ Schema.Struct({
	apps: Schema.Array(StepPickerApp),
	for: Schema.Literals(["trigger", "action"]),
	recent: Schema.optional(Schema.Array(Schema.String)),
})
export type MapperCatalog = typeof MapperCatalog.Type

export const StepPanelCapability = /* @__PURE__ */ Schema.Literals([
	"test",
	"connect",
	"rename",
	"change",
])
export type StepPanelCapability = typeof StepPanelCapability.Type

export const StepPanelProps = /* @__PURE__ */ Schema.Struct({
	/** the step's id, sent back with every request */
	id: Schema.String,
	/** "2. Create contact" */
	title: Schema.String,
	/** which app the step uses, and the apps to choose from */
	app: MapperChoice,
	/** shown once there's an app */
	event: Schema.optional(MapperChoice),
	/** the catalog to choose the app and event from; replaces the `app` and `event` lists */
	catalog: Schema.optional(MapperCatalog),
	/** shown once there's an event that needs one; `reconnect` says why the chosen account needs signing in again */
	account: Schema.optional(
		Schema.Struct({
			...MapperChoice.fields,
			connectLabel: Schema.optional(Schema.String),
			reconnect: Schema.optional(Schema.String),
		}),
	),
	/** the step's inputs, shown once the app, event and account are chosen */
	fields: Schema.optional(Schema.Array(MapperField)),
	/** data from earlier steps, with samples, that fields can insert */
	data: Schema.optional(Schema.Array(MapperData)),
	/** the last test of the step and what testing does */
	test: Schema.optional(MapperTest),
	/** what the viewer may do: test the step, connect an account, rename it, change its app */
	can: Schema.Array(StepPanelCapability),
	/** why the step can't be changed; shows its setup without controls */
	readOnly: Schema.optional(Notice),
	/** the app's answer to the request in flight; its request is "app", "event", "account", "field", "test", "connect", "rename" or "sample" */
	outcome: Schema.optional(Schema.NullOr(Outcome)),
	/** the id agents know this step by; `step:<id>` by default */
	agentId: Schema.optional(Schema.String),
	/** move focus to the catalog's search when it shows, as for a step just added */
	autoFocus: Schema.optional(Schema.Boolean),
})
export type StepPanelProps = typeof StepPanelProps.Type

/** The new name to ask for when renaming ends with `draft`, or null when it's blank or unchanged. */
export const renamedTo = (title: string, draft: string): string | null => {
	const name = draft.trim()
	return name === "" || name === title ? null : name
}

export const StepPanelEvents = /* @__PURE__ */ UiSchema.TaggedEnum({
	/** the person picked an app for the step */
	RequestedApp: { id: Schema.String, app: Schema.String },
	/** the person picked the app's event or action */
	RequestedEvent: { id: Schema.String, event: Schema.String },
	/** the person picked an app and its event at once, from the catalog */
	RequestedAppEvent: { id: Schema.String, app: Schema.String, event: Schema.String },
	/** the person picked a connected account */
	RequestedAccount: { id: Schema.String, account: Schema.String },
	/** start connecting an account (the app runs the sign-in); `account` names one to sign in to again */
	RequestedConnect: { id: Schema.String, account: Schema.optionalKey(Schema.String) },
	/** load a select field's choices again */
	RequestedOptions: { id: Schema.String, field: Schema.String },
	/** a field's new value: when a text field is left, a pill goes in or out, or a select or switch changes */
	RequestedField: { id: Schema.String, field: Schema.String, value: Schema.String },
	/** the person chose the record later steps use as their sample */
	RequestedSample: { id: Schema.String, sample: Schema.String },
	/** the step's new name */
	RequestedRename: { id: Schema.String, title: Schema.String },
	/** run a test of the step */
	RequestedTest: { id: Schema.String },
	/** the step is set up and tested, and the person pressed Continue: open the next step */
	RequestedContinue: { id: Schema.String },
})

/** A pill's text: `{{step.path}}`, data from an earlier step. */
export const TOKEN = /\{\{([^{}]+)\}\}/gu
export const tokenOf = (step: string, path: string) => `{{${step}.${path}}}`

/** A value as text runs and the pills between them: always one more text than pills. */
export const segmentsOf = (value: string) => {
	const texts: Array<string> = []
	const pills: Array<string> = []
	let at = 0
	for (const match of value.matchAll(TOKEN)) {
		texts.push(value.slice(at, match.index))
		pills.push(match[0])
		at = match.index + match[0].length
	}
	texts.push(value.slice(at))
	return { texts, pills }
}
export const joinSegments = (texts: ReadonlyArray<string>, pills: ReadonlyArray<string>) =>
	texts.map((t, i) => t + (pills[i] ?? "")).join("")
/** The stages a person works through: Setup, Configure, then Test when the step has one. */
export type Stage = "setup" | "configure" | "test"
export const stagesOf = (p: StepPanelProps): ReadonlyArray<Stage> =>
	p.test === undefined ? ["setup", "configure"] : ["setup", "configure", "test"]

/** Setup is done: an app, its event, and a usable account when it needs one. */
export const setupDone = (p: StepPanelProps) =>
	p.app.value !== null &&
	(p.event === undefined || (p.event.value ?? "") !== "") &&
	(p.account === undefined || (p.account.value !== null && p.account.reconnect === undefined))

/** The data a pill points to, or undefined when that step is gone or now comes later. */
export const tokenInfo = (p: StepPanelProps, token: string) =>
	(p.data ?? [])
		.flatMap((d) => d.fields.map((f) => ({ token: tokenOf(d.step, f.path), step: d, field: f })))
		.find((t) => t.token === token)

const sideWords = (p: StepPanelProps, value: string, quote: boolean) => {
	const { texts, pills } = segmentsOf(value)
	if (pills.length === 1 && texts.every((t) => t.trim() === "")) {
		return tokenInfo(p, pills[0]!)?.field.label ?? "missing data"
	}
	const text = value
		.replaceAll(TOKEN, (token) => tokenInfo(p, token)?.field.label ?? "missing data")
		.trim()
	return quote && pills.length === 0 && !/^-?[\d.,]+$/u.test(text) ? `“${text}”` : text
}

/** A conditions field's written rules in words: "Email exists, or Company size is more than 200". */
export const ruleWords = (p: StepPanelProps, field: MapperField): string | undefined => {
	const groups = ruleGroups(conditionsOf(field.value))
		.map((g) => g.filter(written))
		.filter((g) => g.length > 0)
	if (groups.length === 0) {
		return undefined
	}
	const ops = field.operators ?? []
	return groups
		.map((g) =>
			g
				.map((r) => {
					const op = ops.find((o) => o.value === r.op)
					return `${sideWords(p, r.left, false)} ${op?.label ?? r.op}${op?.unary === true ? "" : ` ${sideWords(p, r.right, true)}`}`
				})
				.join(" and "),
		)
		.join(", or ")
}

/** Every rule, in the order the groups list them: the index editors and messages use. */
export const flatRules = (conditions: MapperConditions) => ruleGroups(conditions).flat()
/** The groups with each rule changed, given its index in that order. */
export const mapRules = (
	groups: RuleGroups,
	change: (rule: MapperRule, index: number) => MapperRule,
): RuleGroups => {
	let n = 0
	return groups.map((g) => g.map((rule) => change(rule, n++)))
}
/** What a conditions field's editor does to its "and" groups joined by "or", on any host. */
export const ruleEdits = {
	/** all: the rules become one group; any: each rule its own group */
	match: (groups: RuleGroups, match: "all" | "any"): RuleGroups =>
		match === "all" ? [groups.flat()] : groups.flat().map((rule) => [rule]),
	/** a rule's comparison; one that needs no value clears it */
	operator: (
		groups: RuleGroups,
		index: number,
		op: string,
		operators: ReadonlyArray<MapperOperator>,
	): RuleGroups =>
		mapRules(groups, (r, i) =>
			i !== index
				? r
				: { ...r, op, right: operators.find((o) => o.value === op)?.unary === true ? "" : r.right },
		),
	side: (groups: RuleGroups, index: number, side: "left" | "right", value: string): RuleGroups =>
		mapRules(groups, (r, i) => (i === index ? { ...r, [side]: value } : r)),
	/** a blank rule at the end of a group, the last when none is named */
	add: (groups: RuleGroups, group?: number): RuleGroups => {
		const at = Math.min(group ?? groups.length - 1, groups.length - 1)
		return groups.map((g, i) => (i === at ? [...g, blankRule] : g))
	},
	/** another group, met when the others aren't */
	group: (groups: RuleGroups): RuleGroups => [...groups, [blankRule]],
	remove: (groups: RuleGroups, index: number): RuleGroups => {
		let n = 0
		return groups.map((g) => g.filter(() => n++ !== index))
	},
}

/** A choices field's values on, from its value: "a,b". */
export const choicesOf = (value: string): ReadonlyArray<string> =>
	value
		.split(",")
		.map((v) => v.trim())
		.filter((v) => v !== "")

/** Whether a field has what it needs: text, a choice, or a written rule. */
export const filledField = (field: MapperField) =>
	field.kind === "conditions"
		? ruleGroups(conditionsOf(field.value)).flat().some(written)
		: field.value.trim() !== ""

/** Required fields still empty, and fields whose pills point at data that's gone. */
/** Fields whose value can't be used, each with its error shown under it. */
export const fieldErrors = (p: StepPanelProps) =>
	(p.fields ?? []).filter((f) => f.error !== undefined)

export const configureProblems = (p: StepPanelProps) => ({
	missing: (p.fields ?? []).filter((f) => f.required === true && !filledField(f)),
	broken: (p.fields ?? []).filter((f) =>
		[...f.value.matchAll(TOKEN)].some((t) => tokenInfo(p, t[0]) === undefined),
	),
})
