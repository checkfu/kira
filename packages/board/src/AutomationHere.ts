import { Schema } from "effect"
import { holdsCondition } from "./Conditions.ts"
import type { Condition } from "./Conditions.ts"
import type { EventOn } from "./AutomationEvents.ts"

// Automations as one record sees them: those a person can run on it, and those that watch it.

/** The records an automation run by hand can be given: each has a menu to run it from. */
export const RunOn = Schema.Literals([
	"issue",
	"project",
	"doc",
	"design",
	"whiteboard",
	"table",
	"row",
	"channel",
])
export type RunOn = typeof RunOn.Type

const Named = Schema.Struct({ id: Schema.String, title: Schema.String })

/** The automations that are on and are for a record: each by its id and its name. */
export const AutomationsOnRecord = Schema.Struct({
	/** run by hand, each on a record of this type */
	runs: Schema.Array(Named),
	/** started by what happens to it, or in it */
	watches: Schema.Array(Named),
})
export type AutomationsOnRecord = typeof AutomationsOnRecord.Type

/** What a channel and a table hold, and the field by which it says where it is. */
const INSIDE: Partial<Record<RunOn, { readonly on: EventOn; readonly field: string }>> = {
	channel: { on: "message", field: "home" },
	table: { on: "row", field: "table_id" },
}

/** The fields of a record that never change: a condition on one says which records it is for. */
const FIXED: ReadonlySet<string> = new Set(["id", "kind", "table_id"])

/**
 * Whether a trigger's conditions leave this record in: only those on a field that never changes are
 * asked, since a status or an assignee that doesn't hold now may hold after the next change.
 */
export const couldHold = (
	conditions: ReadonlyArray<Condition>,
	record: Parameters<typeof holdsCondition>[0],
): boolean =>
	conditions.every((condition) => !FIXED.has(condition.field) || holdsCondition(record, condition))

/** Whether a trigger is on what this channel or table holds, and not on another's alone. */
export const watchesInside = (
	on: RunOn,
	id: string,
	trigger: { readonly on: EventOn },
	conditions: ReadonlyArray<Condition>,
): boolean => {
	const inside = INSIDE[on]
	return (
		inside !== undefined &&
		inside.on === trigger.on &&
		conditions.every(
			(condition) =>
				condition.field !== inside.field || holdsCondition({ [inside.field]: id }, condition),
		)
	)
}
