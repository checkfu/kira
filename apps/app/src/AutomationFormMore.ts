import { allSteps } from "./AutomationFormPaths.ts"
import type { EventOn } from "@kira/board/AutomationEvents"
import { EVENT_BESIDES } from "@kira/board/AutomationEvents"
import { Definition as DefinitionSchema, EVENT_FIELDS } from "@kira/board/Automations"
import type { Definition } from "@kira/board/Automations"
import { fieldAsked, startedWords } from "@kira/board/FieldWords"
import { RECORD_VIEWS, columnsIn } from "@kira/board/Questions"
import type { ColumnWords } from "@kira/board/RowEvents"
import { Schema } from "effect"
import { TEXT_FIELDS, WHAT_STARTED_IT, nameWords, refTo } from "./AutomationFormNames.ts"
import type { FormStep, FormTrigger } from "./AutomationFormShape.ts"
import { Form } from "./AutomationFormShape.ts"
import { definitionOf } from "./AutomationFormWrite.ts"

/** A new automation's first draft, written out for a person to change. */
export const STARTER = (bot: string): Definition => ({
	trigger: { kind: "manual" },
	start: "ask_a_bot",
	steps: { ask_a_bot: { kind: "agent", prompt: "", next: null } },
	bot,
	budget: 100,
})

/** What the builder can't write, and at which step, by the name its card shows. */
const unwrittenWords = (unwritten: { readonly step: string | null; readonly why: string }) =>
	unwritten.step === null ? unwritten.why : `${nameWords(unwritten.step)}: ${unwritten.why}`

/** The steps that take what a step gives: renaming it changes what they say too. */
export const usersOf = (form: Form, id: string): ReadonlyArray<FormStep> =>
	allSteps(form).filter(
		(step) =>
			step.id !== id &&
			(TEXT_FIELDS.some((field) => refTo(id).test(step[field])) ||
				step.headers.some((row) => refTo(id).test(row.value))),
	)

/** Something a run holds that a step can take: how it is written, and its name in words. */
export interface Fill {
	readonly text: string
	readonly words: string
	/** the only values it can have, each by its name: a comparison picks one */
	readonly choices?: Readonly<Record<string, string>>
}

/** A field of the record a run is given. */
const fieldFill = (on: EventOn | undefined, field: string): Fill => {
	const holds = on === undefined ? undefined : fieldAsked(on, field).words.holds
	return {
		text: `{{trigger.body.${field}}}`,
		words: `Its ${startedWords(on, field)}`,
		...(holds?._tag === "Choice" ? { choices: holds.words } : {}),
	}
}

/** What a step can take from the record its run is given, field by field. */
const recordFields = (on: EventOn) =>
	[
		...(EVENT_BESIDES[on] ?? []),
		...[...(EVENT_FIELDS.get(on) ?? [])].filter(
			// a row's table is taken by its name ("table", beside), and its cells by their columns
			(field) => field !== "id" && !(on === "row" && (field === "table_id" || field === "cells")),
		),
		"link",
	].map((field) => fieldFill(on, field))

/** The type of record a draft's run is given, when it is given one: whose fields its steps take. */
export const recordOf = (trigger: FormTrigger): EventOn | undefined => {
	switch (trigger.kind) {
		case "event":
		case "date":
			return trigger.on
		case "queue":
			return RECORD_VIEWS[trigger.queue.view]
		case "manual":
			return trigger.runOn ?? undefined
		case "webhook":
		case "email":
		case "schedule":
			return undefined
	}
}

/** The events that say which SLA an issue is held to, in words. */
const SLA_EVENTS: ReadonlySet<string> = new Set(["sla_soon", "sla_breached"])

/**
 * What a step can take from what started its run, by name: an event's record field by field (an
 * issue's key and labels too), an email's parts, a webhook's whole delivery; the record one run by
 * hand is run on, where it takes one; nothing on a schedule.
 */
export const startedFields = (
	trigger: FormTrigger,
	/** the columns of the table a row's start is in */
	columns: ReadonlyArray<ColumnWords> = [],
): ReadonlyArray<Fill> => {
	switch (trigger.kind) {
		case "event":
		case "date":
			return [
				...(trigger.kind === "event" && SLA_EVENTS.has(trigger.whenField)
					? [{ text: "{{trigger.body.sla}}", words: "Its SLA" }]
					: []),
				...recordFields(trigger.on),
			].concat(
				columns.map(({ path, label }) => ({
					text: `{{trigger.body.${path}}}`,
					words: `Its ${label}`,
				})),
			)
		case "queue":
			return [
				...(trigger.queue.view === "lake_issues"
					? [
							"key",
							"labels",
							...[...(EVENT_FIELDS.get("issue") ?? [])].filter((each) => each !== "id"),
						]
					: columnsIn(trigger.queue.view).map(([column]) => column)),
				"link",
			].map((field) => fieldFill(recordOf(trigger), field))
		case "webhook":
			return [{ text: WHAT_STARTED_IT, words: "What the webhook was sent" }]
		case "email":
			return [
				{ text: "{{trigger.body.subject}}", words: "Its subject" },
				{ text: "{{trigger.body.from}}", words: "Who it says it is from" },
				{ text: "{{trigger.body.text}}", words: "What it says" },
				{ text: WHAT_STARTED_IT, words: "The whole email" },
			]
		case "manual":
			return trigger.runOn === null
				? (trigger.inputs ?? "")
						.split(",")
						.map((name) => name.trim())
						.filter(Boolean)
						.map((name) => ({ text: "{{trigger.body." + name + "}}", words: name }))
				: recordFields(trigger.runOn)
		case "schedule":
			return []
	}
}

/** A draft being written, in the builder. */
export const Building = Schema.TaggedStruct("Building", { form: Form })

/** A definition the builder can't hold, read as it stands: it is changed through the kira MCP. */
export const Unbuildable = Schema.TaggedStruct("Unbuildable", {
	definition: DefinitionSchema,
	why: Schema.String,
})

export const Draft = Schema.Union([Building, Unbuildable])

export type Draft = typeof Draft.Type

/** What could not be done with a draft, in words for its person. */
export interface Refused {
	readonly refused: string
}

/** What a draft would save, or why it can't be saved. */
export const savedOf = (form: Form): { readonly definition: Definition } | Refused => {
	const written = definitionOf(form)
	return "definition" in written ? written : { refused: unwrittenWords(written) }
}

/**
 * The schedules a person picks by name: on some days at a time they pick, or a repeat of its own.
 * Any other is a cron line they write.
 */
type OftenChoice =
	| {
			readonly _tag: "At"
			readonly id: string
			readonly words: string
			/** the days of the week the line names */
			readonly days: string
			/** the day of the month it names; every day for "*" */
			readonly monthDay: string
	  }
	| { readonly _tag: "Repeat"; readonly id: string; readonly words: string; readonly cron: string }

export const OFTEN: ReadonlyArray<OftenChoice> = [
	{ _tag: "At", id: "weekday", words: "Every weekday", days: "1-5", monthDay: "*" },
	{ _tag: "At", id: "day", words: "Every day", days: "*", monthDay: "*" },
	{ _tag: "At", id: "monday", words: "Every Monday", days: "1", monthDay: "*" },
	{ _tag: "At", id: "month", words: "On the first of the month", days: "*", monthDay: "1" },
	{ _tag: "Repeat", id: "hour", words: "Every hour", cron: "0 * * * *" },
	{ _tag: "Repeat", id: "two-hours", words: "Every 2 hours", cron: "0 */2 * * *" },
	{ _tag: "Repeat", id: "six-hours", words: "Every 6 hours", cron: "0 */6 * * *" },
	{ _tag: "Repeat", id: "quarter", words: "Every 15 minutes", cron: "*/15 * * * *" },
]

/** A schedule as the builder shows it: one picked by name, at its time if it has one; or written. */
export type Often =
	| { readonly _tag: "Picked"; readonly choice: OftenChoice; readonly at: string | null }
	| { readonly _tag: "Written" }

const WRITTEN: Often = { _tag: "Written" }

/** A time as a time field holds it: "09:05". */
const clock = (hour: number, minute: number) =>
	`${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`

/** A cron line read as one of the schedules picked by name, or as written. */
export const oftenOf = (cron: string): Often => {
	const line = cron.trim().split(/\s+/u)
	const repeat = OFTEN.find((each) => each._tag === "Repeat" && each.cron === line.join(" "))
	if (repeat !== undefined) {
		return { _tag: "Picked", choice: repeat, at: null }
	}
	const [minute = "", hour = "", day = "", month = "", week = ""] = line
	const choice = OFTEN.find(
		(each) => each._tag === "At" && each.days === week && each.monthDay === day,
	)
	if (
		choice === undefined ||
		line.length !== 5 ||
		month !== "*" ||
		!/^\d{1,2}$/u.test(minute) ||
		!/^\d{1,2}$/u.test(hour) ||
		Number(minute) > 59 ||
		Number(hour) > 23
	) {
		return WRITTEN
	}
	return { _tag: "Picked", choice, at: clock(Number(hour), Number(minute)) }
}

/** The cron line for some days at a time ("16:52"), or undefined for a time that isn't one. */
export const cronAt = (days: string, at: string, monthDay = "*"): string | undefined => {
	const time = /^(\d{2}):(\d{2})$/u.exec(at)
	if (time === null || Number(time[1]) > 23 || Number(time[2]) > 59) {
		return undefined
	}
	return `${Number(time[2])} ${Number(time[1])} ${monthDay} * ${days}`
}

/**
 * The cron line once a schedule is picked by its id: a repeat's own; some days at the time the
 * schedule had, or 9:00; and the line as it was for anything else, to be written.
 */
export const cronPicked = (id: string, cron: string): string => {
	const choice = OFTEN.find((each) => each.id === id)
	if (choice === undefined) {
		return cron
	}
	if (choice._tag === "Repeat") {
		return choice.cron
	}
	const was = oftenOf(cron)
	const at = was._tag === "Picked" && was.choice._tag === "At" && was.at !== null ? was.at : "09:00"
	return cronAt(choice.days, at, choice.monthDay) ?? cron
}
