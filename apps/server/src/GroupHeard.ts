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
 * The last moment a bot already knows of the group, on the agent service's clock: when it was last
 * sent words of the group (`lastText`), in a turn it remembers. 0 when it never was.
 */
export const knownUntil = (
	own: ReadonlyArray<SessionWords>,
	last: GroupListener["last"],
): number => {
	if (last === null) {
		return 0
	}
	const heard = own.findLast(
		(each) => each.by !== "bot" && !each.lost && each.text.trim() === last.text.trim(),
	)
	// one it was sent and lost: it knows what came before that, which is all there is to go by
	const lost = own.some((each) => each.lost)
	return heard?.at ?? (lost ? 0 : last.at)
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

/**
 * What to tell a bot of its group with the next message to it. Where some of it may have come from
 * outside, the bot has then been handed such words, and is marked so for the day, as when it reads
 * them at the door.
 */
export const groupHeard = (
	board: Board,
	checkfu: Pick<Checkfu, "words">,
	{ bot, run, last, others }: GroupListener,
	person: string,
	at: number,
): Effect.Effect<ReadonlyArray<Told>> =>
	Effect.gen(function* () {
		const read = (session: string) =>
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
		const [own, theirs] = yield* Effect.all(
			[
				run === null ? Effect.succeed([]) : read(run),
				Effect.forEach(
					others,
					(other) =>
						Effect.map(read(other.run), (words) => ({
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
		const words = saidSince(heard, knownUntil(own ?? [], last))
		const unread = theirs.flatMap((each) => (each.words === null ? [each.name] : []))
		const from = words.find((each) => each.outside)
		if (from !== undefined) {
			board.bots.mark(bot, at, `words from outside, in what ${from.by} said in a group`)
		}
		return words.length === 0 && unread.length === 0 ? [] : [{ _tag: "GroupSaid", words, unread }]
	})
