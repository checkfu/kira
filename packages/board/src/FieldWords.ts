import type { ApprovalState } from "./Approvals.ts"
import type { EventOn } from "./AutomationEvents.ts"
import { HARNESS_LABELS } from "./CodeSessions.ts"
import type { EndedWhy } from "./CodeSessions.ts"
import type { Condition, ConditionValue, Operator } from "./Conditions.ts"
import { OPERATOR_WORDS, operatorOf, OPERATORS_FOR, valueOf, WAS } from "./Conditions.ts"
import type { DocKind } from "./Docs.ts"
import type { Status } from "./Issues.ts"
import type { HomeType } from "./Messages.ts"
import type { ProjectStatus } from "./Projects.ts"
import type { PullRequestState } from "./PullRequests.ts"
import type { Priority } from "./Values.ts"

// Every field of a record a condition or a change may name, in a person's words: what it is called,
// what it holds, and how a value of it reads. A definition keeps the column and the id ("assignee",
// an email; "project", an id); nothing shows either to a person. The builder's pickers, an
// automation's page and the list all read this one dictionary.

/** Each status as a person reads it. */
export const STATUS_WORDS = {
	triage: "Triage",
	backlog: "Backlog",
	todo: "Todo",
	in_progress: "In Progress",
	in_review: "In Review",
	done: "Done",
	canceled: "Canceled",
	duplicate: "Duplicate",
} as const satisfies Readonly<Record<Status, string>>

export const PRIORITY_WORDS = {
	urgent: "Urgent",
	high: "High",
	medium: "Medium",
	low: "Low",
	none: "No priority",
} as const satisfies Readonly<Record<Priority, string>>

export const PROJECT_STATUS_WORDS = {
	backlog: "Backlog",
	planned: "Planned",
	started: "In Progress",
	paused: "Paused",
	completed: "Completed",
	canceled: "Canceled",
} as const satisfies Readonly<Record<ProjectStatus, string>>

/** What an update from before could say of its project: a saved automation may still ask it. */
const HEALTH_WORDS = {
	on_track: "On track",
	at_risk: "At risk",
	off_track: "Off track",
} as const

const DOC_KIND_WORDS = {
	doc: "Doc",
	design: "Design",
	whiteboard: "Whiteboard",
} as const satisfies Readonly<Record<DocKind, string>>

const PULL_REQUEST_WORDS = {
	open: "Open",
	merged: "Merged",
	closed: "Closed",
} as const satisfies Readonly<Record<PullRequestState, string>>

/** What a message or a file is in, as "its place is …" says it. */
/** Each place a message is posted on, in words. */
export const PLACE_WORDS = {
	channel: "a channel",
	issue: "an issue",
	project: "a project",
	doc: "a doc, a design or a whiteboard",
	row: "a table's row",
} as const satisfies Readonly<Record<HomeType, string>>

/** What came of a bot's ask for a yes. */
const ANSWER_WORDS = {
	asked: "Waiting",
	used: "Approved",
	failed: "Approved, but it couldn't be done",
	denied: "Denied",
	expired: "Nobody answered in time",
	withdrawn: "Taken back",
} as const satisfies Readonly<Record<ApprovalState, string>>

const ENDED_WORDS = {
	finished: "It finished",
	failed: "It failed",
	stopped: "It was stopped",
	at_budget: "It reached its budget",
	timed_out: "It ran out of time",
	refused: "It was refused",
	unanswered: "It was never answered",
} as const satisfies Readonly<Record<EndedWhy, string>>

/** What a field keeps the id of, said by its name. */
export type NamedKind =
	| "person"
	| "bot"
	| "actor"
	| "project"
	| "label"
	| "channel"
	| "table"
	| "issue"
	| "doc"
	| "automation"
	| "cycle"
	/** where a message is posted: a channel or an issue's thread */
	| "place"

/** What a field holds: which control picks a value of it, and how a value reads. */
export type Holds =
	| { readonly _tag: "Choice"; readonly words: Readonly<Record<string, string>> }
	/** one record or person, kept as its id; `none` is how nobody or nothing reads, where it may be */
	| { readonly _tag: "Named"; readonly of: NamedKind; readonly none: string | null }
	/** a list of labels */
	| { readonly _tag: "Labels" }
	/** a list of the people and bots a message names */
	| { readonly _tag: "Mentions" }
	/** a yes or no: its label reads after "it is" */
	| { readonly _tag: "Flag" }
	/** a calendar day, kept as a number */
	| { readonly _tag: "Day" }
	/** a moment, kept as milliseconds */
	| { readonly _tag: "Moment" }
	| { readonly _tag: "Number" }
	| { readonly _tag: "Text" }

export interface FieldWords {
	/** the column, as a definition keeps it */
	readonly field: string
	readonly label: string
	readonly holds: Holds
	/** the label is a name a person gave it, such as a table's column: never put in lower case */
	readonly own?: true
	/** whether the builder offers it for a condition: one only kira reads is named, never offered */
	readonly offered: boolean
}

const TEXT: Holds = { _tag: "Text" }
const FLAG: Holds = { _tag: "Flag" }
const DAY: Holds = { _tag: "Day" }
const MOMENT: Holds = { _tag: "Moment" }
const NUMBER: Holds = { _tag: "Number" }
const LABELS: Holds = { _tag: "Labels" }
const MENTIONS: Holds = { _tag: "Mentions" }
const choice = (words: Readonly<Record<string, string>>): Holds => ({ _tag: "Choice", words })
const named = (of: NamedKind, none: string | null = null): Holds => ({ _tag: "Named", of, none })

const offered = (field: string, label: string, holds: Holds): FieldWords => ({
	field,
	label,
	holds,
	offered: true,
})
const kept = (field: string, label: string, holds: Holds): FieldWords => ({
	field,
	label,
	holds,
	offered: false,
})

const TITLE = offered("title", "Title", TEXT)
const DESCRIPTION = offered("description", "Description", TEXT)
const PRIORITY = offered("priority", "Priority", choice(PRIORITY_WORDS))
const PROJECT = offered("project", "Project", named("project", "no project"))
const MAKER = offered("created_by", "Creator", named("person"))
const ARCHIVED = offered("archived", "Archived", FLAG)
/** What every record keeps for kira itself. */
const ITS_OWN: ReadonlyArray<FieldWords> = [
	kept("id", "Id", TEXT),
	kept("number", "Number", NUMBER),
	kept("created_at", "Time made", MOMENT),
	kept("updated_at", "Last change", MOMENT),
]
const CANVAS = kept("canvas", "Drawing", NUMBER)
/** What every doc, design and whiteboard has of its own: which one it is, read by its name. */
const A_DOCS_OWN: ReadonlyArray<FieldWords> = [
	kept("id", "Name", named("doc")),
	...ITS_OWN.filter((each) => each.field !== "id"),
]

/** Each type of record's fields, in the order a person is offered them. */
export const FIELDS: Readonly<Record<EventOn, ReadonlyArray<FieldWords>>> = {
	issue: [
		offered("labels", "Labels", LABELS),
		offered("status", "Status", choice(STATUS_WORDS)),
		PRIORITY,
		offered("assignee", "Assignee", named("person", "no one")),
		offered("delegate", "Bot", named("bot", "no bot")),
		PROJECT,
		offered("due", "Due date", DAY),
		offered("estimate", "Estimate", NUMBER),
		offered("cycle", "Cycle", named("cycle", "no cycle")),
		TITLE,
		DESCRIPTION,
		ARCHIVED,
		kept("parent", "Parent issue", named("issue", "no issue")),
		kept("original", "Original issue", named("issue", "no issue")),
		kept("repeats", "Repeated by", named("automation", "no automation")),
		...ITS_OWN,
	],
	project: [
		offered("status", "Status", choice(PROJECT_STATUS_WORDS)),
		PRIORITY,
		offered("lead", "Lead", named("person", "no one")),
		offered("start", "Start date", DAY),
		offered("target", "Target date", DAY),
		TITLE,
		DESCRIPTION,
		offered("repo", "Repository", TEXT),
		ARCHIVED,
		...ITS_OWN,
	],
	update: [
		offered("health", "Health", choice(HEALTH_WORDS)),
		PROJECT,
		offered("author", "Author", named("person")),
		offered("description", "Text", TEXT),
		ARCHIVED,
		...ITS_OWN,
	],
	doc: [
		offered("kind", "Kind", choice(DOC_KIND_WORDS)),
		TITLE,
		offered("text", "Text", TEXT),
		PROJECT,
		MAKER,
		ARCHIVED,
		kept("home", "Place", TEXT),
		kept("body", "Text", TEXT),
		CANVAS,
		...A_DOCS_OWN,
	],
	design: [TITLE, PROJECT, MAKER, ARCHIVED, CANVAS, ...A_DOCS_OWN],
	whiteboard: [TITLE, PROJECT, MAKER, ARCHIVED, CANVAS, ...A_DOCS_OWN],
	table: [TITLE, PROJECT, MAKER, ARCHIVED, kept("fields", "Columns", TEXT), ...ITS_OWN],
	row: [
		offered("table_id", "Table", named("table")),
		offered("assignee", "Assignee", named("person", "no one")),
		MAKER,
		ARCHIVED,
		kept("cells", "Cells", TEXT),
		...ITS_OWN,
	],
	channel: [offered("title", "Name", TEXT), DESCRIPTION, PROJECT, MAKER, ARCHIVED, ...ITS_OWN],
	message: [
		offered("home", "Place", named("place")),
		offered("author", "Author", named("actor")),
		offered("body", "Text", TEXT),
		offered("mentions", "Mentions", MENTIONS),
		offered("reply", "A reply", FLAG),
		offered("resolved", "Resolved", FLAG),
		ARCHIVED,
		kept("mentioned", "Mentioning somebody", FLAG),
		kept("home_type", "Place", choice(PLACE_WORDS)),
		kept("parent", "Thread", TEXT),
		...ITS_OWN,
	],
	file: [
		offered("name", "Name", TEXT),
		offered("kind", "File type", TEXT),
		offered("size", "Size in bytes", NUMBER),
		offered("uploader", "Uploader", named("person")),
		ARCHIVED,
		kept("home_type", "Place", choice(PLACE_WORDS)),
		kept("home", "Place", TEXT),
		...ITS_OWN,
	],
	code_session: [
		TITLE,
		offered("owner", "Person", named("person")),
		PROJECT,
		offered("harness", "Coding agent", choice(HARNESS_LABELS)),
		offered("model", "Model", TEXT),
		offered("ended_why", "Reason it ended", choice(ENDED_WORDS)),
		offered("reviewed", "Reviewed", FLAG),
		ARCHIVED,
		...ITS_OWN,
	],
	pull_request: [
		offered("repo", "Repository", TEXT),
		TITLE,
		offered("state", "State", choice(PULL_REQUEST_WORDS)),
		offered("check", "Check", TEXT),
		kept("check_url", "Check's address", TEXT),
		kept("url", "Address", TEXT),
		kept("opened_at", "Time opened", MOMENT),
		...ITS_OWN,
	],
	// the triggers of before: no product offers them and a run is given none of their fields, so
	// each is only read, for an automation on one that stands as removed
	error: [
		kept("title", "Title", TEXT),
		kept("project", "Project", named("project", "no project")),
		kept("archived", "Archived", FLAG),
		...ITS_OWN,
	],
	deploy: [kept("title", "Title", TEXT), ...ITS_OWN],
	// the bot itself is what is asked first: which one
	bot: [
		offered("id", "Name", named("bot")),
		offered("owner", "Person", named("person")),
		offered("body", "Message's text", TEXT),
		offered("command", "Action it asks for", TEXT),
		offered("answer", "Answer", choice(ANSWER_WORDS)),
		offered("why", "Reason", TEXT),
		offered("asked", "Request", TEXT),
		kept("may_answer", "Who may answer", TEXT),
		kept("name", "Name", TEXT),
		kept("message", "Message", TEXT),
		kept("approval", "Approval", TEXT),
		kept("task", "Task", TEXT),
	],
}

/** Who made the change: no column of the record, so it is asked of any. */
const BY: ReadonlyArray<FieldWords> = [
	kept("by", "Changed by", named("actor")),
	kept("by_kind", "Changed by", choice({ person: "a person", agent: "a bot", system: "kira" })),
]

/** A column no dictionary names, read as words: one kept by a newer version, or written by hand. */
const unnamed = (field: string): FieldWords =>
	kept(field, field.replaceAll(/[._]+/gu, " ").trim() || "Field", TEXT)

/** A field a condition names, in words, and whether it is asked of the record before the change. */
interface FieldAsked {
	readonly words: FieldWords
	readonly before: boolean
}

export const fieldAsked = (
	on: EventOn,
	field: string,
	/** a table's columns, for what a row's cells are called (RowEvents.ts) */
	columns: ReadonlyArray<FieldWords> = [],
): FieldAsked => {
	const before = field.startsWith(WAS)
	const column = before ? field.slice(WAS.length) : field
	const from = [...(before ? [] : BY), ...FIELDS[on], ...columns]
	return {
		words:
			from.find((each) => each.field === column) ??
			// a column of a table not read yet, or gone: never its id
			(on === "row" && column.startsWith("cells.")
				? kept(column, "Column", TEXT)
				: unnamed(column)),
		before,
	}
}

/** The operators that make sense of what a field holds, in the order a person is offered them. */
export const operatorsFor = (holds: Holds): ReadonlyArray<Operator> => {
	switch (holds._tag) {
		case "Labels":
		case "Mentions":
			return OPERATORS_FOR.list
		case "Flag":
			return OPERATORS_FOR.flag
		case "Number":
			return OPERATORS_FOR.number
		case "Day":
		case "Moment":
			return OPERATORS_FOR.number.filter((operator) => operator !== "in")
		case "Text":
			return OPERATORS_FOR.text
		// one picked by name is that one, one of some, or none: no part of its id is ever typed
		case "Choice":
			return ["is", "isNot", "in"]
		case "Named":
			return holds.none === null
				? ["is", "isNot", "in"]
				: ["is", "isNot", "in", "isEmpty", "isNotEmpty"]
	}
}

/** An operator in words, for what it compares: a date is after another, not more than it. */
export const operatorWords = (holds: Holds, operator: Operator): string => {
	if (holds._tag === "Day" || holds._tag === "Moment") {
		switch (operator) {
			case "gt":
				return "is after"
			case "gte":
				return "is on or after"
			case "lt":
				return "is before"
			case "lte":
				return "is on or before"
			default:
		}
	}
	return OPERATOR_WORDS[operator]
}

/** The name of what an id is of; undefined while it isn't read, or once it is gone. */
export type NameOf = (of: NamedKind, id: string) => string | undefined

/** What stands in for a name that isn't known: never the id. */
const SOME = {
	person: "a person",
	bot: "a bot",
	actor: "a person or a bot",
	project: "a project",
	label: "a label",
	channel: "a channel",
	table: "a table",
	issue: "an issue",
	doc: "a doc",
	automation: "an automation",
	place: "a place",
	cycle: "a cycle",
} as const satisfies Readonly<Record<NamedKind, string>>

export const namedWords = (of: NamedKind, id: string, nameOf: NameOf): string =>
	nameOf(of, id) ?? SOME[of]

/** A date in UTC, where a day's own number was put: "Dec 31, 2026". */
const DATE = new Intl.DateTimeFormat("en-US", {
	month: "short",
	day: "numeric",
	year: "numeric",
	timeZone: "UTC",
})

const dayWords = (day: number): string =>
	DATE.format(Date.UTC(Math.floor(day / 10_000), (Math.floor(day / 100) % 100) - 1, day % 100))

/** A value as it reads where no field says more of it. */
const plainWords = (value: ConditionValue): string =>
	value === null || value === ""
		? "empty"
		: typeof value === "boolean"
			? value
				? "yes"
				: "no"
			: typeof value === "number"
				? String(value)
				: `"${value}"`

/** One value of a field, as a person reads it: "Urgent", "Ada", "Dec 31, 2026". */
const fieldValueWords = (holds: Holds, value: ConditionValue, nameOf: NameOf): string => {
	switch (holds._tag) {
		case "Choice":
			return Object.entries(holds.words).find(([each]) => each === value)?.[1] ?? plainWords(value)
		case "Named":
			return value === null && holds.none !== null
				? holds.none
				: typeof value === "string" && value !== ""
					? namedWords(holds.of, value, nameOf)
					: plainWords(value)
		case "Labels":
			return typeof value === "string" && value !== ""
				? namedWords("label", value, nameOf)
				: plainWords(value)
		case "Mentions":
			return typeof value === "string" && value !== ""
				? namedWords("actor", value, nameOf)
				: plainWords(value)
		case "Day":
			return typeof value === "number" ? dayWords(value) : plainWords(value)
		case "Moment":
			return typeof value === "number" ? DATE.format(value) : plainWords(value)
		case "Flag":
			return value === 1 || value === 0 ? plainWords(value === 1) : plainWords(value)
		case "Number":
		case "Text":
			return plainWords(value)
	}
}

/** A label inside a sentence: "its due date". */
const inSentence = ({ label, own }: FieldWords): string =>
	own === true ? label : `${label.charAt(0).toLowerCase()}${label.slice(1)}`

/** What started a run, by its field, as it is called inside a sentence: "due date", never "due". */
export const startedWords = (on: EventOn | undefined, field: string): string =>
	on === undefined ? field : inSentence(fieldAsked(on, field).words)

/** What a condition asks about, as its sentence starts: "its due date", "the one who changed it". */
export const subjectWords = (
	on: EventOn,
	field: string,
	columns: ReadonlyArray<FieldWords> = [],
): string => {
	const { words, before } = fieldAsked(on, field, columns)
	const then = before ? " before the change" : ""
	return BY.includes(words)
		? "the one who changed it"
		: words.holds._tag === "Flag"
			? `whether it ${before ? "was" : "is"} ${inSentence(words)}${then}`
			: `its ${inSentence(words)}${then}`
}

/** Whether a yes or no is asked to be yes; undefined for a question of it that is neither. */
const askedYes = (condition: Condition): boolean | undefined => {
	const value = "is" in condition ? condition.is : "isNot" in condition ? condition.isNot : null
	const yes = value === true || value === 1 ? true : value === false || value === 0 ? false : null
	return yes === null ? undefined : "isNot" in condition ? !yes : yes
}

const isList = (
	value: ConditionValue | ReadonlyArray<ConditionValue>,
): value is ReadonlyArray<ConditionValue> => Array.isArray(value)

/**
 * One condition as a person reads it, after "if": "its priority is Urgent", "it has the label Bug",
 * "it isn't archived", "its status before the change is Todo".
 */
export const conditionWords = (
	on: EventOn,
	condition: Condition,
	nameOf: NameOf,
	columns: ReadonlyArray<FieldWords> = [],
): string => {
	const { words, before } = fieldAsked(on, condition.field, columns)
	const { holds } = words
	const then = before ? " before the change" : ""
	const yes = holds._tag === "Flag" ? askedYes(condition) : undefined
	if (yes !== undefined) {
		const is = before ? (yes ? "was" : "wasn't") : yes ? "is" : "isn't"
		return `it ${is} ${inSentence(words)}${then}`
	}
	if (holds._tag === "Labels") {
		if ("has" in condition || "hasNot" in condition) {
			const has = before
				? "has" in condition
					? "had"
					: "didn't have"
				: "has" in condition
					? "has"
					: "doesn't have"
			const label = "has" in condition ? condition.has : condition.hasNot
			return `it ${has} the label ${fieldValueWords(holds, label, nameOf)}${then}`
		}
		if ("isEmpty" in condition || "isNotEmpty" in condition) {
			return `it ${before ? "had" : "has"} ${"isEmpty" in condition ? "no labels" : "a label"}${then}`
		}
	}
	if (holds._tag === "Mentions") {
		if ("has" in condition) {
			return `it mentions ${fieldValueWords(holds, condition.has, nameOf)}`
		}
		if ("hasNot" in condition) {
			return `it doesn't mention ${fieldValueWords(holds, condition.hasNot, nameOf)}`
		}
		if ("isEmpty" in condition || "isNotEmpty" in condition) {
			return `it mentions ${"isEmpty" in condition ? "nobody" : "somebody"}`
		}
	}
	const operator = operatorOf(condition)
	const value = valueOf(condition)
	const said = (each: ConditionValue) => fieldValueWords(holds, each, nameOf)
	const compared =
		value === undefined
			? ""
			: ` ${isList(value) ? value.map((each) => said(each)).join(", ") : said(value)}`
	return `${subjectWords(on, condition.field, columns)} ${operatorWords(holds, operator)}${compared}`
}

/** Fields that are several things: "its labels change". */
const MANY: ReadonlySet<string> = new Set(["labels", "fields", "cells"])

/** A change of a field, after its record: "due date changes", "labels change". */
export const changeWords = (
	on: EventOn,
	field: string,
	columns: ReadonlyArray<FieldWords> = [],
): string =>
	`${inSentence(fieldAsked(on, field, columns).words)} ${MANY.has(field) ? "change" : "changes"}`

/** 20270331 as 2027-03-31. */
export const dayText = (day: number | null) => (day === null ? null : dayWritten(day))
export const dayWritten = (day: number): string => {
	const digits = String(day)
	return `${digits.slice(0, 4)}-${digits.slice(4, 6)}-${digits.slice(6, 8)}`
}
