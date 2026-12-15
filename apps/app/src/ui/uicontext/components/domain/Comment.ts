import { Schema } from "effect"
import { Range } from "./TextRange.ts"
import { Message } from "./Message.ts"

// Comments and their reactions, with no host: each host draws them its own way.

export const Reaction = /* @__PURE__ */ Schema.Struct({
	emoji: Schema.String,
	count: Schema.Number,
	/** the reader reacted with this one */
	mine: Schema.Boolean,
	/** who reacted, for the chip's tooltip: "Ada, Ben and Scout" */
	names: Schema.optional(Schema.Array(Schema.String)),
})
export type Reaction = typeof Reaction.Type

/** A comment is a Message (its actor, body, ISO time, and for an agent the person it acted for). */
export const Comment = /* @__PURE__ */ Schema.Struct({
	...Message.fields,
	/** the reader wrote it: they may edit and delete it */
	mine: Schema.optional(Schema.Boolean),
	/** an agent is still writing it */
	streaming: Schema.optional(Schema.Boolean),
	/** emoji reactions, with counts and whether the reader reacted */
	reactions: Schema.optional(Schema.Array(Reaction)),
})
export type Comment = typeof Comment.Type

export const CommentThread = /* @__PURE__ */ Schema.Struct({
	id: Schema.String,
	/** the text the discussion is about, quoted above it */
	quote: Schema.optional(Schema.String),
	resolved: Schema.optional(Schema.Boolean),
	/** what the discussion settled, in a line or two; a resolved thread shows it while folded */
	summary: Schema.optional(Schema.String),
	comments: Schema.Array(Comment),
})
export type CommentThread = typeof CommentThread.Type

/** A discussion on a range of the text. */
export const EditorComment = /* @__PURE__ */ Schema.Struct({
	id: Schema.String,
	range: Range,
	/** how many comments the thread has, shown on its bubble */
	count: Schema.optional(Schema.Number),
	/** resolved threads keep no highlight */
	resolved: Schema.optional(Schema.Boolean),
})
export type EditorComment = typeof EditorComment.Type

/** The picker's choices: a short, calm set that covers what a team says with a reaction. */
export const REACTION_CHOICES = [
	"👍",
	"❤️",
	"🎉",
	"👀",
	"✅",
	"🙏",
	"😄",
	"🚀",
	"🔥",
	"💯",
	"🤔",
	"👎",
] as const

/** The reactions after the reader toggles `emoji`: the pure update an app applies optimistically. */
export const toggleReaction = (
	reactions: ReadonlyArray<Reaction>,
	emoji: string,
	on: boolean,
	me?: string,
): ReadonlyArray<Reaction> => {
	const found = reactions.find((r) => r.emoji === emoji)
	if (found === undefined) {
		return on
			? [
					...reactions,
					{ emoji, count: 1, mine: true, ...(me === undefined ? {} : { names: [me] }) },
				]
			: reactions
	}
	if (found.mine === on) {
		return reactions
	}
	return reactions.flatMap((r) => {
		if (r.emoji !== emoji) {
			return r
		}
		const count = r.count + (on ? 1 : -1)
		const names =
			r.names === undefined || me === undefined
				? {}
				: { names: on ? [...r.names, me] : r.names.filter((n) => n !== me) }
		return count > 0 ? { ...r, mine: on, count, ...names } : []
	})
}

const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 })
/** A chip's count, short enough for a chip: 1.2K past a thousand. The label keeps the exact number. */
export const compactCount = (n: number) => (n < 1000 ? String(n) : compact.format(n))
