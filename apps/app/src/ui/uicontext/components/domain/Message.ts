import { Schema } from "effect"
import { Actor } from "./Actor.ts"

// Message: one entry in a thread or a discussion, by an actor. Thread messages and comments share
// these fields; each adds its own (a comment's `mine`, a thread message's `actions`).

export const Message = /* @__PURE__ */ Schema.Struct({
	id: Schema.String,
	/** who wrote it */
	actor: Actor,
	/** for an agent's message: the person who asked for it */
	onBehalfOf: Schema.optional(Actor),
	/** Markdown */
	body: Schema.String,
	/** an ISO timestamp; the component formats it with `locale` and `timeZone` */
	at: Schema.String,
	edited: Schema.optional(Schema.Boolean),
})
export type Message = typeof Message.Type
