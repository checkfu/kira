import { Schema } from "effect"
import type { Item, Property, Value } from "./Record.ts"

// A database's automations: when a record is added, or a field is set to a value, set other fields
// ("When Status is set to In progress, set Start to today") and tell someone ("notify Ana: “{title}
// shipped”"). `runAutomations` applies them to one record's change, once, and says which ran;
// `automationText` reads one in plain words; `startsMeeting` says when a change makes a record start
// to match a set of conditions, for an agent that works on records as they come to match. No host.

/** What starts an automation: a record added, or `key` changed (to `to`, when given). */
export const AutomationTrigger = /* @__PURE__ */ Schema.Union([
	Schema.Struct({ kind: Schema.Literal("added") }),
	Schema.Struct({
		kind: Schema.Literal("set"),
		key: Schema.String,
		to: Schema.optional(Schema.String),
	}),
])
export type AutomationTrigger = typeof AutomationTrigger.Type

/** What a field is set to: a value, today's date, the person who made the change, or nothing. */
export const AutomationValue = /* @__PURE__ */ Schema.Union([
	Schema.Struct({ kind: Schema.Literal("value"), value: Schema.String }),
	Schema.Struct({ kind: Schema.Literals(["today", "me", "empty"]) }),
])
export type AutomationValue = typeof AutomationValue.Type

/** A field and what it is set to. */
export const FieldSet = /* @__PURE__ */ Schema.Struct({ key: Schema.String, to: AutomationValue })
export type FieldSet = typeof FieldSet.Type

export const Automation = /* @__PURE__ */ Schema.Struct({
	id: Schema.String,
	/** off keeps it without running it */
	on: Schema.Boolean,
	when: AutomationTrigger,
	/** the fields it sets, in order */
	then: Schema.Array(FieldSet),
	/** whom it tells, and in what words: `{title}` stands for the record's */
	notify: Schema.optional(Schema.Struct({ person: Schema.String, message: Schema.String })),
})
export type Automation = typeof Automation.Type

const same = (a: Value | undefined, b: Value | undefined) =>
	JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

const holds = (value: Value | undefined, to: string) =>
	Array.isArray(value) ? value.includes(to) : value === to

/** Whether the change from `before` (null: just added) to `after` starts the automation. */
export const starts = (automation: Automation, before: Item | null, after: Item): boolean => {
	if (!automation.on) {
		return false
	}
	const when = automation.when
	if (when.kind === "added") {
		return before === null
	}
	if (before !== null && same(before.values[when.key], after.values[when.key])) {
		return false
	}
	return when.to === undefined ? before !== null : holds(after.values[when.key], when.to)
}

/** A condition on a record: `key` holds `to` (a list field holds it among its values). */
export const FieldMatch = /* @__PURE__ */ Schema.Struct({ key: Schema.String, to: Schema.String })
export type FieldMatch = typeof FieldMatch.Type

/** Whether the record meets every condition; no conditions is always met. */
export const meets = (record: Item, conditions: ReadonlyArray<FieldMatch>): boolean =>
	conditions.every((c) => holds(record.values[c.key], c.to))

/**
 * Whether the change from `before` (null: just added) makes the record start meeting the conditions:
 * it meets them now and didn't before. An edit while it already matches starts nothing.
 */
export const startsMeeting = (
	conditions: ReadonlyArray<FieldMatch>,
	before: Item | null,
	after: Item,
): boolean => meets(after, conditions) && (before === null || !meets(before, conditions))

/** Who changes a record and when: what "today" and "the person" stand for. */
export interface SetContext {
	readonly today: string
	readonly me: string
}

/** The value `to` stands for in `field`. */
export const fieldValue = (
	field: Property | undefined,
	to: AutomationValue,
	context: SetContext,
): Value => {
	switch (to.kind) {
		case "today":
			return context.today
		case "me":
			return context.me
		case "empty":
			return null
		case "value":
			return field?.kind === "number"
				? Number(to.value)
				: field?.kind === "checkbox"
					? to.value === "true"
					: to.value
	}
}

/**
 * The record once the automations its change starts have run, and their ids. Each runs once, in
 * order, on the change the person made; what one sets doesn't start another.
 */
export const runAutomations = (
	automations: ReadonlyArray<Automation>,
	fields: ReadonlyArray<Property>,
	before: Item | null,
	after: Item,
	context: { readonly today: string; readonly me: string },
): { readonly item: Item; readonly ran: ReadonlyArray<string> } => {
	const started = automations.filter((a) => starts(a, before, after))
	if (started.length === 0) {
		return { item: after, ran: [] }
	}
	const values = { ...after.values }
	for (const a of started) {
		Object.assign(values, setValues(fields, a.then, context))
	}
	return { item: { ...after, values }, ran: started.map((a) => a.id) }
}

/** The values `sets` give their fields, in order. */
export const setValues = (
	fields: ReadonlyArray<Property>,
	sets: ReadonlyArray<FieldSet>,
	context: SetContext,
): Record<string, Value> =>
	Object.fromEntries(
		sets.map((set) => [
			set.key,
			fieldValue(
				fields.find((f) => f.key === set.key),
				set.to,
				context,
			),
		]),
	)

/** The fields an automation or a button can set: dates, choices, people and checkboxes. */
export const settable = (field: Property) =>
	field.kind === "date" ||
	field.kind === "select" ||
	field.kind === "person" ||
	field.kind === "checkbox"

/** What `field` can be set to, each with a key for a picker and a label. */
export const fieldTargets = (
	field: Property | undefined,
	person = "The person",
): ReadonlyArray<{
	readonly value: string
	readonly label: string
	readonly to: AutomationValue
}> => {
	if (field === undefined) {
		return []
	}
	const empty = { value: "empty", label: "Nothing", to: { kind: "empty" as const } }
	const options = (field.options ?? []).map((o) => ({
		value: `v:${o.value}`,
		label: o.label,
		to: { kind: "value" as const, value: o.value },
	}))
	switch (field.kind) {
		case "date":
			return [{ value: "today", label: "Today", to: { kind: "today" } }, empty]
		case "checkbox":
			return [
				{ value: "true", label: "Checked", to: { kind: "value", value: "true" } },
				{ value: "false", label: "Unchecked", to: { kind: "value", value: "false" } },
			]
		case "person":
			return [{ value: "me", label: person, to: { kind: "me" } }, ...options, empty]
		default:
			return [...options, empty]
	}
}

/** The picker key of `to` among `field`'s targets. */
export const targetKey = (field: Property | undefined, to: AutomationValue) =>
	to.kind !== "value" ? to.kind : field?.kind === "checkbox" ? to.value : `v:${to.value}`

const labelOf = (fields: ReadonlyArray<Property>, key: string) =>
	fields.find((f) => f.key === key)?.label ?? key
const choiceOf = (fields: ReadonlyArray<Property>, key: string, value: string) =>
	fields.find((f) => f.key === key)?.options?.find((o) => o.value === value)?.label ?? value

/** A notify automation's words for one record. */
export const noticeText = (notify: { readonly message: string }, record: Pick<Item, "title">) =>
	notify.message.replaceAll("{title}", record.title || "Untitled")

/** An automation in plain words: "When Status is set to In progress, set Start to today and notify Ana". */
export const automationText = (
	automation: Automation,
	fields: ReadonlyArray<Property>,
	noun = "record",
	nameOf: (person: string) => string = (person) => person,
): string => {
	const when = automation.when
	const start =
		when.kind === "added"
			? `When a ${noun} is added`
			: when.to === undefined
				? `When ${labelOf(fields, when.key)} changes`
				: `When ${labelOf(fields, when.key)} is set to ${choiceOf(fields, when.key, when.to)}`
	const steps = automation.then.map(({ key, to }) =>
		to.kind === "empty"
			? `clear ${labelOf(fields, key)}`
			: `set ${labelOf(fields, key)} to ${to.kind === "value" ? choiceOf(fields, key, to.value) : to.kind === "today" ? "today" : "the person who changed it"}`,
	)
	const notify =
		automation.notify === undefined
			? []
			: [
					`notify ${nameOf(automation.notify.person)}${automation.notify.message.trim() === "" ? "" : `: “${automation.notify.message.trim()}”`}`,
				]
	return `${start}, ${[...steps, ...notify].join(" and ") || "do nothing"}`
}

// A new automation as a person builds it, one choice at a time, the same on every host.

/** The builder's choices: `field` "" sets nothing; `notify` "" tells no one. */
export const AutomationDraft = /* @__PURE__ */ Schema.Struct({
	when: Schema.String,
	to: Schema.String,
	field: Schema.String,
	value: Schema.String,
	notify: Schema.String,
	message: Schema.String,
})
export type AutomationDraft = typeof AutomationDraft.Type
export const DraftPart = /* @__PURE__ */ Schema.Literals([
	"when",
	"to",
	"field",
	"value",
	"notify",
	"message",
])
export type DraftPart = typeof DraftPart.Type

const PERSON = "The person who changed it"
const targetsIn = (fields: ReadonlyArray<Property>, key: string) =>
	fieldTargets(
		fields.find((f) => f.key === key),
		PERSON,
	)

/** A draft to start from: when the first choice field is set to its first option, set the first field a person can. */
export const newDraft = (fields: ReadonlyArray<Property>): AutomationDraft => {
	const choice = fields.find((f) => f.kind === "select")
	const field = fields.find(settable)
	return {
		when: choice?.key ?? "added",
		to: choice?.options?.[0]?.value ?? "",
		field: field?.key ?? "",
		value: targetsIn(fields, field?.key ?? "")[0]?.value ?? "",
		notify: "",
		message: "",
	}
}

/** The draft with one part picked; picking what starts it or what it sets starts its value over. */
export const pickedDraft = (
	draft: AutomationDraft,
	part: DraftPart,
	value: string,
	fields: ReadonlyArray<Property>,
): AutomationDraft => {
	switch (part) {
		case "when":
			return {
				...draft,
				when: value,
				to: fields.find((f) => f.key === value)?.options?.[0]?.value ?? "",
			}
		case "field":
			return { ...draft, field: value, value: targetsIn(fields, value)[0]?.value ?? "" }
		default:
			return { ...draft, [part]: value }
	}
}

/** The builder's choices for each part a person picks from. */
export const draftChoices = (
	draft: AutomationDraft,
	fields: ReadonlyArray<Property>,
	noun: string,
	people: ReadonlyArray<{ readonly id: string; readonly name: string }>,
) => ({
	when: [
		{ value: "added", label: `a ${noun} is added` },
		...fields.flatMap((f) => (f.kind === "select" ? [{ value: f.key, label: f.label }] : [])),
	],
	to: (fields.find((f) => f.key === draft.when)?.options ?? []).map((o) => ({
		value: o.value,
		label: o.label,
	})),
	field: [
		...fields.flatMap((f) => (settable(f) ? [{ value: f.key, label: f.label }] : [])),
		{ value: "", label: "nothing" },
	],
	value: targetsIn(fields, draft.field).map(({ value, label }) => ({ value, label })),
	notify: [{ value: "", label: "no one" }, ...people.map((p) => ({ value: p.id, label: p.name }))],
})

/** The automation the draft makes, or null while it does nothing. */
export const draftAutomation = (
	draft: AutomationDraft,
	fields: ReadonlyArray<Property>,
	id: string,
): Automation | null => {
	const target = targetsIn(fields, draft.field).find((t) => t.value === draft.value)
	if ((draft.field !== "" && target === undefined) || (draft.field === "" && draft.notify === "")) {
		return null
	}
	return {
		id,
		on: true,
		when:
			draft.when === "added" ? { kind: "added" } : { kind: "set", key: draft.when, to: draft.to },
		then: target === undefined ? [] : [{ key: draft.field, to: target.to }],
		...(draft.notify === ""
			? {}
			: { notify: { person: draft.notify, message: draft.message.trim() } }),
	}
}
