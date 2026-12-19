import { Trigger } from "@kira/board/Automations"
import { Option, Schema } from "effect"
import { Command, Router } from "effect/ui"
import { AppRoute } from "./routes.ts"

// "Automate…" on a record: a new automation, begun from what starts it there. The trigger goes in
// the address as its own JSON, so a reload or a shared link opens on the same one; an address whose
// trigger can't be read opens a new automation as usual.

type EventTrigger = Extract<Trigger, { readonly kind: "event" }>

const TriggerText = Schema.fromJsonString(Trigger)
export const triggerFrom = Schema.decodeUnknownOption(TriggerText)
const triggerText = Schema.encodeSync(TriggerText)

/** What a new automation's page begins with, from its address: a trigger that can't be read is left out. */
export const newAutomationProps = (search: {
	readonly from?: string | undefined
	readonly trigger?: string | undefined
}) => ({
	...(search.from === undefined ? {} : { from: search.from }),
	...Option.match(triggerFrom(search.trigger), {
		onNone: () => ({}),
		onSome: (trigger) => ({ trigger }),
	}),
})

/** What the menus of a record call it. */
export const AUTOMATE = { value: "automate", label: "Automate…" } as const

/** A new automation begun from this trigger. */
const newWith = (trigger: Trigger) =>
	AppRoute.AutomationNew({ search: { trigger: triggerText(trigger) } })

/** The address of a new automation begun from this trigger. */
export const automateHref = (trigger: Trigger): string => AppRoute.print(newWith(trigger))

/** Opens a new automation begun from this trigger. */
export const openAutomate = (trigger: Trigger) =>
	Router.push(AppRoute, newWith(trigger)).pipe(Command.asNoop)

/** Work in a project: its issues as they are made, until the person says otherwise. */
export const inProject = (project: string): EventTrigger => ({
	kind: "event",
	on: "issue",
	project,
	when: { kind: "created" },
})

/** An issue filed with a label. */
export const withLabel = (label: string): EventTrigger => ({
	kind: "event",
	on: "issue",
	when: { kind: "created" },
	conditions: [{ field: "labels", has: label }],
})

/** A message posted in a channel. */
export const postedIn = (channel: string): EventTrigger => ({
	kind: "event",
	on: "message",
	when: { kind: "created" },
	conditions: [{ field: "home", is: channel }],
})

/** A row added to a table. */
export const rowIn = (table: string): EventTrigger => ({
	kind: "event",
	on: "row",
	when: { kind: "created" },
	conditions: [{ field: "table_id", is: table }],
})

/**
 * A change to one doc, design or whiteboard. A doc's says it is a plain doc, as "A doc changes"
 * does, so the builder names its event as picking it by hand would.
 */
export const changeOf = (on: "doc" | "design" | "whiteboard", id: string): EventTrigger => ({
	kind: "event",
	on,
	when: { kind: "changed" },
	conditions: [...(on === "doc" ? [{ field: "kind", is: "doc" }] : []), { field: "id", is: id }],
})
