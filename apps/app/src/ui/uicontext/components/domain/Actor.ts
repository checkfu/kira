import { Schema } from "effect"

// Actor: whoever did something. One shape everywhere a thing is authored or performed: a comment's
// author, an activity entry, an audit row, a thread message, an approval's requester and answerer.
// The field that holds it is always `actor`; an agent acting for a person also carries
// `onBehalfOf`, another Actor.

export const ActorKind = /* @__PURE__ */ Schema.Literals([
	"person",
	"agent",
	"routine",
	"integration",
	"system",
])
export type ActorKind = typeof ActorKind.Type

export const Actor = /* @__PURE__ */ Schema.Struct({
	id: Schema.String,
	name: Schema.String,
	kind: ActorKind,
	/** a page about them, or the run, routine or integration */
	href: Schema.optional(Schema.String),
	/** their picture's URL (a profile photo): their avatar shows it in place of the initials */
	image: Schema.optional(Schema.String),
})
export type Actor = typeof Actor.Type

/** True for anything that isn't a person: agents, routines, integrations and the system. */
export const isAgentLike = (actor: Pick<Actor, "kind">) => actor.kind !== "person"

/** Someone (a person or an agent account) who belongs to a workspace, with the app's role code. */
export const Member = /* @__PURE__ */ Schema.Struct({
	...Actor.fields,
	email: Schema.optional(Schema.String),
	/** the app's own role code ("owner", "admin", "member", …) */
	role: Schema.String,
})
export type Member = typeof Member.Type

/** Who did something, for whom, through what and who approved it: what Attribution draws. */
export const AttributionData = /* @__PURE__ */ Schema.Struct({
	/** what happened, as a past-tense verb: "Sent", "Posted", "Edited". Leave out for a plain byline. */
	action: Schema.optional(Schema.String),
	/** who did it */
	actor: Actor,
	/** the person an agent or routine acted for */
	onBehalfOf: Schema.optional(Actor),
	/** the tool or place it went through: "the API", "#support", "MCP" */
	via: Schema.optional(Schema.String),
	approvedBy: Schema.optional(Actor),
	/** an ISO timestamp; shown in the reader's locale */
	at: Schema.optional(Schema.String),
	/** a link back to where it came from (the source thread, the run) */
	href: Schema.optional(Schema.String),
	hrefLabel: Schema.optional(Schema.String),
})
export type AttributionData = typeof AttributionData.Type
