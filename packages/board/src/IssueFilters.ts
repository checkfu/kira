import { Schema } from "effect"

// What an issue list can be filtered by: one table, read by the filter bar that offers each field,
// the address and the saved views that keep what is chosen, and (through the filter it builds) the
// server that answers. A field added here is a field every one of those must say something about:
// the records that name each field (labels, marks, the address) are typed by it, so one left out
// does not compile.

/** The fields, in the order the filter menu offers them. */
const FILTER_FIELD_KEYS = [
	"status",
	"priority",
	"assignee",
	"creator",
	"delegate",
	"project",
	"member",
	"milestone",
	"cycle",
	"labels",
	"due",
	"created",
	"updated",
	"title",
	"parent",
	"outside",
	"archived",
] as const

export const FilterField = Schema.Literals(FILTER_FIELD_KEYS)
export type FilterField = typeof FilterField.Type

/** What each field is called in the menu and on its chip. */
export const FILTER_LABELS = {
	status: "Status",
	priority: "Priority",
	assignee: "Assignee",
	creator: "Creator",
	delegate: "Handed to a bot",
	project: "Project",
	member: "Project member",
	milestone: "Milestone",
	cycle: "Cycle",
	labels: "Labels",
	due: "Due date",
	created: "Created",
	updated: "Updated",
	title: "Title",
	parent: "Sub-issue of",
	outside: "Written by a connected app",
	archived: "Archived",
} as const satisfies Readonly<Record<FilterField, string>>

/**
 * What a field keeps: any of several values ("many"), one value or none ("one"), one of a few
 * ready-made choices ("preset"), or words typed ("typed").
 */
export const FILTER_TAKES = {
	status: "many",
	priority: "many",
	assignee: "one",
	creator: "one",
	delegate: "one",
	project: "one",
	member: "one",
	milestone: "one",
	cycle: "one",
	labels: "many",
	due: "preset",
	created: "preset",
	updated: "preset",
	title: "typed",
	parent: "one",
	outside: "preset",
	archived: "preset",
} as const satisfies Readonly<Record<FilterField, "many" | "one" | "preset" | "typed">>

/** The fields that may be turned round, "is not": every one but the two whose choice is a sentence, and the project's member. */
export const canBeNot = (field: FilterField): boolean =>
	field !== "archived" && field !== "outside" && field !== "member"

/** The ready-made choices of the date fields, by the words the address and saved views keep. */
export const DUE_PRESETS = ["overdue", "week", "none"] as const
export const WHEN_PRESETS = ["today", "week", "month"] as const
