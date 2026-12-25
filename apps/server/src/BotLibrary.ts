import type { BotLibrary } from "@kira/board/BotLibrary"
import type { MadePicture } from "@kira/board/BotPictures"
import type { BotChat } from "@kira/board/HostedBots"
import * as Effect from "effect/Effect"
import { hostWords } from "./Checkfu.ts"
import { isGone } from "./CodeRuns.ts"
import type { CheckfuError, makeCheckfu, SavedOutputs } from "./Checkfu.ts"

// The files a bot saved for its person over their conversations with it, read from the agents'
// host when asked and kept nowhere; and the pictures kira had made in them, which it keeps itself.
// Whose conversations is the caller's to say.

type Checkfu = Pick<Effect.Success<ReturnType<typeof makeCheckfu>>, "outputHistory">

/** How many conversations one answer reads. */
const LIBRARY_CHATS = 10
/** How many pages of one conversation's history are read: ten runs a page. */
const LIBRARY_PAGES = 20

/** What a conversation's runs saved, newest first, and whether there is more than was read. */
export const outputsKept = (
	checkfu: Checkfu,
	run: string,
): Effect.Effect<
	{ readonly saves: ReadonlyArray<SavedOutputs>; readonly more: boolean },
	CheckfuError
> =>
	Effect.gen(function* () {
		const saves: Array<SavedOutputs> = []
		let page: string | null = null
		for (let read = 0; read < LIBRARY_PAGES; read++) {
			const got: {
				readonly data: ReadonlyArray<SavedOutputs>
				readonly next_page: string | null
			} = yield* checkfu.outputHistory(run, page)
			saves.push(...got.data)
			page = got.next_page
			if (page === null) {
				break
			}
		}
		return { saves, more: page !== null }
	})

/** One of each `key`, the last of them: of saves newest first, the one that came first. */
const firstSaved = <A>(all: ReadonlyArray<A>, key: (one: A) => string): ReadonlyArray<A> => [
	...new Map(all.map((one) => [key(one), one])).values(),
]

const libraryOf = (checkfu: Checkfu, chat: BotChat) => {
	const from = { chat: chat.id, title: chat.title, bot: chat.bot }
	if (chat.run === null) {
		return Effect.succeed({ files: [], skipped: [], unread: [], gone: 0 })
	}
	return outputsKept(checkfu, chat.run).pipe(
		Effect.map(({ saves, more }) => ({
			files: firstSaved(
				saves.flatMap((save) =>
					save.files.map((file) => ({ ...from, ...file, turn: save.turn, at: save.at })),
				),
				(file) => `${file.name}\n${file.hash}`,
			).map(({ hash: _, ...file }) => file),
			skipped: firstSaved(
				saves.flatMap((save) => [
					...(save.reason === null
						? []
						: [{ ...from, path: null, reason: save.reason, turn: save.turn }]),
					...save.skipped.map((one) => ({ ...from, ...one, turn: save.turn })),
				]),
				(one) => (one.path === null ? `run ${one.turn}` : `${one.path}\n${one.reason}`),
			),
			unread: more
				? [{ ...from, why: "It is long, so the files of its first runs are not listed." }]
				: [],
			gone: 0,
		})),
		// one conversation that can't be read leaves the others' files listed, and is said by name
		Effect.catch((error) =>
			Effect.succeed({
				files: [],
				skipped: [],
				...(isGone(error)
					? { unread: [], gone: 1 }
					: { unread: [{ ...from, why: hostWords(error) }], gone: 0 }),
			}),
		),
	)
}

/** The library of these conversations, newest first, `LIBRARY_CHATS` of them from `start`. */
export const libraryFrom = (
	checkfu: Checkfu,
	/** the pictures made in a conversation */
	pictures: (chat: string) => ReadonlyArray<MadePicture>,
	chats: ReadonlyArray<BotChat>,
	start: number,
): Effect.Effect<BotLibrary> =>
	Effect.map(
		Effect.forEach(
			chats.slice(start, start + LIBRARY_CHATS),
			(chat) =>
				Effect.map(libraryOf(checkfu, chat), (read) => ({
					...read,
					files: [
						...read.files,
						// no run of the service's saved them
						...pictures(chat.id).map((picture) => ({
							chat: chat.id,
							title: chat.title,
							bot: chat.bot,
							turn: 0,
							...picture,
						})),
					],
				})),
			{ concurrency: 4 },
		),
		(read) => ({
			files: read.flatMap((one) => one.files).toSorted((a, b) => b.at - a.at),
			skipped: read.flatMap((one) => one.skipped),
			unread: read.flatMap((one) => one.unread),
			gone: read.reduce((sum, one) => sum + one.gone, 0),
			next: start + LIBRARY_CHATS < chats.length ? start + LIBRARY_CHATS : null,
		}),
	)
