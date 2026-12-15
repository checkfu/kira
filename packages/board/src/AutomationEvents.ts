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
	"code_session",
	"pull_request",
	"error",
	"deploy",
	"bot",
])
export type EventOn = typeof EventOn.Type

/**
 * What happens to a thing that is no change of a field in its history: how a coding session stands
 * is a reading, and a pull request is the code host's. Each is told once, as it comes about.
 */
export const Happening = Schema.Literals([
	"asked",
	"rested",
	"ended",
	"failed",
	"opened",
	"merged",
	"closed",
	"check_failed",
	"check_passed",
	"mentioned",
	"asked_approval",
	"approval_answered",
	"approval_waiting",
	"task_finished",
	"task_failed",
	"paused",
	"disconnected",
	"sla_soon",
	"sla_breached",
])
export type Happening = typeof Happening.Type

export interface EventRecord {
	/** The type of its lines in history. Designs and whiteboards are docs of a kind. */
	readonly type: string
	readonly table: string
	/** The one kind of row it means, where its table holds several. */
	readonly kind?: string
	/** A column that is empty on the ones it means: a chat with a bot is kept as a session too. */
	readonly unless?: string
	/** The column that says when one came, where it isn't created_at. */
	readonly came?: string
	/** It keeps no history in Kira, so only what happens to it starts anything. */
	readonly happensOnly?: true
	/** What a happening says beside the record: a field a condition may name too. */
	readonly about?: ReadonlyArray<string>
	/** No longer made: one saved before still reads, is offered to nobody, and starts nothing. */
	readonly retired?: true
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
	code: "Code",
	errors: "Errors",
	deploys: "Deploys",
	bots: "Bots",
} as const
export type EventApp = keyof typeof EVENT_APPS

/**
 * Each thing a trigger may be on. "doc" has no kind: it has always heard designs and whiteboards
 * too, and what was saved keeps doing so. The events named for docs say the kind as a condition.
 */
export const EVENT_RECORDS: Readonly<Record<EventOn, EventRecord>> = {
	issue: { type: "issue", table: "issues", noun: "issue", made: "filed", app: "issues" },
	project: { type: "project", table: "projects", noun: "project", made: "made", app: "projects" },
	update: {
		type: "update",
		table: "updates",
		noun: "project update",
		made: "posted",
		app: "projects",
		retired: true,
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
	code_session: {
		type: "code_session",
		table: "code_sessions",
		unless: "bot",
		noun: "coding session",
		made: "started",
		app: "code",
	},
	pull_request: {
		type: "pull_request",
		table: "code_changes",
		came: "opened_at",
		happensOnly: true,
		about: ["check", "check_url"],
		noun: "pull request",
		made: "opened",
		app: "code",
	},
	error: { type: "error", table: "error_groups", noun: "error", made: "first seen", app: "errors" },
	deploy: { type: "deploy", table: "deploys", noun: "deploy", made: "first seen", app: "deploys" },
	bot: {
		type: "bot",
		table: "bots",
		came: "connected_at",
		happensOnly: true,
		about: [
			"name",
			"message",
			"body",
			"approval",
			"command",
			"why",
			"asked",
			"may_answer",
			"answer",
			"task",
		],
		noun: "bot",
		made: "connected",
		app: "bots",
	},
}

const ALL_ON = EventOn.literals

/** What a line of this type of record may start: a doc's line, a trigger on docs or on designs. */
export const heardOn = (type: string): ReadonlyArray<EventOn> =>
	ALL_ON.filter((on) => EVENT_RECORDS[on].type === type && EVENT_RECORDS[on].retired !== true)

/** Whether a record is one a trigger on this listens to, its type already being right. */
export const isOn = (
	on: EventOn,
	record: Readonly<Record<string, string | number | null>> | undefined,
): boolean => {
	const { kind, unless } = EVENT_RECORDS[on]
	return (
		(kind === undefined || record?.["kind"] === kind) &&
		(unless === undefined || (record?.[unless] ?? null) === null)
	)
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

/** The ways one thing is made that have a name of their own, by what is true of it then. */
const madeAs = (
	on: EventOn,
	ways: ReadonlyArray<readonly [id: string, words: string, implied: Implied]>,
): ReadonlyArray<NamedEvent> =>
	ways.map(([id, words, implied]) => ({
		id: `${on}.${id}`,
		on,
		words,
		when: { kind: "created" },
		implied: [implied],
	}))

/** What happens to one thing, each by its own name. */
const happensTo = (
	on: EventOn,
	happenings: ReadonlyArray<readonly [Happening, string]>,
): ReadonlyArray<NamedEvent> => {
	const { noun } = EVENT_RECORDS[on]
	return happenings.map(([event, does]) => ({
		id: `${on}.${event}`,
		on,
		words: `${article(noun)} ${noun}${does}`,
		when: { kind: "happens", event },
		implied: [],
	}))
}

const archived = { id: "archived", does: " is archived", field: "archived", implied: ARCHIVED }
const renamed = { id: "renamed", does: " is renamed", field: "title" }

/** Every event by name, thing by thing: `eventsIn` are those a person can pick. */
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
	...happensTo("issue", [
		["sla_soon", " is nearly past its SLA"],
		["sla_breached", " is past its SLA"],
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
	...madeAs("message", [
		["in_channel", "A message is posted in a channel", { field: "home_type", is: "channel" }],
		["replied", "A reply is posted in a thread", { field: "reply", is: true }],
		["mentions", "A message mentions somebody", { field: "mentioned", is: true }],
		["on_issue", "A comment is posted on an issue", { field: "home_type", is: "issue" }],
		["on_project", "A comment is posted on a project", { field: "home_type", is: "project" }],
		[
			"on_doc",
			"A comment is posted on a doc, a design or a whiteboard",
			{ field: "home_type", is: "doc" },
		],
		["on_row", "A comment is posted on a table's row", { field: "home_type", is: "row" }],
	]),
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
	...happensTo("code_session", [
		["asked", " waits on its person's answer"],
		["rested", " comes to rest after working"],
		["ended", " ends"],
		["failed", " fails, or doesn't start"],
	]),
	...eventsOf("code_session", [
		{
			id: "reviewed",
			does: " is marked reviewed",
			field: "reviewed",
			implied: [{ field: "reviewed", is: true }],
		},
		renamed,
		archived,
	]),
	...happensTo("pull_request", [
		["opened", " is opened"],
		["merged", " is merged"],
		["closed", " is closed without merging"],
		["check_failed", "'s check fails"],
		["check_passed", "'s check passes"],
	]),
	...eventsOf("error", [
		{ id: "state", does: "'s state changes", field: "state" },
		{
			id: "open",
			does: " comes back after it was resolved",
			field: "state",
			implied: [{ field: "state", is: "open" }],
		},
		{ id: "assignee", does: " is assigned to someone else", field: "assignee" },
		archived,
	]),
	...eventsOf("deploy", [
		{
			id: "current",
			does: " becomes the one running",
			field: "current",
			implied: [{ field: "current", is: true }],
		},
	]),
	...happensTo("bot", [
		["mentioned", " is mentioned"],
		["asked_approval", " asks for approval"],
		["approval_answered", "'s ask for approval is answered"],
		["approval_waiting", "'s ask for approval goes unanswered"],
		["task_finished", " finishes a task on its schedule"],
		["task_failed", "'s scheduled task fails"],
		["paused", " is paused"],
		["disconnected", " is disconnected"],
	]),
]

/** Whether something can happen to a thing at all. */
export const canHappen = (on: EventOn, event: Happening): boolean =>
	EVENT_CATALOG.some(
		({ on: its, when }) => its === on && when.kind === "happens" && when.event === event,
	)

/** An app's events, in the order its picker lists them; none for what is no longer made. */
export const eventsIn = (app: EventApp): ReadonlyArray<NamedEvent> =>
	EVENT_CATALOG.filter(
		({ on }) => EVENT_RECORDS[on].app === app && EVENT_RECORDS[on].retired !== true,
	)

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
	(event.when.kind !== "happens" || when.kind !== "happens" || event.when.event === when.event) &&
	(event.when.kind !== "changed" ||
		when.kind !== "changed" ||
		event.field === true ||
		event.when.field === when.field ||
		// one column's cell is still a row's cells changing
		(event.when.field === "cells" && when.field?.startsWith("cells.") === true))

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

/**
 * What a condition may ask of a thing that its row does not keep by itself, and how it reads: a
 * message's, worked out in ChatEvents.ts.
 */
export const EVENT_FACTS: Readonly<
	Partial<Record<EventOn, Readonly<Record<string, "value" | "list">>>>
> = {
	message: { reply: "value", mentioned: "value", mentions: "list" },
}

/** What a run is given of a record that is no field of its own (see `besides` in Automations.ts). */
export const EVENT_BESIDES: Readonly<Partial<Record<EventOn, ReadonlyArray<string>>>> = {
	issue: ["key", "labels"],
	design: ["pages"],
	whiteboard: ["shapes"],
	row: ["table"],
	message: ["channel", "issue_key", "thread", "thread_text", "reply", "mentioned", "mentions"],
	code_session: ["issue_key"],
	pull_request: ["issue_key", "fixes"],
}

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
	[
		"code_session",
		new Set([
			"id",
			"title",
			"owner",
			"project",
			"harness",
			"model",
			"ended_why",
			"reviewed",
			"archived",
			"created_at",
			"updated_at",
		]),
	],
	[
		"pull_request",
		new Set([
			"id",
			"repo",
			"number",
			"title",
			"url",
			"state",
			"opened_at",
			// what its check's event says, beside the record
			"check",
			"check_url",
		]),
	],
	[
		"error",
		new Set([
			"id",
			"title",
			"source",
			"state",
			"first_release",
			"last_release",
			"project",
			"assignee",
			"archived",
			"created_at",
		]),
	],
	[
		"deploy",
		new Set([
			"id",
			"worker",
			"version",
			"number",
			"tag",
			"message",
			"sha",
			"current",
			"first_seen",
		]),
	],
	[
		"bot",
		new Set([
			"id",
			"owner",
			// what its happening says, beside the record
			"name",
			"message",
			"body",
			"approval",
			"command",
			"why",
			"asked",
			"may_answer",
			"answer",
			"task",
		]),
	],
]
