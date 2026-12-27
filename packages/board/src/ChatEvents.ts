import { botsIn } from "./BotMentions.ts"
import { mentionsIn } from "./Notices.ts"
import type { Member } from "./Notices.ts"

// What a condition may ask of a message that its row does not keep by itself: whether it is a reply,
// whether it names anybody, and whom. Worked out from the row whenever one is read for an
// automation, so a change being heard and a try's sample are judged alike.

/** A message's own words and place, as far as these read them. */
type MessageRow = Readonly<Record<string, string | number | null>>

/** Who some words name: the people by email, then the bots by id. */
const namedIn = (
	record: MessageRow,
	members: ReadonlyArray<Member>,
	body = String(record["body"] ?? ""),
): ReadonlyArray<string> => [
	...mentionsIn(body, members, record["home_type"] === "channel"),
	...botsIn(body),
]

const withMentions = (record: MessageRow, mentions: ReadonlyArray<string>) => ({
	...record,
	reply: (record["parent"] ?? null) === null ? 0 : 1,
	mentioned: mentions.length === 0 ? 0 : 1,
	mentions: JSON.stringify(mentions),
})

/**
 * A message's row with what it says: `reply` and `mentioned`, kept as a yes or no is, and
 * `mentions`, the people by email and the bots by id, kept as a list is.
 */
export const withMessageFacts = (record: MessageRow, members: ReadonlyArray<Member>) =>
	withMentions(record, namedIn(record, members))

/**
 * The same of a message just edited, as far as the edit is news: it mentions only whom none of its
 * earlier words did, as a bot is told once of a message that names it.
 */
export const withNewMentions = (
	record: MessageRow,
	earlier: ReadonlyArray<string>,
	members: ReadonlyArray<Member>,
) => {
	const before = new Set(earlier.flatMap((body) => namedIn(record, members, body)))
	return withMentions(
		record,
		namedIn(record, members).filter((each) => !before.has(each)),
	)
}
