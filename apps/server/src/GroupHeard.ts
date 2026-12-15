import type { Board } from "@kira/board/Board"
import type { GroupListener } from "@kira/board/BotGroups"
import * as Effect from "effect/Effect"
import type { Checkfu, SessionWords } from "./Checkfu.ts"
import { faultOf } from "./HostWhy.ts"
import type { GroupWords, Told } from "./ToldWith.ts"

// A group is one conversation, though each of its bots talks in a chat of its own. So a bot that is
// written to is told what was said there since it last spoke: what the person wrote to the others,
// and what they answered, as the agent service has it. Nothing of it is kept in Kira.

/** How long a message waits for what the others said: past it, it goes and says so. */
const READ_MOST = "4 seconds"

/**
 * The last moment a bot already knows of the group, on the agent service's clock: when it last had
 * words of the group in a turn it remembers. They are looked for in its own session, since a send
 * that failed leaves a line in the group and reached nobody. 0 when it has had none.
 */
export const knownUntil = (
	/** what was said in its own session; null when that could not be read */
	own: ReadonlyArray<SessionWords> | null,
	sent: GroupListener["sent"],
): number => {
	if (own === null) {
		return sent.at(-1)?.at ?? 0
	}
	const texts = new Set(sent.map((each) => each.text.trim()))
	return (
		own.findLast((each) => each.by !== "bot" && !each.lost && texts.has(each.text.trim()))?.at ?? 0
	)
}

/** What was said in the other chats after that moment, in the order it was said. */
export const saidSince = (
	others: ReadonlyArray<{
		readonly name: string
		readonly outside: boolean
		readonly words: ReadonlyArray<SessionWords>
	}>,
	since: number,
): ReadonlyArray<GroupWords> =>
	others
		.flatMap(({ name, outside, words }) =>
			words.flatMap((each) =>
				each.at <= since || each.text.trim() === "" || each.by === "kira"
					? []
					: [
							{
								at: each.at,
								by: each.by === "person" ? "Your person" : name,
								to: each.by === "person" ? name : null,
								text: each.text,
								outside: each.by === "bot" && outside,
							},
						],
			),
		)
		.toSorted((one, two) => one.at - two.at)
		.map(({ by, to, text, outside }) => ({ by, to, text, outside }))

/** What was said in a session; null, and logged, when it can't be read in time. */
const wordsIn = (checkfu: Pick<Checkfu, "words">, session: string) =>
	checkfu.words(session).pipe(
		Effect.timeout(READ_MOST),
		Effect.catch((error) =>
			Effect.as(
				Effect.logWarning("groups: what was said could not be read", {
					session,
					...faultOf(error),
				}),
				null,
			),
		),
	)

/**
 * What to tell a bot of its group with the next message to it. Where some of it may have come from
 * outside, the bot has then been handed such words, and is marked so for the day, as when it reads
 * them at the door.
 */
export const groupHeard = (
	board: Board,
	checkfu: Pick<Checkfu, "words">,
	{ bot, run, sent, others }: GroupListener,
	person: string,
	at: number,
): Effect.Effect<ReadonlyArray<Told>> =>
	Effect.gen(function* () {
		const [own, theirs] = yield* Effect.all(
			[
				run === null ? Effect.succeed([]) : wordsIn(checkfu, run),
				Effect.forEach(
					others,
					(other) =>
						Effect.map(wordsIn(checkfu, other.run), (words) => ({
							name: other.name,
							outside: board.bots.writesOutside(other.bot, person, at),
							words,
						})),
					{ concurrency: "unbounded" },
				),
			],
			{ concurrency: 2 },
		)
		const heard = theirs.flatMap(({ words, ...each }) =>
			words === null ? [] : [{ ...each, words }],
		)
		const words = saidSince(heard, knownUntil(own, sent))
		const unread = theirs.flatMap((each) => (each.words === null ? [each.name] : []))
		const from = words.find((each) => each.outside)
		if (from !== undefined) {
			board.bots.mark(bot, at, `words from outside, in what ${from.by} said in a group`)
		}
		return words.length === 0 && unread.length === 0 ? [] : [{ _tag: "GroupSaid", words, unread }]
	})
