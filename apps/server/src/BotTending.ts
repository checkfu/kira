import type { Board } from "@kira/board/Board"
import { digestOf, newHookSecret } from "@kira/board/HookSecret"
import type { HostedBotWork, UnstartedChat } from "@kira/board/HostedBots"
import * as Clock from "effect/Clock"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import type { BotOnHost, Checkfu } from "./Checkfu.ts"

/** How many bots, and chats, one look at the board may ask the host about. */
export const BOTS_A_TEND = 5

/** How long the host may take to make a bot, or start a chat, before it counts as unreachable. */
const ASK_FOR = Duration.seconds(45)

/** What the host answered, in words its person can read. */
const failureOf = (error: { readonly _tag: string; readonly message?: string }) =>
	error._tag === "CheckfuError"
		? `The host answered: ${error.message ?? "an error"}`
		: error._tag === "TimeoutError"
			? "The host didn't answer in time."
			: "The host couldn't be reached."

/**
 * Keeps the host in step with the bots that live in Kira, read after every change like the runs
 * of coding sessions are. A bot that is new is made on the host, with a fresh key for the door that
 * only the host keeps (the board keeps its digest); a bot whose instructions changed has the host
 * told. A chat whose bot is ready has its run started. What the host answers is kept on the bot or
 * the chat; a refusal waits for its person to try again, so a host that is down is not asked on
 * every change.
 */
export const makeBotTending = (
	board: Board,
	checkfu: Pick<Checkfu, "makeBot" | "updateBot" | "startChat"> | undefined,
	later: (work: Effect.Effect<void>) => void,
	after: Effect.Effect<void> = Effect.void,
) => {
	if (checkfu === undefined) {
		return Effect.void
	}
	const busy = new Set<string>()
	const onHost = (work: HostedBotWork): BotOnHost => ({
		kiraId: work.bot.id,
		name: work.bot.name,
		instructions: work.bot.instructions,
		model: work.bot.model,
		person: board.people.get(work.bot.owner)?.name ?? work.bot.owner,
	})

	const tendBot = (work: HostedBotWork): Effect.Effect<void> =>
		Effect.gen(function* () {
			const id = work.bot.id
			if (work.agent !== null) {
				yield* checkfu.updateBot(work.agent, onHost(work)).pipe(Effect.timeout(ASK_FOR))
				board.hosted.heard(id, work.asOf)
				return
			}
			if (work.door === null) {
				const at = yield* Clock.currentTimeMillis
				board.hosted.failed(
					id,
					"Kira couldn't tell where its door is, so the bot has no way back in. Make it from the deployed app.",
					at,
				)
				return
			}
			// 32 random bytes, marked as a bot's key; the board keeps the digest of the key as sent
			const key = `kbt_${(yield* newHookSecret).secret}`
			const keyDigest = yield* digestOf(key)
			const made = yield* checkfu
				.makeBot(onHost(work), work.door, key)
				.pipe(Effect.timeout(ASK_FOR))
			const at = yield* Clock.currentTimeMillis
			board.hosted.made(id, { ...made, keyDigest }, at)
		}).pipe(
			Effect.catch((error) =>
				Effect.flatMap(Clock.currentTimeMillis, (at) =>
					Effect.sync(() => board.hosted.failed(work.bot.id, failureOf(error), at)),
				),
			),
		)

	const startChat = (waiting: UnstartedChat): Effect.Effect<void> =>
		Effect.gen(function* () {
			const run = yield* checkfu
				.startChat({
					kiraId: waiting.chat.id,
					// a chat's run is asked for once: the same attempt again is the same session
					attempt: `kira-chat-${waiting.chat.id}`,
					agent: waiting.agent,
					vault: waiting.vault,
					title: waiting.chat.title,
					text: waiting.first,
				})
				.pipe(Effect.timeout(ASK_FOR))
			const at = yield* Clock.currentTimeMillis
			board.hosted.attach(waiting.chat.id, run, at)
		}).pipe(
			Effect.catch((error) =>
				Effect.flatMap(Clock.currentTimeMillis, (at) =>
					Effect.sync(() => board.hosted.failChat(waiting.chat.id, failureOf(error), at)),
				),
			),
		)

	const tend: Effect.Effect<void> = Effect.sync(() => {
		const jobs = [
			...board.hosted.work().map((work) => [`bot:${work.bot.id}`, tendBot(work)] as const),
			...board.hosted
				.unstarted(BOTS_A_TEND)
				.map((waiting) => [`chat:${waiting.chat.id}`, startChat(waiting)] as const),
		]
			.filter(([key]) => !busy.has(key))
			.slice(0, Math.max(0, BOTS_A_TEND - busy.size))
		for (const [key, job] of jobs) {
			busy.add(key)
			later(
				job.pipe(
					Effect.ensuring(Effect.sync(() => busy.delete(key))),
					Effect.andThen(after),
					// a bot made is chats that can start: look again, with nothing else changed
					Effect.andThen(Effect.suspend(() => tend)),
				),
			)
		}
	})
	return tend
}
