import { Message as StoredMessage } from "@kira/board/Messages"
import { Effect, Schema } from "effect"
import { mentionablesOf, typedMentions } from "../Mentions.ts"
import { menuMoved, NameMenu, namingWith, thingsNamed } from "../Naming.ts"
import type { NamingReads } from "../Naming.ts"
import { insertNamed, mentionMatches } from "../ui/uicontext/components/Mention.ts"
import { personOffered } from "../ui/uicontext/components/MentionMenu.ts"
import type { NameOffered } from "../ui/uicontext/components/MentionMenu.ts"
import type { Message } from "./Messages.ts"

// The box a posted message is rewritten in: its words, its caret, and what "@" and "#" offer at it,
// the same names as the box a new message is written in.

const PUT_AWAY: NameMenu = { _tag: "Dismissed" }

/**
 * The message being rewritten and its words as typed. `sending` once they are on their way: the box
 * stays, holding them, until the board has kept them. A write that fails leaves them there with
 * why, to send again or copy.
 */
export const Editing = Schema.Struct({
	id: Schema.String,
	/** The stored words when editing began, before mentions were shown as names. */
	was: Schema.String,
	body: Schema.String,
	/** The row that holds the editor while its channel reads back to it. */
	channelRow: Schema.optional(StoredMessage),
	sending: Schema.optional(Schema.Boolean),
	/** where its caret is; null, after its last word */
	caret: Schema.NullOr(Schema.Int).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	/** the names offered: put away as the box opens, so Enter saves one that ends in a name */
	menu: NameMenu.pipe(Schema.withDecodingDefaultKey(Effect.succeed(PUT_AWAY))),
})
export type Editing = typeof Editing.Type

export const editingOf = (
	{ id, body }: Pick<Message, "id" | "body">,
	people: Parameters<typeof typedMentions>[1],
	inChannel: boolean,
): Editing => ({
	id,
	was: body,
	body: typedMentions(body, people, inChannel),
	caret: null,
	menu: PUT_AWAY,
})

/** What is being named at the box's caret: null when nothing is, or no box is open. */
export const namingOf = (editing: Editing | null) =>
	editing === null || editing.sending === true
		? null
		: namingWith(editing.menu, editing.body, editing.caret)

/** What the box offers for it: people first after "@", things first after "#". */
export const offeredTo = (
	reads: NamingReads,
	people: Parameters<typeof mentionablesOf>[0],
	editing: Editing | null,
	/** in a channel, "@channel" and "@here" are offered too */
	inChannel = false,
): ReadonlyArray<NameOffered> => {
	const naming = namingOf(editing)
	if (naming === null) {
		return []
	}
	const members = mentionMatches(mentionablesOf(people, inChannel), naming.query).map(personOffered)
	const things = thingsNamed(reads, naming.query, "key")
	return naming.mark === "#" ? [...things, ...members] : [...members, ...things]
}

export const movedIn = (editing: Editing, by: number, count: number): Editing => ({
	...editing,
	menu: menuMoved(editing.menu, by, count),
})

export const putAway = (editing: Editing): Editing => ({ ...editing, menu: PUT_AWAY })

/** The words with a name offered put in where it was being typed, the caret after it. */
export const takenIn = (editing: Editing, offered: NameOffered): Editing => {
	const next = insertNamed(editing.body, editing.caret, offered.text)
	return { ...editing, body: next.text, caret: next.caret, menu: PUT_AWAY }
}
