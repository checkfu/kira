import * as Schema from "effect/Schema"

// What every record shares: its title, and the priorities a task and a project take.

export const Priority = Schema.Literals(["urgent", "high", "medium", "low", "none"])
export type Priority = typeof Priority.Type

export const Title = Schema.String.check(
	Schema.isTrimmed(),
	Schema.isMinLength(1),
	Schema.isMaxLength(256),
)
export type Title = typeof Title.Type
