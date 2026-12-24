import type { Board } from "@kira/board/Board"
import type { KeptOnHost } from "@kira/board/HostedBots"
import * as Effect from "effect/Effect"
import type { makeCheckfu } from "./Checkfu.ts"

// The files a bot keeps for one person that are not text. The agent service holds no folder for
// them: the bot saves them as outputs, under one name, and kira gives the newest of each path to the
// next conversation, to read. The text files are in a folder of the service's (BotTending.ts).

type Checkfu = Pick<Effect.Success<ReturnType<typeof makeCheckfu>>, "keptOutputs">

/** How many files the service places in one session, those a person attached among them. */
const FILES_A_SESSION = 32
/** How many bytes of kept files a conversation starts with. */
const BYTES_A_SESSION = 200 * 1024 * 1024
/** Where the bot finds them, in the session's uploads. */
const KEPT_UPLOADS = "kept"
/** A longer path than the service places is left out, and stays listed. */
const PATH_MOST = 200

/**
 * What a bot keeps for a person, brought up to date with what it saved in their last conversations.
 * One that can't be read leaves what was known of it.
 */
export const gatherKept = (
	board: Board,
	checkfu: Checkfu,
	bot: string,
	person: string,
): Effect.Effect<ReadonlyArray<KeptOnHost>> =>
	Effect.forEach(
		board.hosted.runsWith(bot, person),
		(run) =>
			checkfu.keptOutputs(run).pipe(
				Effect.catch((error) =>
					Effect.as(
						Effect.logWarning("bots: what a session saved to keep could not be read", {
							run,
							why: error.message,
						}),
						[],
					),
				),
			),
		{ concurrency: 5 },
	).pipe(
		Effect.map((read) => {
			board.hosted.keptSeen(bot, person, read.flat())
			return board.hosted.keptOf(bot, person)
		}),
	)

const inside = (path: string, other: string) =>
	path.startsWith(`${other}/`) || other.startsWith(`${path}/`)

/**
 * Those a conversation starts with, newest first, beside the files its person attached: as many as
 * the service places. It refuses a session where one path is a file and also another's folder, so
 * the newer of two such paths is given.
 */
export const keptToGive = (
	kept: ReadonlyArray<KeptOnHost>,
	attached: number,
): ReadonlyArray<{ readonly file: string; readonly path: string }> => {
	const given: Array<KeptOnHost> = []
	let bytes = 0
	for (const one of kept) {
		if (
			given.length < FILES_A_SESSION - attached &&
			bytes + one.size <= BYTES_A_SESSION &&
			one.path.length <= PATH_MOST &&
			!given.some((each) => inside(each.path, one.path))
		) {
			given.push(one)
			bytes += one.size
		}
	}
	return given.map(({ file, path }) => ({ file, path: `${KEPT_UPLOADS}/${path}` }))
}
