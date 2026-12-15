import { Schema } from "effect"
import type { EventCondition, EventWhen } from "./Automations.ts"

// What can start an automation, as data: the records an event trigger listens to, and the events a
// person picks by name, app by app. An event is only a name for a trigger that could be written
// by hand: which records, which change, and the conditions it implies. So nothing new is kept in a
// definition, and one saved before an event had a name is read back by the same table.

/** What an event trigger listens to. */
export const EventOn = Schema.Literals([
	"issue",
	"project",
	"update",
	"doc",
	"design",
	"whiteboard",
	"table",
	"row",
	"channel",
	"message",
	"file",
])
export type EventOn = typeof EventOn.Type

export interface EventRecord {
	/** The type of its lines in history. Designs and whiteboards are docs of a kind. */
	readonly type: string
	readonly table: string
	/** The one kind of row it means, where its table holds several. */
	readonly kind?: string
	/** What one is called, and what being made is called for it: "a message is posted". */
	readonly noun: string
	readonly made: string
	/** The app a person finds it under. */
	readonly app: EventApp
}

/** The apps of the picker, in its order, and how each is called there. */
export const EVENT_APPS = {
	issues: "Issues",
	projects: "Projects",
	docs: "Docs",
	designs: "Designs",
	whiteboards: "Whiteboards",
	tables: "Tables",
	chat: "Chat",
	files: "Files",
} as const
export type EventApp = keyof typeof EVENT_APPS

/**
 * Each thing a trigger may be on. "doc" has no kind: it has always heard designs and whiteboards
 * too, and what was saved keeps doing so. The events named for docs say the kind as a condition.
 */
export const EVENT_RECORDS: { readonly [On in EventOn]: EventRecord } = {
	issue: { type: "issue", table: "issues", noun: "issue", made: "filed", app: "issues" },
	project: { type: "project", table: "projects", noun: "project", made: "made", app: "projects" },
	update: {
		type: "update",
		table: "updates",
		noun: "project update",
		made: "posted",
		app: "projects",
	},
	doc: { type: "doc", table: "docs", noun: "doc", made: "made", app: "docs" },
	design: {
		type: "doc",
		table: "docs",
		kind: "design",
		noun: "design",
		made: "made",
		app: "designs",
	},
	whiteboard: {
		type: "doc",
		table: "docs",
		kind: "whiteboard",
		noun: "whiteboard",
		made: "made",
		app: "whiteboards",
	},
	table: { type: "table", table: "data_tables", noun: "table", made: "made", app: "tables" },
	row: { type: "row", table: "data_rows", noun: "row", made: "added", app: "tables" },
	channel: { type: "channel", table: "channels", noun: "channel", made: "made", app: "chat" },
	message: { type: "message", table: "messages", noun: "message", made: "posted", app: "chat" },
	file: { type: "file", table: "files", noun: "file", made: "added", app: "files" },
}

const ALL_ON = EventOn.literals

/** What a line of this type of record may start: a doc's line, a trigger on docs or on designs. */
export const heardOn = (type: string): ReadonlyArray<EventOn> =>
	ALL_ON.filter((on) => EVENT_RECORDS[on].type === type)

/** Whether a record is one a trigger on this listens to, its type already being right. */
export const isOn = (
	on: EventOn,
	record: Readonly<Record<string, unknown>> | undefined,
): boolean => {
	const { kind } = EVENT_RECORDS[on]
	return kind === undefined || record?.["kind"] === kind
}

type Implied = Extract<EventCondition, { readonly is: unknown }>

/** An event a person picks by name, and the trigger it stands for. */
export interface NamedEvent {
	readonly id: string
	readonly on: EventOn
	/** A whole sentence: "A whiteboard is drawn on". */
	readonly words: string
	readonly when: EventWhen
	/** The conditions its name already says, each that a field is a value. */
	readonly implied: ReadonlyArray<Implied>
	/** A change of any field, or of one the person names beside it. */
	readonly field?: true
}

const ARCHIVED: ReadonlyArray<Implied> = [{ field: "archived", is: true }]
/** A doc that is neither a design nor a whiteboard. */
const PLAIN_DOC: ReadonlyArray<Implied> = [{ field: "kind", is: "doc" }]

const article = (noun: string) => (/^[aeiou]/u.test(noun) ? "An" : "A")

/** The events of one thing: its being made, the changes named for it, then any change at all. */
const eventsOf = (
	on: EventOn,
	named: ReadonlyArray<{
		readonly id: string
		readonly does: string
		readonly field: string
		readonly implied?: ReadonlyArray<Implied>
	}>,
	always: ReadonlyArray<Implied> = [],
): ReadonlyArray<NamedEvent> => {
	const { noun, made } = EVENT_RECORDS[on]
	const one = `${article(noun)} ${noun}`
	return [
		{
			id: `${on}.created`,
			on,
			words: `${one} is ${made}`,
			when: { kind: "created" },
			implied: always,
		},
		...named.map(({ id, does, field, implied = [] }) => ({
			id: `${on}.${id}`,
			on,
			words: `${one}${does}`,
			when: { kind: "changed" as const, field },
			implied: [...implied, ...always],
		})),
		{
			id: `${on}.field`,
			on,
			words: `${one} changes`,
			when: { kind: "changed" },
			implied: always,
			field: true,
		},
		{
			id: `${on}.any`,
			on,
			words: `${one} is ${made} or changes`,
			when: { kind: "any" },
			implied: always,
		},
	]
}

const archived = { id: "archived", does: " is archived", field: "archived", implied: ARCHIVED }
const renamed = { id: "renamed", does: " is renamed", field: "title" }

/** Every event a person can pick, thing by thing. */
export const EVENT_CATALOG: ReadonlyArray<NamedEvent> = [
	...eventsOf("issue", [
		{ id: "status", does: "'s status changes", field: "status" },
		{
			id: "done",
			does: " is done",
			field: "status",
			implied: [{ field: "status", is: "done" }],
		},
		{ id: "assignee", does: "'s assignee changes", field: "assignee" },
		{ id: "priority", does: "'s priority changes", field: "priority" },
		{ id: "labels", does: "'s labels change", field: "labels" },
		{ id: "due", does: "'s due date changes", field: "due" },
		{ id: "project", does: " moves to another project", field: "project" },
		archived,
	]),
	...eventsOf("project", [
		{ id: "status", does: "'s status changes", field: "status" },
		{ id: "lead", does: "'s lead changes", field: "lead" },
		{ id: "target", does: "'s target date changes", field: "target" },
		archived,
	]),
	...eventsOf("update", [archived]),
	...eventsOf(
		"doc",
		[{ id: "text", does: "'s text is edited", field: "body" }, renamed, archived],
		PLAIN_DOC,
	),
	...eventsOf("design", [
		{ id: "drawn", does: " is drawn on", field: "canvas" },
		renamed,
		archived,
	]),
	...eventsOf("whiteboard", [
		{ id: "drawn", does: " is drawn on", field: "canvas" },
		renamed,
		archived,
	]),
	...eventsOf("table", [
		{ id: "columns", does: "'s columns change", field: "fields" },
		renamed,
		archived,
	]),
	...eventsOf("row", [
		{ id: "cells", does: "'s cells change", field: "cells" },
		{ id: "assignee", does: "'s assignee changes", field: "assignee" },
		archived,
	]),
	...eventsOf("channel", [renamed, archived]),
	...eventsOf("message", [
		{ id: "edited", does: " is edited", field: "body" },
		{
			id: "resolved",
			does: " is resolved",
			field: "resolved",
			implied: [{ field: "resolved", is: true }],
		},
		archived,
	]),
	...eventsOf("file", [archived]),
]

/** An app's events, in the order its picker lists them. */
export const eventsIn = (app: EventApp): ReadonlyArray<NamedEvent> =>
	EVENT_CATALOG.filter((event) => EVENT_RECORDS[event.on].app === app)

const sameCondition = (one: EventCondition, other: EventCondition): boolean =>
	JSON.stringify(one) === JSON.stringify(other)

/** Where among a trigger's conditions each one an event implies is; undefined when one isn't there. */
const placesOf = (
	event: NamedEvent,
	conditions: ReadonlyArray<EventCondition>,
): ReadonlySet<number> | undefined => {
	const places = event.implied.map((implied) =>
		conditions.findIndex((condition) => sameCondition(condition, implied)),
	)
	return places.includes(-1) ? undefined : new Set(places)
}

const sameChange = (event: NamedEvent, when: EventWhen): boolean =>
	event.when.kind === when.kind &&
	(event.when.kind !== "changed" ||
		when.kind !== "changed" ||
		event.field === true ||
		event.when.field === when.field)

/**
 * The event a trigger is, by the name that says the most of it, and where the conditions that
 * name already says are among its own. Undefined for one no name says, such as an older trigger on
 * docs of every kind.
 */
export const eventNamed = (
	on: EventOn,
	when: EventWhen | undefined,
	conditions: ReadonlyArray<EventCondition>,
): { readonly event: NamedEvent; readonly said: ReadonlySet<number> } | undefined =>
	EVENT_CATALOG.flatMap((event) => {
		if (event.on !== on || !sameChange(event, when ?? { kind: "any" })) {
			return []
		}
		const said = placesOf(event, conditions)
		return said === undefined ? [] : [{ event, said }]
	}).reduce<{ readonly event: NamedEvent; readonly said: ReadonlySet<number> } | undefined>(
		// a name for the one field says more than "changes", whatever each implies
		(best, each) =>
			best === undefined ||
			(best.event.field === true && each.event.field !== true) ||
			(best.event.field === each.event.field && each.said.size > best.said.size)
				? each
				: best,
		undefined,
	)

/** The fields an event run is given of what is new here (the rest are in EVENT_FIELDS). */
export const NEW_EVENT_FIELDS: ReadonlyArray<readonly [EventOn, ReadonlySet<string>]> = [
	[
		"update",
		new Set(["id", "project", "author", "health", "description", "archived", "created_at"]),
	],
	...(["design", "whiteboard"] as const).map(
		(on) =>
			[
				on,
				new Set(["id", "title", "project", "created_by", "archived", "created_at", "updated_at"]),
			] as const,
	),
	[
		"table",
		new Set(["id", "title", "project", "created_by", "archived", "created_at", "updated_at"]),
	],
	[
		"channel",
		new Set([
			"id",
			"title",
			"description",
			"project",
			"created_by",
			"archived",
			"created_at",
			"updated_at",
		]),
	],
	[
		"file",
		new Set([
			"id",
			"name",
			"kind",
			"size",
			"uploader",
			"home_type",
			"home",
			"archived",
			"created_at",
		]),
	],
]
