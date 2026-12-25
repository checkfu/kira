import { Schema } from "effect"

// The conversations someone had with a coding agent on their own machine, in the agent's own tool, as
// that agent lists them there. Read as its owner asks and kept nowhere: one is the workspace's to read
// only once they go on from it in kira.

/** The most one agent's are listed: the ones last spoken in. */
export const CONVERSATIONS_MOST = 50

/** A conversation's name with its agent: opaque, and never part of a path or a command. */
export const ConversationId = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200))

export const MachineConversation = Schema.Struct({
	id: ConversationId,
	/** the agent's name for it; null for one it gave none */
	title: Schema.NullOr(Schema.String.check(Schema.isMaxLength(200))),
	/** when it was last spoken in, in milliseconds; null where the agent does not say */
	at: Schema.NullOr(Schema.Int),
})
export type MachineConversation = typeof MachineConversation.Type

/** What came of asking a machine for them, in the folder it keeps for a project. */
export const MachineConversations = Schema.Union([
	/** last spoken in first */
	Schema.TaggedStruct("Listed", {
		folder: Schema.String,
		conversations: Schema.Array(MachineConversation).check(Schema.isMaxLength(CONVERSATIONS_MOST)),
	}),
	/** the project has no folder there yet, or one that won't do */
	Schema.TaggedStruct("NoFolder", {}),
	/** this agent can't list its conversations, or can't open one again */
	Schema.TaggedStruct("CantList", {}),
	/** the agent did not start or did not answer, in words for its person */
	Schema.TaggedStruct("Failed", { why: Schema.String.check(Schema.isMaxLength(1000)) }),
])
export type MachineConversations = typeof MachineConversations.Type
