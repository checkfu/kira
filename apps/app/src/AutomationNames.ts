import type { Trigger } from "@kira/board/Automations"
import type { TableField } from "@kira/board/DataTables"
import type { DocFilter } from "@kira/board/Docs"
import type { NamedKind, NameOf } from "@kira/board/FieldWords"
import { columnsInWords } from "@kira/board/RowEvents"
import type { ColumnWords } from "@kira/board/RowEvents"
import type { Actor, Person } from "./Issue.ts"
/** What a new automation is called until someone names it. */
export const UNTITLED = "Untitled automation"

// What an automation's conditions name, by kind: each thing's id and what people call it. A picker
// offers those that stand; a page reads every one, archived or gone from the team, by its name.

export interface NamedThing {
	readonly id: string
	readonly name: string
	/** it can be picked: not archived, nor someone who left */
	readonly stands: boolean
}
export type Names = { readonly [Of in NamedKind]?: ReadonlyArray<NamedThing> } & {
	/** each table's columns, by the table's id */
	readonly columns?: ReadonlyMap<string, ReadonlyArray<ColumnWords>>
}

interface Titled {
	readonly id: string
	readonly title: string
	readonly archived: boolean
}

/** Every thing a condition can name, from what a page has read. */
export const namesFrom = (read: {
	readonly people: ReadonlyArray<Person>
	/** people and bots, as history names them */
	readonly actors: ReadonlyArray<Actor>
	readonly projects: ReadonlyArray<Titled>
	readonly labels: ReadonlyArray<{
		readonly id: string
		readonly name: string
		readonly archived: boolean
	}>
	/** the workspace's cycles that weren't deleted */
	readonly cycles: ReadonlyArray<{
		readonly id: string
		readonly name: string
		readonly closed: boolean
	}>
	readonly channels: ReadonlyArray<Titled & { readonly direct: boolean }>
	readonly tables: ReadonlyArray<Titled & { readonly fields: ReadonlyArray<TableField> }>
	/** docs, designs or whiteboards: those `docsNamed` asks for */
	readonly docs?: ReadonlyArray<Titled>
	/** the issues its conditions name, and the workspace's prefix to say them by key */
	readonly issues?: ReadonlyArray<Titled & { readonly number: number }>
	readonly prefix?: string
}): Names => {
	const titled = ({ id, title, archived }: Titled): NamedThing => ({
		id,
		name: title,
		stands: !archived,
	})
	const people = read.people.map(({ email, name, state }) => ({
		id: email,
		name,
		stands: state !== "removed",
	}))
	const bots = read.actors.flatMap(({ email, name, via }) =>
		via === undefined ? [] : [{ id: email, name: `${name} via ${via}`, stands: true }],
	)
	const channels = read.channels.filter((channel) => !channel.direct).map(titled)
	const issues = (read.issues ?? []).map((issue) => ({
		...titled(issue),
		name: `${read.prefix ?? ""}-${issue.number} ${issue.title}`,
	}))
	return {
		person: people,
		bot: bots,
		actor: [...people, ...bots],
		project: read.projects.map(titled),
		label: read.labels.map(({ id, name, archived }) => ({ id, name, stands: !archived })),
		cycle: read.cycles.map(({ id, name, closed }) => ({ id, name, stands: !closed })),
		// what is said to one person is heard by no automation
		channel: channels,
		issue: issues,
		// a message is posted on a channel or on an issue's thread
		place: [...channels, ...issues],
		table: read.tables.map(titled),
		doc: (read.docs ?? []).map(titled),
		columns: new Map(read.tables.map(({ id, fields }) => [id, columnsInWords(fields)] as const)),
	}
}

/**
 * The docs, designs or whiteboards a page reads by name: those of the kind that starts it, as a
 * condition on one of them names it ("Automate…" on a doc). Undefined, so none are read, for any
 * other start.
 */
export const docsNamed = (
	trigger:
		| { readonly kind: Trigger["kind"]; readonly on?: string | ReadonlyArray<string> | undefined }
		| undefined,
): { readonly filter: DocFilter } | undefined =>
	trigger?.kind === "event" &&
	(trigger.on === "doc" || trigger.on === "design" || trigger.on === "whiteboard")
		? { filter: { kind: trigger.on, archived: true } }
		: undefined

/** A table's columns in words; none for one not read yet, or gone. */
export const columnsFor = (names: Names, table: string): ReadonlyArray<ColumnWords> =>
	names.columns?.get(table) ?? []

/** A name by its kind and id; undefined for one not read yet, or gone. */
export const nameIn =
	(names: Names): NameOf =>
	(of, id) =>
		names[of]?.find((each) => each.id === id)?.name
