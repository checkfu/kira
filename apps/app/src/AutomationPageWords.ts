import { actWords } from "@kira/board/ActCatalog"
import type {
	Automation,
	Cause,
	EventCondition,
	EventWhen,
	Step,
	Trigger,
} from "@kira/board/Automations"
import { changeWords, conditionWords, fieldAsked, namedWords } from "@kira/board/FieldWords"
import type { NameOf } from "@kira/board/FieldWords"
import { columnIn } from "@kira/board/RowEvents"
import type { ColumnWords } from "@kira/board/RowEvents"
import { an, conditionsOf } from "@kira/board/Automations"
import { EVENT_CATALOG, EVENT_RECORDS, eventNamed, EventOn } from "@kira/board/AutomationEvents"
import { Schema } from "effect"
import { waitWords } from "./AutomationWait.ts"
import { waitedWords, WAITING_EVENT } from "./AutomationWaited.ts"
import { dateCauseWords, dateWords } from "./AutomationDateForm.ts"
import { queueWords } from "./AutomationQueueForm.ts"
import { scheduleEnded } from "@kira/board/AutomationSchedule"
import { cronWords, listed } from "./ScheduleWords.ts"
import { plural } from "./Plural.ts"

// What an automation page says of its trigger, causes, steps and drafts: pure words, the page only
// places them.

/** Which change of a record starts it: "When an issue is filed", "When an issue's labels change". */
const whenWords = (
	on: EventOn,
	when: EventWhen | undefined,
	columns: ReadonlyArray<ColumnWords>,
): string => {
	const { noun, made } = EVENT_RECORDS[on]
	switch (when?.kind ?? "any") {
		case "created":
			return `When ${an(noun)} is ${made}`
		case "changed":
			return when?.kind === "changed" && when.field !== undefined
				? `When ${an(noun)}'s ${changeWords(on, when.field, columns)}`
				: `When ${an(noun)} changes`
		case "any":
			return `When ${an(noun)} is ${made} or changes`
		// every one a thing can have is named in the catalog, so this is one that never happens to it
		case "happens":
			return `When something happens to ${an(noun)}`
	}
}

/** An "any of these" group in words, after the conditions that all hold: "and one of: …, or …". */
const anyWords = (
	on: EventOn,
	group: ReadonlyArray<EventCondition> | undefined,
	nameBy: NameOf,
	columns: ReadonlyArray<ColumnWords>,
	after: boolean,
): string => {
	if (group === undefined || group.length === 0) {
		return ""
	}
	const each = group.map((condition) => conditionWords(on, condition, nameBy, columns))
	const said =
		each.length === 1 ? (each[0] ?? "") : `${each.slice(0, -1).join(", ")} or ${each.at(-1)}`
	return `${after ? ", and " : ", if "}${each.length === 1 ? "" : "one of: "}${said}`
}

/**
 * How a trigger reads, after "Starts:": which change starts it and every condition it holds, so
 * a person reads what it waits for. What it names is said by its name.
 */
export const triggerWords = (
	trigger: Trigger,
	nameBy: NameOf = () => undefined,
	/** a table's columns, for what a row's cells are called */
	columnsBy: (table: string) => ReadonlyArray<ColumnWords> = () => [],
): string => {
	const columns =
		trigger.kind === "event" || trigger.kind === "date"
			? conditionsOf(trigger).flatMap((condition) =>
					condition.field === "table_id" && "is" in condition
						? columnsBy(String(condition.is))
						: [],
				)
			: []
	switch (trigger.kind) {
		case "manual":
			return trigger.on === undefined
				? "Run by hand"
				: `Run by hand on ${an(EVENT_RECORDS[trigger.on].noun)}`
		case "schedule": {
			const when = `${cronWords(trigger.cron)} (${trigger.timezone})`
			if (trigger.through === undefined) {
				return when
			}
			const ended = scheduleEnded(trigger.through, trigger.timezone, new Date().getTime())
			return `${when}, ${ended ? "ended on" : "through"} ${trigger.through}`
		}
		case "event": {
			const conditions = conditionsOf(trigger)
			const named = eventNamed(trigger.on, trigger.when, conditions)
			// a change of one field no event is named for is said by the field
			const byName =
				named !== undefined &&
				!(
					trigger.when?.kind === "changed" &&
					trigger.when.field !== undefined &&
					(named.event.field === true || columnIn(trigger.when.field) !== undefined)
				)
			const starts = byName
				? `When ${named.event.words.charAt(0).toLowerCase()}${named.event.words.slice(1)}${
						trigger.when?.kind === "happens" && trigger.when.event === WAITING_EVENT
							? ` for ${waitedWords(trigger.when.after)}`
							: ""
					}`
				: whenWords(trigger.on, trigger.when, columns)
			const asked = conditions.filter((_, at) => named?.said.has(at) !== true)
			return `${starts}${trigger.project === undefined ? "" : ` in ${namedWords("project", trigger.project, nameBy)}`}${
				asked.length === 0
					? ""
					: `, if ${listed(asked.map((condition) => conditionWords(trigger.on, condition, nameBy, columns)))}`
			}${anyWords(trigger.on, trigger.any, nameBy, columns, asked.length > 0)}`
		}
		case "date":
			return `${dateWords(trigger)}${trigger.project === undefined ? "" : `, in ${namedWords("project", trigger.project, nameBy)}`}${
				conditionsOf(trigger).length === 0
					? ""
					: `, if ${listed(conditionsOf(trigger).map((condition) => conditionWords(trigger.on, condition, nameBy, columns)))}`
			}${anyWords(trigger.on, trigger.any, nameBy, columns, conditionsOf(trigger).length > 0)}`
		case "webhook":
			return "When its webhook is called"
		case "email":
			return "When its address gets an email"
		case "queue":
			return queueWords(trigger, {
				person: (id) => namedWords("actor", id, nameBy),
				project: (id) => namedWords("project", id, nameBy),
			})
	}
}

/** Said on a version that starts by email, in a workspace with no mail address. */
export const EMAIL_STARTS_NOTHING =
	"This workspace takes no email yet, so this one never starts. Whoever runs it sets a mail address: the README says how, under “Email to an automation”. Or pick another start in a new draft."
/** Said when a signing secret's value is sent with no secret named by the check to read it by. */
export const SIGNING_UNNAMED =
	"Pick which of your secrets signs it first, then give its value: the check reads the value by that name."

/** What a trigger with an address of its own says about it, by what sends to it. */
export const ADDRESSED = {
	webhook: {
		heading: "Webhook",
		label: "Webhook address",
		says: "Anything sent to its address starts a run, marked outside. A new address replaces the one before, which keeps working ten minutes.",
	},
	email: {
		heading: "Email",
		label: "Email address",
		says: "An email to its address starts a run, marked outside: anyone with the address can send one, and who it says it is from is not proven. What is attached is not kept, only its names. A new address replaces the one before, which keeps working ten minutes.",
	},
} as const

/** Whether a trigger has an address of its own, which its person makes on its page. */
export const isAddressed = (kind: Trigger["kind"]): kind is keyof typeof ADDRESSED =>
	Object.hasOwn(ADDRESSED, kind)

/** Cents as dollars, as a run shows what it spent. */
export const money = (cents: number): string => `$${(cents / 100).toFixed(2)}`

/** A field of a record as a sentence says it; one of a type no trigger listens to, as it is kept. */
const labelOf = (type: string, field: string): string =>
	Schema.is(EventOn)(type) ? fieldAsked(type, field).words.label.toLowerCase() : field

/** What started a run, in a few words. */
export const causeWords = (cause: Cause): string => {
	switch (cause.kind) {
		case "manual":
			return "Run by hand"
		case "schedule":
			return "On schedule"
		case "event": {
			// SEEN: "A issue changed" for a run on a label put on
			if (cause.field === "queue") {
				return `${cause.type === "code_session" ? "A coding session" : "An issue"} in its queue`
			}
			const record = Schema.is(EventOn)(cause.type) ? EVENT_RECORDS[cause.type] : undefined
			// what happened to it is said as its event is: "A coding session ends"
			const happened = EVENT_CATALOG.find(
				({ on, when }) =>
					on === cause.type && when.kind === "happens" && when.event === cause.field,
			)
			if (happened !== undefined) {
				return happened.words
			}
			const which = an(record?.noun ?? cause.type)
			const said = `${which.charAt(0).toUpperCase()}${which.slice(1)}`
			return cause.field === "created"
				? `${said} was ${record?.made ?? "added"}`
				: `${said}'s ${labelOf(cause.type, cause.field)} changed`
		}
		case "date":
			return dateCauseWords(cause.type, cause.field)
		case "webhook":
			return "Its webhook"
		case "email":
			return "An email"
		case "run":
			return "Another run"
	}
}

/** What a tool step sends, in a line: each value it names, nested ones too, by their names. */
const inputWords = (input: Schema.Json): string =>
	typeof input === "object" && input !== null && !Array.isArray(input)
		? Object.entries(input)
				.map(([name, value]) =>
					typeof value === "object" && value !== null && !Array.isArray(value)
						? inputWords(value)
						: `${name} ${typeof value === "string" ? value : JSON.stringify(value)}`,
				)
				.join(", ")
		: JSON.stringify(input)

/** A step in a few words: what it does and where, as far as one line shows. */
export const stepWords = (step: Step): string => {
	switch (step.kind) {
		case "agent":
			return step.prompt
		case "chat":
			return step.prompt
		case "tool":
			return `${step.connection ?? "a connection filled in at run time"} · ${step.tool ?? "a tool filled in at run time"} · ${inputWords(step.input)}`
		case "act":
			return actWords(step.command, step.input)
		case "web":
			return `${step.method} ${step.url}`
		case "code":
			return step.tools.length === 0
				? "No tools"
				: step.tools.map((tool) => `${tool.connection} · ${tool.tool}`).join(", ")
		case "if":
			return plural(step.rules.length, "rule")
		case "decide":
			return step.question
		case "transform":
			return step.template
		case "loop":
			return `Each of ${step.items}, at most ${step.max}`
		case "wait":
			return waitWords(String(step.seconds))
		case "approve":
			return step.message
		case "sub":
			// Checkfu cannot hand a woken run a value yet: what the other automation answers stays there
			return `${step.automation} · its result isn't passed on yet`
		case "parallel":
			return step.branches.join(", ")
		case "end":
			return step.result ?? ""
	}
}

/**
 * What turning the newest version on changes of whom it runs as: `from`, whom it acted as until
 * then, once it has been on. Null when it is the reader's already.
 */
export const takingOf = (
	detail: {
		readonly automation: Pick<Automation, "live">
		readonly runsAs: string | null
	},
	me: string | undefined,
): { readonly from: string | null } | null => {
	if (me === undefined || detail.runsAs === null) {
		return null
	}
	const from =
		detail.automation.live !== null && detail.runsAs.toLowerCase() !== me ? detail.runsAs : null
	return from !== null ? { from } : null
}

/** What turning it on as the reader's does, said before it is done. */
export const takingOverMeans = (from: string | null): string =>
	from === null
		? "It runs as you from then on: it acts and spends as you."
		: `From now on it acts and spends as you. Until now it did so as ${from}, who is told. Its webhook and email addresses keep working.`

/** What a draft's editor is headed: the version it started from. */
export const draftHeading = (from: number) =>
	from === 0 ? "First draft" : `Draft from version ${from}`

/**
 * What an open draft says once a newer version than the one it started from has been saved: its
 * save would leave that version's changes out, so it is not offered.
 */
export const newerSaved = (latest: number) =>
	`Version ${latest} was saved while this draft was open, and this draft does not have its changes. Copy what you want to keep, cancel this draft, and start again from version ${latest}.`
