import { Effect, Schema } from "effect"
import { BotId } from "./Bots.ts"
import { placeBetween } from "./Body.ts"
import { COPIED_STILL, wordsFromOutside } from "./CopiedWords.ts"
import type { Carry } from "./Files.ts"
import type { IssueGroup } from "./IssueGroups.ts"
import type { IssueOrder } from "./IssueOrders.ts"
import { PLACE_REACH } from "./IssuePlace.ts"
import type { PlaceInList, PlaceRead } from "./IssuePlace.ts"
import { namesPath } from "./DocLinks.ts"
import { labelIdsOf, labelIdsText, LabelIds, LABELS_ON_AN_ISSUE } from "./Labels.ts"
import { TAKEN_ALONG } from "./Records.ts"
import type { RecordType, Records } from "./Records.ts"
import { personOnly } from "./People.ts"
import { isAPrefix, prefixHere } from "./Prefixes.ts"
import { openIssue } from "./IssueOpen.ts"
import { openProject } from "./ProjectOpen.ts"
import { refusal } from "./Refused.ts"
import { allOf, any, Flag, rows, whereAll } from "./Sql.ts"
import type { Bind, Sql, Value } from "./Sql.ts"
import { Day, Description, Email, Id, Priority, Title, personFor } from "./Values.ts"
import type { Actor, Page } from "./Values.ts"

export const Status = Schema.Literals([
	"triage",
	"backlog",
	"todo",
	"in_progress",
	"in_review",
	"done",
	"canceled",
	"duplicate",
])
export type Status = typeof Status.Type
/** The statuses an issue can be given: duplicate comes only with naming the original. */
export const SettableStatus = Schema.Literals([
	"triage",
	"backlog",
	"todo",
	"in_progress",
	"in_review",
	"done",
	"canceled",
])
export const OPEN: ReadonlyArray<Status> = ["triage", "backlog", "todo", "in_progress", "in_review"]

/** The points an issue may be given: how big it is, in plain steps. None is no estimate. */
export const ESTIMATES = [1, 2, 3, 5, 8] as const
export const Estimate = Schema.Literals(ESTIMATES)
export type Estimate = typeof Estimate.Type

/** What an issue's fields may be changed to, one at a time. */
const IssueFields = {
	title: Title,
	description: Description,
	status: Status,
	priority: Priority,
	assignee: Schema.NullOr(Email),
	project: Schema.NullOr(Id),
	/** The issue this one duplicates, or null. Marking one keeps its status for when it is unmarked. */
	original: Schema.NullOr(Id),
	/** The issue this one is a sub-issue of, or null. A sub-issue shows its top issue's project. */
	parent: Schema.NullOr(Id),
	/** The bot doing the work for the assignee, or null. Only a connected bot can be named. */
	delegate: Schema.NullOr(BotId),
	/** The day it is due, or null. */
	due: Schema.NullOr(Day),
	/** Its points, or null for none. */
	estimate: Schema.NullOr(Estimate),
	/** The milestone of its project it belongs to, or null; one archived or of another project reads as none. */
	milestone: Schema.NullOr(Id),
	/** The cycle it is planned in, or null; one archived reads as none. */
	cycle: Schema.NullOr(Id),
}

export const IssueField = Schema.Literals([
	"title",
	"description",
	"status",
	"priority",
	"assignee",
	"project",
	"original",
	"parent",
	"delegate",
	"due",
	"estimate",
	"milestone",
	"cycle",
	"labels",
	"archived",
])

export const Issue = Schema.Struct({
	id: Id,
	number: Schema.Int,
	...IssueFields,
	/** The day it is due; none on a page that meets a board from before due days. */
	due: Schema.NullOr(Day).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** Its points; none on a page that meets a board from before them. */
	estimate: Schema.NullOr(Estimate).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** Its milestone; none on a page that meets a board from before them. */
	milestone: Schema.NullOr(Id).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** Its cycle; none on a page that meets a board from before them. */
	cycle: Schema.NullOr(Id).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** The ids of the labels it carries, sorted; none on a page that meets a board from before them. */
	labels: Schema.Array(Id).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
	archived: Schema.Boolean,
	/** When it is to have reached the status a rule wants (Slas.ts); none once it has, or with no rule. */
	slaBy: Schema.optional(Schema.NullOr(Schema.Int)),
	createdAt: Schema.Int,
	updatedAt: Schema.Int,
})
export type Issue = typeof Issue.Type

/** An issue named by a link: its key's number and its title. */
export const IssueRef = Schema.Struct({ id: Id, number: Schema.Int, title: Schema.String })
export type IssueRef = typeof IssueRef.Type

/** A sub-issue as its parent lists it. */
export const SubIssue = Schema.Struct({
	...IssueRef.fields,
	status: Status,
	priority: Priority.pipe(Schema.withDecodingDefaultKey(Effect.succeed("none" as const))),
	/** The name of who it is assigned to, as people know them. */
	assigneeName: Schema.NullOr(Schema.String).pipe(
		Schema.withDecodingDefaultKey(Effect.succeed(null)),
	),
})
export type SubIssue = typeof SubIssue.Type

/** An issue as lists show it: no description, and its project's name. */
export const IssueListed = Schema.Struct({
	...Issue.mapFields(({ description: _, ...fields }) => fields).fields,
	projectTitle: Schema.NullOr(Schema.String),
	/** How many sub-issues it has that aren't archived, and how many of those are done. */
	subIssues: Schema.Int,
	subIssuesDone: Schema.Int,
	/** The number of its parent, for a row that stands apart from it; left out by a board before this. */
	parentNumber: Schema.optional(Schema.NullOr(Schema.Int)),
})
export type IssueListed = typeof IssueListed.Type

/** A span of days an issue is due in, or none; `not` keeps what falls outside it. */
const DueFilter = Schema.Struct({
	from: Schema.optional(Day),
	to: Schema.optional(Day),
	none: Schema.optional(Schema.Boolean),
	/** only issues still owed: not done, canceled or a duplicate */
	open: Schema.optional(Schema.Boolean),
	not: Schema.optional(Schema.Boolean),
})
/** A span of times, in milliseconds; `not` keeps what falls outside it. */
const TimeFilter = Schema.Struct({
	from: Schema.optional(Schema.Finite),
	to: Schema.optional(Schema.Finite),
	not: Schema.optional(Schema.Boolean),
})

export const IssueFilter = Schema.Struct({
	statuses: Schema.optional(Schema.Array(Status)),
	priorities: Schema.optional(Schema.Array(Priority)),
	/** A project's id, or null for issues in no project. */
	project: Schema.optional(Schema.NullOr(Id)),
	assignee: Schema.optional(Schema.NullOr(Email)),
	/** A milestone's id, or null for issues in none. */
	milestone: Schema.optional(Schema.NullOr(Id)),
	/** A cycle's id, or null for issues in none. */
	cycle: Schema.optional(Schema.NullOr(Id)),
	/** A bot's id, or null for issues no bot is doing. */
	delegate: Schema.optional(Schema.NullOr(BotId)),
	/** The sub-issues of this issue, or null for issues that are nobody's sub-issue. */
	parent: Schema.optional(Schema.NullOr(Id)),
	/** Only issues holding words an untrusted bot wrote (true), or only those holding none (false). */
	outside: Schema.optional(Schema.Boolean),
	/** Only issues carrying any of these labels, by id. */
	labels: Schema.optional(Schema.Array(Id).check(Schema.isMaxLength(LABELS_ON_AN_ISSUE))),
	/** Only the issues of projects this person is a member of (a project's lead is not by that one). */
	projectMember: Schema.optional(Email),
	/** Only the issues this person filed, as themselves or by an agent for them. */
	createdBy: Schema.optional(Email),
	/** Only the issues this person follows: the ones they filed, wrote in, or chose to. */
	followedBy: Schema.optional(Email),
	/** Only the issues this person changed or wrote in, as themselves or by an agent for them. */
	touchedBy: Schema.optional(Email),
	/** Archived issues too. */
	archived: Schema.optional(Schema.Boolean),
	/** Words of the title, or a key like KIR-12. */
	text: Schema.optional(Schema.String.check(Schema.isMaxLength(200))),
	/** What an issue must not be: each field's values it may not hold, as "is not" on the filter bar. */
	without: Schema.optional(
		Schema.Struct({
			statuses: Schema.optional(Schema.Array(Status)),
			priorities: Schema.optional(Schema.Array(Priority)),
			/** null stands for "no project", "no one", "no bot", "nobody's sub-issue" */
			projects: Schema.optional(Schema.Array(Schema.NullOr(Id))),
			milestones: Schema.optional(Schema.Array(Schema.NullOr(Id))),
			cycles: Schema.optional(Schema.Array(Schema.NullOr(Id))),
			assignees: Schema.optional(Schema.Array(Schema.NullOr(Email))),
			delegates: Schema.optional(Schema.Array(Schema.NullOr(BotId))),
			parents: Schema.optional(Schema.Array(Schema.NullOr(Id))),
			labels: Schema.optional(Schema.Array(Id).check(Schema.isMaxLength(LABELS_ON_AN_ISSUE))),
			creators: Schema.optional(Schema.Array(Email)),
		}),
	),
	/** Due on these days, inclusive; or with no due day; and, with `open`, only while it is owed. */
	due: Schema.optional(DueFilter),
	/** The calendar window stays in force even when the reader negates a due filter. */
	dueWithin: Schema.optional(Schema.Struct({ from: Day, to: Day })),
	/** Filed, or last changed, within these times (milliseconds), inclusive. */
	created: Schema.optional(TimeFilter),
	updated: Schema.optional(TimeFilter),
	/** Every one of these words in the title; with `not`, an issue that does not hold them all. */
	title: Schema.optional(
		Schema.Struct({
			text: Schema.String.check(Schema.isMaxLength(200)),
			not: Schema.optional(Schema.Boolean),
		}),
	),
	/** Only the issues with these numbers: what a page that names issues reads them with, in one read. */
	numbers: Schema.optional(Schema.Array(Schema.Int).check(Schema.isMaxLength(100))),
})
export type IssueFilter = typeof IssueFilter.Type

export const NewIssue = Schema.Struct({
	id: Id,
	title: Title,
	description: Schema.optional(Description),
	status: Schema.optional(Status),
	priority: Schema.optional(Priority),
	assignee: Schema.optional(Schema.NullOr(Email)),
	project: Schema.optional(Schema.NullOr(Id)),
	/** Files it as a sub-issue of this issue; it then shows that issue's top's project. */
	parent: Schema.optional(Schema.NullOr(Id)),
	/** The labels it carries from the start, by id: written with it, in the one change that files it. */
	labels: Schema.optional(Schema.Array(Id).check(Schema.isMaxLength(LABELS_ON_AN_ISSUE))),
	/** The day it is due, if any. */
	due: Schema.optional(Schema.NullOr(Day)),
	/** Its points, if any. */
	estimate: Schema.optional(Schema.NullOr(Estimate)),
})
export type NewIssue = typeof NewIssue.Type

/** An issue as a person files it: a new one, and the bot it is given to at once, if any. */
export const IssueToFile = Schema.Struct({
	...NewIssue.fields,
	milestone: Schema.optional(Id),
	cycle: Schema.optional(Id),
	delegate: Schema.optional(Schema.NullOr(BotId)),
})
export type IssueToFile = typeof IssueToFile.Type

/** An issue brought from another tracker: it keeps its number and when it was filed. */
const ImportedIssue = Schema.Struct({
	...NewIssue.fields,
	/** The number to keep, from another kira; left out, it takes the next, as a new issue does. */
	number: Schema.optional(Schema.Int.check(Schema.isGreaterThan(0))),
	/** The key it had where it came from, such as ENG-12: it is still found by that. */
	oldKey: Schema.optional(
		Schema.String.check(Schema.isPattern(/^[A-Za-z][A-Za-z0-9]{0,9}-\d{1,9}$/u)),
	),
	filedAt: Schema.Int,
})
type ImportedIssue = typeof ImportedIssue.Type

const ListedRow = Schema.Struct({
	...IssueListed.mapFields(
		({ subIssues: _all, subIssuesDone: _done, parentNumber: _parent, ...fields }) => fields,
	).fields,
	labels: Schema.fromJsonString(Schema.Array(Id)),
	archived: Flag,
})
const Progress = Schema.Struct({ parent: Schema.String, total: Schema.Int, done: Schema.Int })
const Row = Schema.Struct({
	...Issue.fields,
	labels: Schema.fromJsonString(Schema.Array(Id)),
	archived: Flag,
})
const Ranked = Schema.Struct({
	...ListedRow.fields,
	statusRank: Schema.Int,
	priorityRank: Schema.Int,
	cursorKeys: Schema.String,
})

export { IssueOrder } from "./IssueOrders.ts"
export { IssueGroup } from "./IssueGroups.ts"

/** One key a page is read in: a column or expression, rising or falling. None is ever null. */
interface Key {
	readonly expr: string
	readonly desc?: true
}
const NEWEST: Key = { expr: "number", desc: true }
/**
 * An issue's milestone as lists and filters read it: its column while that milestone is live and of
 * the issue's own project, else none. So archiving a milestone, or moving the issue to another
 * project, leaves the column alone and shows none, and undoing brings it back.
 */
const MILESTONE_NOW = `(SELECT milestones.id FROM milestones WHERE milestones.id = issues.milestone AND milestones.archived = 0 AND milestones.project IS issues.project)`
/** An issue's cycle as lists and filters read it: its column while that cycle is live, else none. */
const CYCLE_NOW = `(SELECT cycles.id FROM cycles WHERE cycles.id = issues.cycle AND cycles.archived = 0)`
/** What an issue's milestone or cycle column holds, whether or not it reads as one. */
const LeftIn = Schema.Struct({ held: Schema.String })
const READ_NOW = { milestone: MILESTONE_NOW, cycle: CYCLE_NOW } as const
/** Whether an issue may be put in one: a live milestone of its own project, or a live cycle. */
const MAY_HOLD = {
	milestone: {
		sql: "SELECT 1 FROM milestones JOIN issues ON issues.project = milestones.project WHERE milestones.id = ? AND milestones.archived = 0 AND issues.id = ?",
		why: "That milestone isn't one of this issue's project's, or it was deleted.",
	},
	cycle: {
		sql: "SELECT 1 FROM cycles, issues WHERE cycles.id = ? AND cycles.archived = 0 AND issues.id = ?",
		why: "There's no cycle like that, or it was deleted.",
	},
} as const
const ORDER_KEYS: Readonly<Record<IssueOrder, ReadonlyArray<Key>>> = {
	newest: [NEWEST],
	oldest: [{ expr: "number" }],
	board: [{ expr: "status_rank" }, { expr: "priority_rank" }, NEWEST],
	priority: [{ expr: "priority_rank" }, NEWEST],
	updated: [{ expr: "issues.updated_at", desc: true }, NEWEST],
	// those with a due day first, the soonest first; none of the keys is ever null. Two of one
	// day, and all those with none, come newest first: an order a person can name
	due: [{ expr: "(issues.due IS NULL)" }, { expr: "COALESCE(issues.due, 0)" }, NEWEST],
	// A to Z, as a person reads it: letters in either case together; two alike come newest first
	title: [{ expr: "lower(issues.title)" }, NEWEST],
	// the order people put them in: those not put anywhere yet first, newest first, then by place
	manual: [{ expr: "(issues.place IS NOT NULL)" }, { expr: "COALESCE(issues.place, '')" }, NEWEST],
}
const GROUP_KEYS: Readonly<Record<IssueGroup, ReadonlyArray<Key>>> = {
	status: [{ expr: "status_rank" }],
	priority: [{ expr: "priority_rank" }],
	// by the project's name, those with none last; two of one name kept apart by id
	project: [
		{ expr: "(projects.title IS NULL)" },
		{ expr: "COALESCE(projects.title, '')" },
		{ expr: "COALESCE(issues.project, '')" },
	],
	// by address, the unassigned last
	assignee: [{ expr: "(issues.assignee IS NULL)" }, { expr: "COALESCE(issues.assignee, '')" }],
	// by the first label, as the list shows it: by its name, those with none last
	labels: [
		{ expr: "(json_extract(issues.labels, '$[0]') IS NULL)" },
		{
			expr: "COALESCE((SELECT labels.name FROM labels WHERE labels.id = json_extract(issues.labels, '$[0]')), '')",
		},
		{ expr: "COALESCE(json_extract(issues.labels, '$[0]'), '')" },
	],
	// by the bot it is given to, those with none last
	delegate: [{ expr: "(issues.delegate IS NULL)" }, { expr: "COALESCE(issues.delegate, '')" }],
	// by due day, the soonest first, those with none last
	due: [{ expr: "(issues.due IS NULL)" }, { expr: "COALESCE(issues.due, 0)" }],
	// by points, the smallest first, those with none last
	estimate: [{ expr: "(issues.estimate IS NULL)" }, { expr: "COALESCE(issues.estimate, 0)" }],
	// by the milestone's place among its project's, those with none last
	milestone: [
		{ expr: `(${MILESTONE_NOW} IS NULL)` },
		{
			expr: `COALESCE((SELECT milestones.position FROM milestones WHERE milestones.id = ${MILESTONE_NOW}), '')`,
		},
		{ expr: `COALESCE(${MILESTONE_NOW}, '')` },
	],
	// by the cycle's first day, the earliest first, those with none last
	cycle: [
		{ expr: `(${CYCLE_NOW} IS NULL)` },
		{
			expr: `COALESCE((SELECT cycles.days FROM cycles WHERE cycles.id = ${CYCLE_NOW}), '')`,
		},
		{ expr: `COALESCE(${CYCLE_NOW}, '')` },
	],
	// by the month it was filed, the newest first
	created: [{ expr: "strftime('%Y-%m', issues.created_at / 1000, 'unixepoch')", desc: true }],
}

/** The keys a list is read in: a group's first, then the order's. */
const keysOf = (read: {
	readonly order?: IssueOrder
	readonly group?: IssueGroup
}): ReadonlyArray<Key> => [
	...(read.group === undefined ? [] : GROUP_KEYS[read.group]),
	...ORDER_KEYS[read.order ?? "newest"],
]
const orderedBy = (keys: ReadonlyArray<Key>) =>
	keys.map((key) => `${key.expr}${key.desc === true ? " DESC" : ""}`).join(", ")
/** A board's columns as they stand, whatever rank their statuses have in a list. */
const columnKey = (columns: ReadonlyArray<Status>): Key => ({
	expr: `CASE issues.status ${columns.map((status, at) => `WHEN '${status}' THEN ${at}`).join(" ")} ELSE ${columns.length} END`,
})

/** Where a page starts: after the row whose keys are `at`, in the keys' own directions. */
const afterKeys = (keys: ReadonlyArray<Key>) =>
	`(${keys
		.map((key, index) =>
			[
				...keys.slice(0, index).map((before) => `${before.expr} = ?`),
				`${key.expr} ${key.desc === true ? "<" : ">"} ?`,
			].join(" AND "),
		)
		.join(") OR (")})`
/** The binds `afterKeys` asks for: each key's value, with every key before it again. */
const afterBinds = (at: ReadonlyArray<string | number>) =>
	at.flatMap((_, index) => [...at.slice(0, index), at[index] ?? 0])

const CursorKeys = Schema.fromJsonString(Schema.Array(Schema.Union([Schema.String, Schema.Finite])))
const readCursor = Schema.decodeUnknownOption(CursorKeys)
/**
 * A page's cursor, read back: the last row's keys. One from before groups ("status:priority:
 * number") still reads for the order it was made in.
 */
const cursorAt = (
	cursor: string,
	order: IssueOrder | undefined,
	length: number,
): ReadonlyArray<string | number> => {
	const read = readCursor(cursor)
	if (read._tag === "Some" && read.value.length === length) {
		return read.value
	}
	const parts = cursor.split(":")
	const old = parts.map(Number)
	const width = order === "board" ? 3 : order === "priority" ? 2 : 1
	if (
		width !== length ||
		parts.length !== 3 ||
		!parts.every((part) => /^-?\d+$/u.test(part)) ||
		!old.every(Number.isSafeInteger)
	) {
		throw refusal("BadInput", "That is not where a page of this list starts.")
	}
	return old.slice(-width)
}
const Placed = Schema.Struct({
	number: Schema.Int,
	title: Schema.String,
	place: Schema.Int,
	total: Schema.Int,
})
const LISTED = `issues.id, number, issues.title, issues.status, issues.priority, assignee, project, original, parent, delegate, issues.due, issues.estimate, ${MILESTONE_NOW} AS milestone, ${CYCLE_NOW} AS cycle, issues.labels, issues.sla_by AS slaBy, issues.archived, issues.created_at AS createdAt, issues.updated_at AS updatedAt`

/** The issue number a search names outright: "KIR-12" or "12". */
export const numberIn = (text: string): number | undefined => {
	const match = /^[a-z]{0,5}-?(\d{1,9})$/iu.exec(text.trim())
	return match?.[1] === undefined ? undefined : Number(match[1])
}

/** The letters a key starts with: "KIR" of "KIR-12"; none of a bare number. */
export const lettersOf = (text: string): string | undefined =>
	/^([a-z]{1,5})-?\d/iu.exec(text.trim())?.[1]

/**
 * Whether a key or a bare number names an issue here: a bare number does, and so does a key whose
 * letters `has` says are a prefix the workspace has (its own, or one it had).
 */
export const namesAnIssue = (text: string, has: (letters: string) => boolean): boolean => {
	if (numberIn(text) === undefined) {
		return false
	}
	const letters = lettersOf(text)
	return letters === undefined || has(letters)
}

/** `namesAnIssue` for a client, which knows only the prefix now: the workspace's own key. */
export const namesAnIssueHere = (text: string, prefix: string): boolean =>
	namesAnIssue(text, (letters) => letters.toUpperCase() === prefix.toUpperCase())

/**
 * The issue a search's bare number or a key of this workspace names, among those the filter
 * leaves, read by itself; none when the words name none.
 */
export const namedIssue = (
	issues: {
		readonly list: (filter: IssueFilter, page: { readonly take: number }) => Page<IssueListed>
	},
	text: string,
	filter: IssueFilter,
	has: (letters: string) => boolean,
): IssueListed | undefined => {
	const number = numberIn(text)
	return number === undefined || !namesAnIssue(text, has)
		? undefined
		: issues.list({ ...filter, numbers: [number] }, { take: 1 }).entries[0]
}

/** The punctuation a sentence puts at a word's ends, left off what a search looks for: a % or # stays. */
const SENTENCE_ENDS =
	/^[\p{Ps}\p{Pe}\p{Pi}\p{Pf}"'`.,;:!?]+|(?<![\p{Ps}\p{Pe}\p{Pi}\p{Pf}"'`.,;:!?])[\p{Ps}\p{Pe}\p{Pi}\p{Pf}"'`.,;:!?]+$/gu

/**
 * What a search looks for, as people type or paste it: a phrase in quotes is looked for whole; a
 * word loses what a sentence puts at its ends, and one joined by a hyphen or an apostrophe is looked for
 * by its parts, a lone letter left over dropped ("Copy's" is Copy). Words of punctuation alone are
 * looked for as typed, as nothing else is left of them.
 */
const searchTerms = (text: string): ReadonlyArray<string> => {
	// a NUL ends a string to the index, so it parts words as a space does
	const spaced = text.replaceAll("\0", " ")
	const terms = Array.from(spaced.matchAll(/"([^"]*)"|(\S+)/gu)).flatMap(([, phrase, word]) => {
		if (phrase !== undefined) {
			const whole = phrase.trim().replaceAll(/\s+/gu, " ")
			return whole === "" ? [] : [whole]
		}
		// a key (OPS-3) is one term: split, its prefix alone would find every issue that says it
		if (/^[A-Za-z]{1,5}-\d+$/u.test(word ?? "")) {
			return [word ?? ""]
		}
		const pieces = (word ?? "")
			.replaceAll(SENTENCE_ENDS, "")
			.split(/[-'\u2018\u2019\u2010\u2011\u2013]+/u)
			.filter((piece) => piece !== "")
		return pieces.length > 1 ? pieces.filter((piece) => piece.length > 1) : pieces
	})
	return terms.length > 0
		? terms
		: spaced
				.trim()
				.split(/\s+/u)
				.filter((word) => word !== "")
}

/** Letters as the word indexes are asked for them, side by side as they are written: three at least. */
export const phraseOf = (letters: string): string => `"${letters.replaceAll('"', '""')}"`

/**
 * How many letters of one word, and how many words, are looked for. The index looks at each letter from
 * every place a text could hold the word, so a word of a thousand, in a text of the same letter, would
 * take seconds.
 */
const TERM_MOST = 100
const TERMS_MOST = 200

/** What is looked for, each once, and no half of a character where a long word is cut. */
const termsAsked = (text: string): ReadonlyArray<string> =>
	[
		...new Set(searchTerms(text).map((term) => term.slice(0, TERM_MOST).replace(/\p{Cs}$/u, ""))),
	].slice(0, TERMS_MOST)

/** The words of a search, as SQL over a words table and the text it indexes. */
export const containing = (text: string, words: string, title: string, rowid: string) => {
	const where: Array<string> = []
	const binds: Array<Bind> = []
	const parts = termsAsked(text)
	const long = parts.filter((word) => word.length >= 3)
	if (long.length > 0) {
		where.push(`${rowid} IN (SELECT rowid FROM ${words} WHERE ${words} MATCH ?)`)
		binds.push(long.map(phraseOf).join(" AND "))
	}
	// The index holds runs of three letters: a shorter word is looked for in the title itself. The
	// words are bound as one value, none left out: a deployed board binds at most 100 values in one
	// statement, and 200 letters hold 100 short words.
	const short = parts.filter((word) => word.length < 3)
	if (short.length > 0) {
		where.push(
			`NOT EXISTS (SELECT 1 FROM json_each(?) AS short WHERE ${title} NOT LIKE short.value ESCAPE '\\')`,
		)
		binds.push(
			JSON.stringify(
				short.map((word) => `%${word.replaceAll(/[\\%_]/gu, (char) => `\\${char}`)}%`),
			),
		)
	}
	return { where, binds }
}

/** `column` holds none of `values`; a null among them is "has one". Binds what it asks. */
const notAmong = (
	column: string,
	values: ReadonlyArray<string | null>,
	binds: Array<Bind>,
): string => {
	const real = values.filter((value): value is string => value !== null)
	const none = values.includes(null)
	if (real.length > 0) {
		binds.push(JSON.stringify(real))
	}
	const outside = `${column} NOT IN (SELECT value FROM json_each(?))`
	return none
		? real.length > 0
			? `(${column} IS NOT NULL AND ${outside})`
			: `${column} IS NOT NULL`
		: `(${column} IS NULL OR ${outside})`
}

const whereOf = (filter: IssueFilter, has: (letters: string) => boolean) => {
	const where: Array<string> = []
	const binds: Array<Bind> = []
	if (filter.archived !== true) {
		where.push("issues.archived = 0")
	}
	if (filter.numbers !== undefined) {
		where.push("issues.number IN (SELECT value FROM json_each(?))")
		binds.push(JSON.stringify(filter.numbers))
	}
	if (filter.statuses !== undefined) {
		where.push("issues.status IN (SELECT value FROM json_each(?))")
		binds.push(JSON.stringify(filter.statuses))
	}
	if (filter.priorities !== undefined) {
		where.push("issues.priority IN (SELECT value FROM json_each(?))")
		binds.push(JSON.stringify(filter.priorities))
	}
	for (const field of ["project", "assignee", "delegate", "parent"] as const) {
		const value = filter[field]
		if (value === null) {
			where.push(`${field} IS NULL`)
		} else if (value !== undefined) {
			where.push(`${field} = ?`)
			binds.push(value)
		}
	}
	for (const field of ["milestone", "cycle"] as const) {
		const value = filter[field]
		if (value === null) {
			where.push(`${READ_NOW[field]} IS NULL`)
		} else if (value !== undefined) {
			where.push(`${READ_NOW[field]} = ?`)
			binds.push(value)
		}
	}
	if (filter.labels !== undefined && filter.labels.length > 0) {
		where.push(
			"EXISTS (SELECT 1 FROM json_each(issues.labels) WHERE value IN (SELECT value FROM json_each(?)))",
		)
		binds.push(JSON.stringify(filter.labels))
	}
	if (filter.projectMember !== undefined) {
		// the stored list is emails with a space between each: a whole one, not a part of another
		where.push(
			"issues.project IN (SELECT id FROM projects WHERE instr(' ' || COALESCE(members, '') || ' ', ' ' || ? || ' ') > 0)",
		)
		binds.push(filter.projectMember)
	}
	if (filter.createdBy !== undefined) {
		where.push(`EXISTS (SELECT 1 FROM changes AS c
			WHERE c.type = 'issue' AND c.record = issues.id AND c.field = 'created' AND (c.by = ? OR c.on_behalf = ?))`)
		binds.push(filter.createdBy, filter.createdBy)
	}
	if (filter.followedBy !== undefined) {
		where.push(`EXISTS (SELECT 1 FROM follows AS f
			WHERE f.subject_type = 'issue' AND f.subject = issues.id AND f.person = ? AND f.following = 1)`)
		binds.push(filter.followedBy)
	}
	if (filter.touchedBy !== undefined) {
		where.push(`(EXISTS (SELECT 1 FROM changes AS c
			WHERE c.type = 'issue' AND c.record = issues.id AND (c.by = ? OR c.on_behalf = ?))
			OR EXISTS (SELECT 1 FROM messages AS m
			WHERE m.home_type = 'issue' AND m.home = issues.id AND m.author = ?))`)
		binds.push(filter.touchedBy, filter.touchedBy, filter.touchedBy)
	}
	if (filter.outside !== undefined) {
		// the same test as Records.outsideAmong: a field whose latest change came from outside
		where.push(`${filter.outside ? "" : "NOT "}EXISTS (SELECT 1 FROM changes AS c
			WHERE c.type = 'issue' AND c.record = issues.id AND c.outside = 1 AND c.field != 'archived'
				AND c.seq = (SELECT MAX(seq) FROM changes
					WHERE type = c.type AND record = c.record AND field = c.field)
			UNION ALL SELECT 1 ${COPIED_STILL} AND c.type = 'issue' AND c.record = issues.id)`)
	}
	const out = filter.without
	if (out?.statuses !== undefined && out.statuses.length > 0) {
		where.push("issues.status NOT IN (SELECT value FROM json_each(?))")
		binds.push(JSON.stringify(out.statuses))
	}
	if (out?.priorities !== undefined && out.priorities.length > 0) {
		where.push("issues.priority NOT IN (SELECT value FROM json_each(?))")
		binds.push(JSON.stringify(out.priorities))
	}
	for (const [column, values] of [
		["issues.project", out?.projects],
		[MILESTONE_NOW, out?.milestones],
		[CYCLE_NOW, out?.cycles],
		["issues.assignee", out?.assignees],
		["issues.delegate", out?.delegates],
		["issues.parent", out?.parents],
	] as const) {
		if (values !== undefined && values.length > 0) {
			where.push(notAmong(column, values, binds))
		}
	}
	if (out?.labels !== undefined && out.labels.length > 0) {
		where.push(
			"NOT EXISTS (SELECT 1 FROM json_each(issues.labels) WHERE value IN (SELECT value FROM json_each(?)))",
		)
		binds.push(JSON.stringify(out.labels))
	}
	if (out?.creators !== undefined && out.creators.length > 0) {
		where.push(`NOT EXISTS (SELECT 1 FROM changes AS c
			WHERE c.type = 'issue' AND c.record = issues.id AND c.field = 'created'
				AND (c.by IN (SELECT value FROM json_each(?)) OR c.on_behalf IN (SELECT value FROM json_each(?))))`)
		binds.push(JSON.stringify(out.creators), JSON.stringify(out.creators))
	}
	if (filter.dueWithin !== undefined) {
		where.push("issues.due BETWEEN ? AND ?")
		binds.push(filter.dueWithin.from, filter.dueWithin.to)
	}
	const due = filter.due
	if (due !== undefined) {
		const parts: Array<string> = []
		if (due.none === true) {
			parts.push("issues.due IS NULL")
		}
		if (due.from !== undefined) {
			parts.push("issues.due >= ?")
			binds.push(due.from)
		}
		if (due.to !== undefined) {
			parts.push("issues.due <= ?")
			binds.push(due.to)
		}
		if (due.open === true) {
			parts.push("issues.status NOT IN ('done', 'canceled', 'duplicate')")
		}
		if (parts.length > 0) {
			// a missing due day is not inside any span: the test is never null, so "not" keeps it
			where.push(`${due.not === true ? "NOT " : ""}COALESCE(${allOf(parts)}, 0)`)
		}
	}
	for (const [column, span] of [
		["issues.created_at", filter.created],
		["issues.updated_at", filter.updated],
	] as const) {
		if (span?.from === undefined && span?.to === undefined) {
			continue
		}
		const parts: Array<string> = []
		if (span.from !== undefined) {
			parts.push(`${column} >= ?`)
			binds.push(span.from)
		}
		if (span.to !== undefined) {
			parts.push(`${column} <= ?`)
			binds.push(span.to)
		}
		where.push(`${span.not === true ? "NOT " : ""}(${allOf(parts)})`)
	}
	const typed = filter.title?.text.split(/\s+/u).filter((word) => word !== "") ?? []
	if (filter.title !== undefined && typed.length > 0) {
		// Each word is looked for as itself, in any case, and all are bound as one value: a deployed
		// board refuses a LIKE pattern past 50 bytes and more than 100 binds, and 200 letters pass both.
		where.push(
			`${filter.title.not === true ? "" : "NOT "}EXISTS (SELECT 1 FROM json_each(?) AS word WHERE instr(lower(issues.title), lower(word.value)) = 0)`,
		)
		binds.push(JSON.stringify(typed))
	}
	const text = filter.text ?? ""
	// what holds the words: an issue's title and description
	const found = containing(
		text,
		"issue_words",
		"(issues.title || ' ' || issues.description)",
		"number",
	)
	const number = numberIn(text)
	if (number !== undefined) {
		// a number or a key names an issue, and the words still find what holds them: "Q3", a
		// build number, a status code or a year are words as often as they are keys
		const key = text.trim().toUpperCase()
		const letters = /^([A-Z]{1,5})-?\d/u.exec(key)?.[1]
		const named =
			letters === undefined || has(letters)
				? // a bare number, or this workspace's own key: the issue with that number here
					{ where: "number = ?", binds: [number] }
				: // a key an issue had where it was imported from (ENG-12) names that issue; with no
					// such issue, the number here
					{
						where:
							"(old_key = ? OR (number = ? AND NOT EXISTS (SELECT 1 FROM issues AS t WHERE t.old_key = ?)))",
						binds: [key, number, key],
					}
		where.push(
			`(${[named.where, ...(found.where.length > 0 ? [`(${allOf(found.where)})`] : [])].join(" OR ")})`,
		)
		binds.push(...named.binds, ...found.binds)
	} else {
		where.push(...found.where)
		binds.push(...found.binds)
	}
	return { where, binds }
}

/** How deep sub-issues go: an issue and four levels below it. */
const LEVELS = 5

const Level = Schema.Struct({ id: Schema.String, level: Schema.Int })
/** The issue and every issue above it, nearest first, with how far up each is. */
const above = (sql: Sql, id: string) =>
	rows(
		sql,
		Level,
		`WITH RECURSIVE up (id, parent, level) AS (
			SELECT id, parent, 0 FROM issues WHERE id = ?
			UNION ALL SELECT issues.id, issues.parent, up.level + 1 FROM issues JOIN up ON issues.id = up.parent
		) SELECT id, level FROM up ORDER BY level`,
		id,
	)
/** The ids of an issue (bound to ?) and every issue below it, for `id IN (...)`. */
const BELOW = `WITH RECURSIVE down (id) AS (
	SELECT id FROM issues WHERE id = ?
	UNION ALL SELECT issues.id FROM issues JOIN down ON issues.parent = down.id
) SELECT id FROM down`

/** The issue and every issue below it, with how far down each is. */
const below = (sql: Sql, id: string) =>
	rows(
		sql,
		Level,
		`WITH RECURSIVE down (id, level) AS (
			SELECT id, 0 FROM issues WHERE id = ?
			UNION ALL SELECT issues.id, down.level + 1 FROM issues JOIN down ON issues.parent = down.id
		) SELECT id, level FROM down`,
		id,
	)
/** An issue's key, as people read it: KIR-12. */
const keyOf = (sql: Sql, number: number) => `${prefixHere(sql)}-${number}`

const TopRow = Schema.Struct({ number: Schema.Int, project: Schema.NullOr(Schema.String) })
const topOf = (sql: Sql, id: string) => {
	const top = above(sql, id).at(-1)?.id ?? id
	return rows(sql, TopRow, "SELECT number, project FROM issues WHERE id = ?", top)[0]
}

/**
 * Whether `child` (and what is below it) may go under `parent`: the parent is
 * here and not archived, isn't the child or below it, and the levels fit.
 */
const checkParent = (sql: Sql, child: string | null, parent: string) => {
	openIssue(sql, parent, "There is no issue like that to put this under.")
	const inside = child === null ? [] : below(sql, child)
	if (inside.some((issue) => issue.id === parent)) {
		throw refusal("BadInput", "An issue can't go inside itself or its own sub-issues.")
	}
	const depth = above(sql, parent).length + 1 + Math.max(0, ...inside.map((issue) => issue.level))
	if (depth > LEVELS) {
		throw refusal("BadInput", `Sub-issues go ${LEVELS} levels deep at most.`)
	}
}

/** The project an issue under `parent` shows: its top issue's. */
const projectUnder = (sql: Sql, parent: string) => topOf(sql, parent)?.project ?? null

/** Why an issue can't be given the duplicate status alone: the words for a status change, an undo and an import. */
export const DUPLICATE_NEEDS_ORIGINAL =
	"A duplicate needs the issue it duplicates, and this has none: mark it a duplicate of an issue instead."

const OriginalRow = Schema.Struct({ original: Schema.NullOr(Schema.String) })

export const issueType = (sql: Sql): RecordType => ({
	name: "issue",
	table: "issues",
	fields: { ...IssueFields, labels: LabelIds },
	check: (field, value, back = false) => {
		// a duplicate always names its original: the status comes with marking one, never alone
		if (field === "status" && value === "duplicate") {
			throw refusal("BadInput", DUPLICATE_NEEDS_ORIGINAL)
		}
		if (value === null) {
			return
		}
		if (typeof value !== "string") {
			return
		}
		if (field === "project") {
			openProject(sql, value, "There is no project like that to put this in.", back)
		}
		if (
			field === "assignee" &&
			!any(sql, "SELECT 1 FROM people WHERE email = ? AND state = 'active'", value)
		) {
			throw refusal("NotFound", "Nobody here has that email.")
		}
		// clearing a delegate always works; naming one needs a bot that is connected now
		if (
			field === "delegate" &&
			!any(sql, "SELECT 1 FROM bots WHERE id = ? AND connected = 1", value)
		) {
			throw refusal("NotFound", "No connected bot by that name.")
		}
	},
	checkChange: (issue, field, to, back = false) => {
		const id = String(issue["id"])
		// a label put on is one the workspace has, live; one archived since may stay where it was, and
		// an undo that puts one back may bring it back archived, as it may a project
		if (field === "labels" && typeof to === "string" && !back) {
			const had = labelIdsOf(String(issue["labels"] ?? "[]"))
			const added = labelIdsOf(to).filter((label) => !had.includes(label))
			if (
				added.some(
					(label) => !any(sql, "SELECT 1 FROM labels WHERE id = ? AND archived = 0", label),
				)
			) {
				throw refusal("NotFound", "There's no label like that to put on it.")
			}
		}
		if (field === "status" && issue["original"] !== null) {
			throw refusal("IsDuplicate")
		}
		if (field === "project" && issue["parent"] !== null) {
			const top = topOf(sql, id)
			throw refusal(
				"NotAllowedHere",
				`A sub-issue shows its top issue's project. Change the project of ${top === undefined ? "its top issue" : keyOf(sql, top.number)}.`,
			)
		}
		if (field === "parent" && to !== null) {
			checkParent(sql, id, String(to))
		}
		if (field === "archived" && to === false && issue["archived_with"] !== null) {
			throw refusal("Archived", "The issue above this one is archived. Restore that one.")
		}
		if (field !== "original") {
			return
		}
		if (to === null) {
			// unmarking: the original must be there to come back from
			if (
				any(sql, "SELECT 1 FROM issues WHERE id = ? AND archived = 1", String(issue["original"]))
			) {
				throw refusal("Archived", "The issue this duplicates is archived. Restore it first.")
			}
			return
		}
		if (to === id) {
			throw refusal("BadInput", "An issue can't be a duplicate of itself.")
		}
		// an undo that puts an original back may bring it back archived, as it may a label or a project
		openIssue(sql, String(to), "There is no issue like that to be a duplicate of.", back)
		const [original] = rows(
			sql,
			OriginalRow,
			"SELECT original FROM issues WHERE id = ?",
			String(to),
		)
		if (original === undefined) {
			throw refusal("NotFound", "There is no issue like that to be a duplicate of.")
		}
		if (original.original !== null) {
			throw refusal(
				"BadInput",
				"That issue is a duplicate itself. Mark this one a duplicate of its original.",
			)
		}
		if (any(sql, "SELECT 1 FROM issues WHERE original = ?", id)) {
			throw refusal("IsOriginal")
		}
	},
	follow: (issue, field, to) => {
		const id = String(issue["id"])
		if (field === "parent" && to !== null) {
			// it and what's below it show their new top's project; moved to the top, it keeps the one it showed
			sql.run(
				`UPDATE issues SET project = ? WHERE id IN (${BELOW})`,
				projectUnder(sql, String(to)),
				id,
			)
			return
		}
		if (field === "project") {
			sql.run(
				`UPDATE issues SET project = ? WHERE id IN (${BELOW}) AND id != ?`,
				to === null ? null : String(to),
				id,
				id,
			)
			return
		}
		if (field === "archived") {
			sql.run(
				to === true
					? `UPDATE issues SET archived = 1, archived_with = ? WHERE archived = 0 AND id IN (${BELOW}) AND id != ?`
					: `UPDATE issues SET archived = 0, archived_with = NULL WHERE archived_with = ? AND id IN (${BELOW})`,
				id,
				id,
				...(to === true ? [id] : []),
			)
			return
		}
		if (field !== "original") {
			return
		}
		if (to === null) {
			// only a duplicate has a status to give back: unmarking one that is not leaves it as it is
			if (issue["original"] !== null) {
				sql.run(
					"UPDATE issues SET status = COALESCE(status_before, 'backlog'), status_before = NULL WHERE id = ?",
					String(issue["id"]),
				)
			}
		} else if (issue["original"] === null) {
			sql.run(
				"UPDATE issues SET status_before = status, status = 'duplicate' WHERE id = ?",
				String(issue["id"]),
			)
		}
	},
	heldBy: (id) => {
		const keys = (where: string) =>
			rows(sql, NumberRow, `SELECT number FROM issues WHERE ${where} = ? ORDER BY number`, id).map(
				(row) => keyOf(sql, row.number),
			)
		const said = [
			saidAs(keys("parent"), "a sub-issue", "its sub-issues"),
			saidAs(keys("original"), "a duplicate", "its duplicates"),
		].filter((part) => part !== undefined)
		return said.length === 0 ? undefined : `${said.join(", and ")}: move or delete them first.`
	},
})

const NumberRow = Schema.Struct({ number: Schema.Int })

/** Issues named by key as what they are to another: "KIR-42 is a sub-issue of it", "KIR-42 and KIR-43 are its sub-issues". */
const saidAs = (keys: ReadonlyArray<string>, one: string, many: string) =>
	keys.length === 0
		? undefined
		: keys.length === 1
			? `${keys[0]} is ${one} of it`
			: `${keys.slice(0, -1).join(", ")} and ${keys.at(-1)} are ${many}`

/**
 * The counter an issue's number comes from, kept on the issue beside its number. Today the
 * workspace has one. A team's own counter is a new key later, with nothing stored changed;
 * `number` is unique across the workspace until then, and that entry makes it unique per key.
 */
export const ISSUE_COUNTER = "issue"

const LastRow = Schema.Struct({ last: Schema.Int })

/**
 * The next number of a counter, in one statement: one past both its last and the highest number
 * stored under it. So a key taken for the first time goes on from the issues already on it, and a
 * counter left behind (a number written without it) heals rather than hands out a taken number.
 */
export const takeNumber = (sql: Sql, counter: string): number =>
	rows(
		sql,
		LastRow,
		`INSERT INTO counters (name, last)
		VALUES (?, COALESCE((SELECT MAX(number) FROM issues WHERE counter = ?), 0) + 1)
		ON CONFLICT (name) DO UPDATE SET last = MAX(last + 1, excluded.last)
		RETURNING last`,
		counter,
		counter,
	)[0]?.last ?? 1

const IdPlaceRow = Schema.Struct({ id: Schema.String, place: Schema.NullOr(Schema.String) })
const DescribedRow = Schema.Struct({ ...IssueRef.fields, description: Schema.String })
const IdRow = Schema.Struct({ id: Schema.String })
const TotalRow = Schema.Struct({ total: Schema.Int })
const StatusTotalRow = Schema.Struct({ status: Schema.String, total: Schema.Int })

export const makeIssues = (sql: Sql, records: Records, carry: Carry) => {
	const type = issueType(sql)
	const read = (id: string): Issue | undefined => {
		const [row] = rows(
			sql,
			Row,
			`SELECT id, number, title, description, status, priority, assignee, project, original, parent, delegate, due, estimate, ${MILESTONE_NOW} AS milestone, ${CYCLE_NOW} AS cycle, labels, sla_by AS slaBy, archived, created_at AS createdAt, updated_at AS updatedAt FROM issues WHERE id = ?`,
			id,
		)
		return row === undefined ? undefined : { ...row, archived: row.archived === 1 }
	}
	const existing = (id: string): Issue => {
		const issue = read(id)
		if (issue === undefined) {
			throw refusal("NotFound")
		}
		return issue
	}
	const insert = (issue: NewIssue, number: number, at: number) => {
		const fields = {
			id: issue.id,
			title: issue.title,
			description: issue.description ?? "",
			status: issue.status ?? "backlog",
			priority: issue.priority ?? "none",
			assignee: issue.assignee ?? null,
			project: issue.project ?? null,
			parent: issue.parent ?? null,
			// only when it has some, so an issue filed without labels is written as before
			...((issue.labels ?? []).length === 0 ? {} : { labels: labelIdsText(issue.labels ?? []) }),
			// likewise only when it has one
			...(issue.due === undefined || issue.due === null ? {} : { due: issue.due }),
			// and its points, only when it has them
			...(issue.estimate === undefined || issue.estimate === null
				? {}
				: { estimate: issue.estimate }),
		}
		if (!Schema.is(NewIssue)(issue)) {
			throw refusal("BadInput")
		}
		if (fields.parent !== null) {
			if (fields.project !== null) {
				throw refusal(
					"NotAllowedHere",
					"A sub-issue shows its top issue's project: leave the project out.",
				)
			}
			checkParent(sql, null, fields.parent)
			fields.project = projectUnder(sql, fields.parent)
		}
		type.check?.("status", fields.status)
		type.check?.("project", fields.project)
		type.check?.("assignee", fields.assignee)
		if (
			labelIdsOf(fields.labels ?? "[]").some(
				(label) => !any(sql, "SELECT 1 FROM labels WHERE id = ? AND archived = 0", label),
			)
		) {
			throw refusal("NotFound", "There's no label like that to put on it.")
		}
		if (read(issue.id) !== undefined) {
			throw refusal("IdTaken")
		}
		sql.run(
			`INSERT INTO issues (id, counter, number, title, description, status, priority, assignee, project, parent, labels, due, estimate, created_at, updated_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
			fields.id,
			ISSUE_COUNTER,
			number,
			fields.title,
			fields.description,
			fields.status,
			fields.priority,
			fields.assignee,
			fields.project,
			fields.parent,
			fields.labels ?? "[]",
			fields.due ?? null,
			fields.estimate ?? null,
			at,
			at,
		)
		return fields
	}
	const nextNumber = (): number => takeNumber(sql, ISSUE_COUNTER)

	/**
	 * Puts a sub-issue before another of the same parent (null: last), in the parents' own order:
	 * `sub_place`, which no other list reads. Where one of the children has none yet, all take one,
	 * in the order they stand. Only the moved one's place is written otherwise.
	 */
	const reorderUnder = (id: string, before: string | null, under: string): Issue => {
		existing(under)
		const among = (child: string) => existing(child).parent === under
		if (!among(id) || (before !== null && !among(before))) {
			throw refusal("BadInput", "A sub-issue is put among the sub-issues of its own issue.")
		}
		if (before === id) {
			return existing(id)
		}
		sql.atomically(() => {
			const stand = () =>
				rows(
					sql,
					IdPlaceRow,
					"SELECT id, sub_place AS place FROM issues WHERE parent = ? AND archived = 0 ORDER BY (sub_place IS NULL), sub_place, number",
					under,
				)
			const first = stand()
			if (first.some((each) => each.place === null)) {
				// odd numbers in base 36, as wide as the last, as the shared order is first given
				const width = (2 * first.length + 1).toString(36).length
				first.forEach((each, index) =>
					sql.run(
						"UPDATE issues SET sub_place = ? WHERE id = ?",
						(2 * index + 1).toString(36).padStart(width, "0"),
						each.id,
					),
				)
			}
			const others = stand().filter((each) => each.id !== id)
			const at = before === null ? others.length : others.findIndex((each) => each.id === before)
			sql.run(
				"UPDATE issues SET sub_place = ? WHERE id = ?",
				placeBetween(others[at - 1]?.place ?? "", others[at]?.place ?? null),
				id,
			)
		})
		records.beat()
		return existing(id)
	}

	return {
		/**
		 * Files an issue with the next number, in the status asked for: everyone here, a
		 * person or their agent, may file and change anything. Imports don't file. `copied` names
		 * the fields whose words are another record's, from outside: see CopiedWords.ts.
		 */
		file: (issue: NewIssue, actor: Actor, key: string, copied: ReadonlyArray<string> = []): Issue =>
			existing(
				records.once(key, () => {
					const fields = insert(issue, nextNumber(), actor.at)
					records.created("issue", issue.id, fields, actor, key, copied)
					return issue.id
				}),
			),

		/**
		 * Puts an issue before another in the manual order everyone shares (null: last). It gets a
		 * place between its new neighbours'; where a neighbour has none yet, every issue takes one,
		 * spread evenly in the order they stand, first. Kept apart from history: it is one order, not a
		 * change anyone's activity is about, and the pulse moves so every screen reads again. With
		 * `under`, among that issue's sub-issues instead, in their own order, which All never sees.
		 */
		reorder: (id: string, before: string | null, under?: string): Issue => {
			existing(id)
			if (under !== undefined) {
				return reorderUnder(id, before, under)
			}
			if (before !== null) {
				existing(before)
			}
			if (before === id) {
				return existing(id)
			}
			sql.atomically(() => {
				const stand = () =>
					rows(
						sql,
						IdPlaceRow,
						"SELECT id, place FROM issues WHERE id != ? ORDER BY (place IS NOT NULL), COALESCE(place, ''), number DESC",
						id,
					)
				const first = stand()
				const spot = (list: typeof first) =>
					before === null ? list.length : list.findIndex((each) => each.id === before)
				if (spot(first) < 0) {
					throw refusal("NotFound")
				}
				const at = spot(first)
				if (first[at - 1]?.place === null || first[at]?.place === null) {
					// odd numbers in base 36, as wide as the last: none ends in the lowest digit, and between
					// any two there is room for one more
					const width = (2 * first.length + 1).toString(36).length
					first.forEach((each, index) =>
						sql.run(
							"UPDATE issues SET place = ? WHERE id = ?",
							(2 * index + 1).toString(36).padStart(width, "0"),
							each.id,
						),
					)
				}
				const list = stand()
				const here = spot(list)
				sql.run(
					"UPDATE issues SET place = ? WHERE id = ?",
					placeBetween(list[here - 1]?.place ?? "", list[here]?.place ?? null),
					id,
				)
			})
			records.beat()
			return existing(id)
		},

		/**
		 * Files a copy of an issue: its title, description, labels, project and priority, as a new
		 * issue with the next number and the usual status. Words of the first that came from outside
		 * stay marked in the copy, as in an issue that repeats (Repeats.ts), until they are changed.
		 * Its comments, assignee, due day and place in a parent are not copied. Sent again with the
		 * same key, it copies nothing twice.
		 */
		copy: (from: string, id: string, actor: Actor, key: string): Issue =>
			existing(
				records.once(key, () => {
					const source = existing(from)
					const fields = insert(
						{
							id,
							title: source.title,
							description: carry(source.description, "issue", id, actor).renamed(
								source.description,
							),
							priority: source.priority,
							project: source.project,
							labels: [...source.labels],
						},
						nextNumber(),
						actor.at,
					)
					records.created(
						"issue",
						id,
						fields,
						actor,
						key,
						wordsFromOutside(sql, "issue", from, ["title", "description"]),
					)
					return id
				}),
			),

		/**
		 * Brings in an issue with the number it had. One already here (the same
		 * id) is left as it is, so importing twice adds nothing. A number
		 * someone else holds is refused, and costs the other rows nothing.
		 */
		import: (issue: ImportedIssue, actor: Actor, key: string) => {
			const { number, oldKey, filedAt, ...rest } = issue
			if (read(issue.id) !== undefined) {
				return { issue: existing(issue.id), added: false }
			}
			return sql.atomically(() => {
				if (number !== undefined && any(sql, "SELECT 1 FROM issues WHERE number = ?", number)) {
					throw refusal("IdTaken", `Another issue already has the number ${number}.`)
				}
				const fields = insert(rest, number ?? nextNumber(), filedAt)
				if (number !== undefined) {
					sql.run(
						"INSERT INTO counters (name, last) VALUES (?, ?) ON CONFLICT (name) DO UPDATE SET last = MAX(last, excluded.last)",
						ISSUE_COUNTER,
						number,
					)
				}
				if (oldKey !== undefined) {
					sql.run("UPDATE issues SET old_key = ? WHERE id = ?", oldKey.toUpperCase(), issue.id)
				}
				records.created("issue", issue.id, fields, { ...actor, at: filedAt }, key)
				return { issue: existing(issue.id), added: true }
			})
		},

		/** Changes one field; see `Records.edit`. */
		edit: (
			id: string,
			field: typeof IssueField.Type,
			was: Value,
			to: Value,
			actor: Actor,
			key: string,
		): Issue =>
			existing(
				records.once(key, () => {
					// a milestone is of the issue's own project, and live, and a cycle is live; the column one
					// left behind (archived, or of a project the issue has left) is cleared first, so what the screen
					// showed as none is what it is told is there. The clear is a change of its own, taken
					// along: undoing it gives back the one the move or the archive left
					if (field === "milestone" || field === "cycle") {
						const [left] = rows(
							sql,
							LeftIn,
							`SELECT ${field} AS held FROM issues WHERE id = ? AND ${field} IS NOT NULL AND ${READ_NOW[field]} IS NULL`,
							id,
						)
						if (left !== undefined) {
							records.edit(
								"issue",
								id,
								field,
								left.held,
								null,
								actor,
								`${key}${TAKEN_ALONG}${field}`,
							)
						}
						if (to !== null && !any(sql, MAY_HOLD[field].sql, String(to), id)) {
							throw refusal("NotFound", MAY_HOLD[field].why)
						}
					}
					// Delegating an issue nobody is assigned: whoever delegates takes it on, as a
					// change of its own first, so undoing the delegation leaves them responsible.
					if (field === "delegate" && to !== null && existing(id).assignee === null) {
						records.edit("issue", id, "assignee", null, personFor(actor), actor, `${key}:assignee`)
					}
					// A sub-issue shows its top issue's project: one put under an issue of another project
					// moves there, as a change of its own first, so history says so and undo puts it back.
					// (An archived project takes no issue in by itself: `follow` shows it, with no line.)
					const before = existing(id)
					if (field === "parent" && typeof to === "string" && before.parent === null) {
						checkParent(sql, id, to)
						const project = projectUnder(sql, to)
						if (
							project !== before.project &&
							(project === null ||
								any(sql, "SELECT 1 FROM projects WHERE id = ? AND archived = 0", project))
						) {
							records.edit(
								"issue",
								id,
								"project",
								before.project,
								project,
								actor,
								`${key}${TAKEN_ALONG}parent`,
							)
						}
					}
					records.edit("issue", id, field, was, to, actor, key)
					// under another issue it stands last, not where it stood among the first one's
					if (field === "parent") {
						sql.run("UPDATE issues SET sub_place = NULL WHERE id = ?", id)
					}
					return id
				}),
			),

		/**
		 * Erases an archived issue for good: its row, its words in search, what
		 * its history lines held, and its thread. Only a person may. Refused as
		 * HasChildren while sub-issues or duplicates still point at it.
		 */
		purge: (id: string, actor: Actor, key: string): void => {
			personOnly("PurgeIssue", actor)
			records.once(key, () => {
				records.purge("issue", id, actor, key)
				return id
			})
		},

		get: (id: string) => read(id),
		/**
		 * The issue's own sub-issues in the order they were put in, else filed: archived ones left out,
		 * but for those archived with it or with the issue it went with, which it still lists.
		 */
		subIssuesOf: (id: string): ReadonlyArray<SubIssue> =>
			rows(
				sql,
				SubIssue,
				`SELECT issues.id, issues.number, issues.title, issues.status, issues.priority,
					(SELECT name FROM people WHERE people.email = issues.assignee) AS assigneeName
				FROM issues WHERE parent = ?
					AND (archived = 0 OR archived_with IN (?, (SELECT archived_with FROM issues WHERE id = ?)))
				ORDER BY (sub_place IS NULL), sub_place, number`,
				id,
				id,
				id,
			),
		/** How many issues below this one were archived with it, and come back with it. */
		archivedWith: (id: string): number =>
			rows(sql, TotalRow, "SELECT COUNT(*) AS total FROM issues WHERE archived_with = ?", id)[0]
				?.total ?? 0,
		/**
		 * The issues whose description links to this app's page at `path` ("/doc/x"), in the order
		 * they were filed: archived ones left out.
		 */
		linkingTo: (path: string): ReadonlyArray<IssueRef> =>
			rows(
				sql,
				DescribedRow,
				`SELECT id, number, title, description FROM issues
				WHERE number IN (SELECT rowid FROM issue_words WHERE issue_words MATCH ?)
					AND +archived = 0 AND instr(description, ?) > 0 ORDER BY number LIMIT 200`,
				phraseOf(path),
				path,
			).flatMap(({ description, ...issue }) => (namesPath(description, path) ? [issue] : [])),
		/** The issues marked duplicates of this one, oldest first. */
		duplicatesOf: (id: string): ReadonlyArray<IssueRef> =>
			rows(
				sql,
				IssueRef,
				"SELECT id, number, title FROM issues WHERE original = ? ORDER BY number",
				id,
			),
		byNumber: (number: number): Issue | undefined => {
			const [row] = rows(sql, IdRow, "SELECT id FROM issues WHERE number = ?", number)
			return row === undefined ? undefined : read(row.id)
		},

		/**
		 * A page of issues: newest first, oldest first (triage), by priority, or in the board's
		 * order; and when grouped, each group's issues together, the groups in order.
		 */
		list: (
			filter: IssueFilter,
			page: {
				readonly order?: IssueOrder
				readonly group?: IssueGroup
				readonly after?: string
				readonly namedFirst?: boolean
				readonly take: number
			},
		): Page<IssueListed> => {
			const has = (letters: string) => isAPrefix(sql, letters)
			const { where, binds } = whereOf(filter, has)
			const text = filter.text ?? ""
			const named = page.namedFirst === true && namesAnIssue(text, has) ? numberIn(text) : undefined
			const keys: ReadonlyArray<Key> =
				named === undefined
					? keysOf(page)
					: [{ expr: `(issues.number = ${named})`, desc: true }, ...keysOf(page)]
			if (filter.archived !== true && where.length === 1 && keys.length === 1) {
				// all that are not archived, by number: read in that order up to the page's end, which the
				// database does only when it is not offered the index of all that are not archived to sort
				where[0] = "+issues.archived = 0"
			}
			if (page.after !== undefined) {
				where.push(afterKeys(keys))
				binds.push(...afterBinds(cursorAt(page.after, page.order, keys.length)))
			}
			const found = rows(
				sql,
				Ranked,
				`SELECT ${LISTED}, status_rank AS statusRank, priority_rank AS priorityRank, projects.title AS projectTitle,
					json_array(${keys.map((key) => key.expr).join(", ")}) AS cursorKeys
				FROM issues LEFT JOIN projects ON projects.id = issues.project
				${whereAll(where)}
				ORDER BY ${orderedBy(keys)} LIMIT ?`,
				...binds,
				page.take + 1,
			)
			const held = found.slice(0, page.take)
			const last = held.at(-1)
			// the page's own sub-issue counts, one look-up by parent for the whole page
			const progress = new Map(
				rows(
					sql,
					Progress,
					`SELECT parent, COUNT(*) AS total, COALESCE(SUM(status = 'done'), 0) AS done FROM issues
					WHERE parent IN (SELECT value FROM json_each(?)) AND +archived = 0 GROUP BY parent`,
					JSON.stringify(held.map((row) => row.id)),
				).map((row) => [row.parent, row]),
			)
			// and its parents' numbers, one look-up for the page: a row apart from its parent says whose it is
			const parents = new Map(
				rows(
					sql,
					Schema.Struct({ id: Schema.String, number: Schema.Int }),
					"SELECT id, number FROM issues WHERE id IN (SELECT value FROM json_each(?))",
					JSON.stringify(held.flatMap((row) => (row.parent === null ? [] : [row.parent]))),
				).map((row) => [row.id, row.number]),
			)
			return {
				entries: held.map(
					({ statusRank: _s, priorityRank: _p, cursorKeys: _c, archived, ...row }) => ({
						...row,
						archived: archived === 1,
						subIssues: progress.get(row.id)?.total ?? 0,
						subIssuesDone: progress.get(row.id)?.done ?? 0,
						parentNumber: row.parent === null ? null : (parents.get(row.parent) ?? null),
					}),
				),
				cursor: found.length > page.take && last !== undefined ? last.cursorKeys : null,
			}
		},

		/**
		 * Where an issue stands in a list, in the order `list` pages it or a board's columns show it,
		 * with how many the list holds and the issues around it.
		 */
		place: (number: number, filter: IssueFilter, read: PlaceRead): PlaceInList => {
			const { where, binds } = whereOf(filter, (letters) => isAPrefix(sql, letters))
			const keys =
				read.columns === undefined || read.columns.length === 0
					? keysOf(read)
					: [columnKey(read.columns), ...ORDER_KEYS[read.order ?? "board"]]
			const narrowed = whereAll(where)
			const near = rows(
				sql,
				Placed,
				`WITH listed AS (
					SELECT number, issues.title AS title, ROW_NUMBER() OVER (ORDER BY ${orderedBy(keys)}) AS place, COUNT(*) OVER () AS total
					FROM issues LEFT JOIN projects ON projects.id = issues.project ${narrowed}
				)
				SELECT listed.number, listed.title, listed.place, listed.total
				FROM listed JOIN (SELECT place FROM listed WHERE number = ?) AS here
				WHERE listed.place BETWEEN here.place - ${PLACE_REACH} AND here.place + ${PLACE_REACH}
				ORDER BY listed.place`,
				...binds,
				number,
			)
			const here = near.find((row) => row.number === number)
			// the list doesn't hold it: how many it does hold is still told
			const total = () =>
				rows(sql, TotalRow, `SELECT COUNT(*) AS total FROM issues ${narrowed}`, ...binds).at(0)
					?.total ?? 0
			return {
				place: here?.place ?? null,
				of: here?.total ?? total(),
				near: near.map((row) => ({ number: row.number, title: row.title })),
			}
		},

		/** How many issues a filter finds, by status. */
		counts: (filter: IssueFilter): Readonly<Record<string, number>> => {
			const { where, binds } = whereOf(filter, (letters) => isAPrefix(sql, letters))
			return Object.fromEntries(
				rows(
					sql,
					StatusTotalRow,
					`SELECT issues.status, COUNT(*) AS total FROM issues ${whereAll(where)} GROUP BY issues.status`,
					...binds,
				).map((row) => [row.status, row.total]),
			)
		},
	}
}
export type Issues = ReturnType<typeof makeIssues>
