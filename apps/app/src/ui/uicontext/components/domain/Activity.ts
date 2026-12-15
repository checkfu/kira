import { Schema } from "effect"
import { Actor } from "./Actor.ts"
import { Glyph } from "./Glyph.ts"

// What an activity timeline shows, with no host: each host draws it its own way.

/** One side of a change: its words and an optional glyph (a status ring, a person). */
export const ActivityValue = /* @__PURE__ */ Schema.Struct({
	label: Schema.String,
	glyph: Schema.optional(Glyph),
})
export type ActivityValue = typeof ActivityValue.Type

export const ActivityEntry = /* @__PURE__ */ Schema.Struct({
	id: Schema.String,
	/** who did it */
	actor: Actor,
	/** the person an agent, routine or integration acted for */
	onBehalfOf: Schema.optional(Actor),
	/** The source of the change, such as "team chat", "the API", or "MCP". */
	via: Schema.optional(Schema.String),
	/** what happened, after the names: "changed the status", "created the issue", "added a comment" */
	action: Schema.String,
	/** for a change: the values before and after */
	from: Schema.optional(Schema.NullOr(ActivityValue)),
	to: Schema.optional(Schema.NullOr(ActivityValue)),
	/** a line under the entry: a comment's first words, a run's outcome */
	detail: Schema.optional(Schema.String),
	/** an ISO timestamp */
	at: Schema.String,
	/** a link to the run, the version or the source */
	href: Schema.optional(Schema.String),
	/** this entry can be restored: the button's label ("Restore this version", "Revert") */
	restore: Schema.optional(Schema.String),
})
export type ActivityEntry = typeof ActivityEntry.Type
