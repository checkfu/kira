import { DOES_WORK } from "./People.ts"

/**
 * Whether a person may use a bot: it is theirs, its person shares it with everyone, or they are one
 * of the people its person chose. The one place this is decided, as a condition in a query that joins
 * `hosted_bots` as `h` and `bots` as `b`; `person` is how the query names them. That they are a
 * member, and that the bot is live, is for the query to ask beside it.
 */
export const reachedBy = (person: string): string =>
	`(b.owner = ${person} OR h.shared = 1 OR EXISTS (SELECT 1 FROM hosted_bot_people AS chosen WHERE chosen.bot = h.bot AND chosen.person = ${person}))`

/**
 * Whether a run in a person's chat with a bot is to be stopped, in a query as `reachedBy` has it: they
 * do no work here now, the bot is no longer here, or it is no longer theirs to use.
 */
export const isOver = (person: string): string =>
	`(NOT ${DOES_WORK(person)} OR b.connected = 0 OR NOT ${reachedBy(person)})`

/** Whether a turn in a chat of this person's is to be stopped: it is over, or its bot is paused. */
export const isHalted = (person: string): string => `(b.paused = 1 OR ${isOver(person)})`

/**
 * Whether a person may read their own chats with a bot, in a query as `reachedBy` has it: while it is
 * live, as they may use it; once it is retired or gone, as they could when it went, which the
 * database wrote down then (`hosted_bot_readers`).
 */
export const readBy = (person: string): string =>
	`(CASE WHEN b.connected = 1 THEN ${reachedBy(person)}
		ELSE (b.owner = ${person} OR EXISTS (SELECT 1 FROM hosted_bot_readers AS had WHERE had.bot = h.bot AND had.person = ${person})) END)`

/** Whether anyone but its person may use a bot, as a value in a query that has `hosted_bots` as `h`. */
export const USED_BY_OTHERS =
	"(h.shared = 1 OR EXISTS (SELECT 1 FROM hosted_bot_people AS chosen WHERE chosen.bot = h.bot))"
