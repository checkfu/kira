import { Schema } from "effect"
import { Tone } from "../variants.ts"
import { Actor } from "./Actor.ts"

// An approval's question, choices and answer, with no host: each host draws the card its own way.

export const ApprovalField = /* @__PURE__ */ Schema.Struct({
	label: Schema.String,
	value: Schema.String,
	/** "code" for payloads and commands, "long" for message bodies */
	kind: Schema.optional(Schema.Literals(["text", "code", "long"])),
	/** where the value leads, when it names a place: drawn as a link (not for "code") */
	href: Schema.optional(Schema.String),
})

export const ApprovalChoice = /* @__PURE__ */ Schema.Struct({
	id: Schema.String,
	label: Schema.String,
	/** how the answer reads once chosen: "Approved", "Denied"; the label when left out */
	answered: Schema.optional(Schema.String),
	tone: Schema.optional(Tone),
	/** the main choice is solid, and ⌘↵ picks it; others are outline or ghost */
	primary: Schema.optional(Schema.Boolean),
	/** the dismissing choice, drawn outlined ("Deny", "Not now"); the first secondary one when none says so. No key picks it */
	dismiss: Schema.optional(Schema.Boolean),
})
export type ApprovalChoice = typeof ApprovalChoice.Type

export const ApprovalState = /* @__PURE__ */ Schema.Union([
	Schema.TaggedStruct("Pending", {}),
	/** `at` is an ISO timestamp, shown in the reader's locale and time zone */
	Schema.TaggedStruct("Answered", { choice: Schema.String, actor: Actor, at: Schema.String }),
	Schema.TaggedStruct("Expired", {}),
	/** the step ended another way (stopped, superseded) */
	Schema.TaggedStruct("Retired", { reason: Schema.String }),
])
export type ApprovalState = typeof ApprovalState.Type

/** The choice ⌘↵ picks: the one marked primary. */
export const primaryChoice = (choices: ReadonlyArray<ApprovalChoice>) =>
	choices.find((c) => c.primary === true)
/** The dismissing choice, drawn outlined: the one marked `dismiss`, or the first that isn't primary. */
export const dismissChoice = (choices: ReadonlyArray<ApprovalChoice>) =>
	choices.find((c) => c.dismiss === true) ?? choices.find((c) => c.primary !== true)
