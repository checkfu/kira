import { botsIn } from "./BotMentions.ts"
import { mentionsIn } from "./Notices.ts"
import type { Member } from "./Notices.ts"

// What a condition may ask of a message that its row does not keep by itself: whether it is a reply,
// whether it names anybody, and whom. Worked out from the row whenever one is read for an
// automation, so a change being heard and a try's sample are judged alike.

/** A message's own words and place, as far as these read them. */
type MessageRow = Readonly<Record<string, string | number | null>>

/**
 * A message's row with what it says: `reply` and `mentioned`, kept as a yes or no is, and
 * `mentions`, the people by email and the bots by id, kept as a list is.
 */
export const withMessageFacts = (
	record: MessageRow,
	members: ReadonlyArray<Member>,
): MessageRow => {
	const body = String(record["body"] ?? "")
	const mentions = [...mentionsIn(body, members), ...botsIn(body)]
	return {
		...record,
		reply: (record["parent"] ?? null) === null ? 0 : 1,
		mentioned: mentions.length === 0 ? 0 : 1,
		mentions: JSON.stringify(mentions),
	}
}
