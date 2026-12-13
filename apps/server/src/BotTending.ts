import type { Board } from "@kira/board/Board"
import { digestOf, newHookSecret } from "@kira/board/HookSecret"
import type { HostedBotWork, KeyWanted, UnstartedChat } from "@kira/board/HostedBots"
import * as Clock from "effect/Clock"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import type { BotOnHost, Checkfu } from "./Checkfu.ts"
import { recovering } from "./Recover.ts"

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

/** What a bot, or a teammate's key to one, says when Kira can't tell where its door is. */
const NO_DOOR =
	"Kira couldn't tell where its door is, so the bot has no way back in. Make it from the deployed app."

/**
 * Whether the host answered that it doesn't know what was named: an agent, a vault. Its own ids
 * are named only once it made them, so that is a host replaced or emptied, never a typo.
 */
const forgotten = (error: { readonly _tag: string; readonly status?: number }) =>
	error._tag === "CheckfuError" && error.status === 404

/** What its person is told when the host's answer could not be kept: a fault of Kira's, not the host's. */
export const UNKEPT = "Kira couldn't keep what the host answered. Try again."

/**
 * A job that died: the host may have done its part while the board threw on keeping it. That
 * is logged, and kept on the row as a failure, so its person sees it and can try again
 * (the host is asked under the same key, so nothing is made twice). Answers whether the row
 * was settled: when even that could not be kept, nothing more is asked of the host now.
 */
const orRecorded =
	(what: string, fail: (why: string, at: number) => void) =>
	(job: Effect.Effect<void>): Effect.Effect<boolean> =>
		job.pipe(
			Effect.as(true),
			Effect.catchCause((cause) =>
				Effect.gen(function* () {
					yield* Effect.logError(what, cause)
					const at = yield* Clock.currentTimeMillis
					return yield* Effect.sync(() => {
						fail(UNKEPT, at)
						return true
					}).pipe(recovering(`${what}, and that could not be kept either`, false))
				}),
			),
		)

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
	checkfu:
		| Pick<Checkfu, "makeBot" | "updateBot" | "startChat" | "makeTeammateKey" | "dropVault">
		| undefined,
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
		again: work.bot.remadeAt,
	})

	const tendBot = (work: HostedBotWork): Effect.Effect<boolean> =>
		Effect.gen(function* () {
			const id = work.bot.id
			if (work.agent !== null) {
				const agent = work.agent
				yield* checkfu.updateBot(agent, onHost(work)).pipe(
					Effect.timeout(ASK_FOR),
					Effect.andThen(Effect.sync(() => board.hosted.heard(id, work.asOf))),
					// the host no longer knows its agent: it lets go of what it held there, and the
					// next look makes it again, as new
					Effect.catchIf(forgotten, () =>
						Effect.flatMap(Clock.currentTimeMillis, (at) =>
							Effect.sync(() => {
								board.hosted.hostLost(id, agent, at)
							}),
						),
					),
				)
				return
			}
			if (work.door === null) {
				const at = yield* Clock.currentTimeMillis
				board.hosted.failed(id, NO_DOOR, at)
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
			orRecorded(`bots: tending ${work.bot.id} died`, (why, at) =>
				board.hosted.failed(work.bot.id, why, at),
			),
		)

	/**
	 * A teammate's key to a bot its person shares, made like the bot's own: a fresh key in a vault
	 * of the teammate's on the host, its digest on the board. The host is told the key row's life,
	 * which is nothing of the teammate's address: a key asked for again after the last one went is a
	 * new vault, so dropping the old one never takes the new key with it.
	 */
	const makeKey = (wanted: KeyWanted): Effect.Effect<boolean> =>
		Effect.gen(function* () {
			if (wanted.door === null) {
				const at = yield* Clock.currentTimeMillis
				board.hosted.keyFailed(wanted.bot, wanted.person, NO_DOOR, at)
				return
			}
			const key = `kbt_${(yield* newHookSecret).secret}`
			const keyDigest = yield* digestOf(key)
			const vault = yield* checkfu
				.makeTeammateKey({ kiraId: wanted.bot, name: wanted.name }, wanted.life, wanted.door, key)
				.pipe(Effect.timeout(ASK_FOR))
			board.hosted.keyMade(wanted.bot, wanted.person, { vault, keyDigest })
		}).pipe(
			Effect.catch((error) =>
				Effect.flatMap(Clock.currentTimeMillis, (at) =>
					Effect.sync(() =>
						board.hosted.keyFailed(wanted.bot, wanted.person, failureOf(error), at),
					),
				),
			),
			orRecorded(`bots: a teammate's key to ${wanted.bot} died`, (why, at) =>
				board.hosted.keyFailed(wanted.bot, wanted.person, why, at),
			),
		)

	/** A vault whose key went with what it stood on: deleted on the host, then let go here. */
	const dropVault = (vault: string): Effect.Effect<boolean> =>
		Effect.suspend(() => checkfu.dropVault(vault)).pipe(
			Effect.timeout(ASK_FOR),
			Effect.andThen(Effect.sync(() => board.hosted.vaultDropped(vault))),
			Effect.as(true),
			// the host down: the vault stays queued, and is asked about at the next change
			Effect.catch((error) =>
				Effect.as(Effect.logWarning(`bots: dropping a vault: ${failureOf(error)}`), false),
			),
		)

	const startChat = (waiting: UnstartedChat): Effect.Effect<boolean> =>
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
					files: waiting.files,
				})
				.pipe(Effect.timeout(ASK_FOR))
			const at = yield* Clock.currentTimeMillis
			board.hosted.attach(waiting.chat.id, run, at)
		}).pipe(
			// the host no longer knows its bot's agent or vault: the bot is made again, and the chat
			// waits for it, unfailed. Forgotten again soon after, the bot fails and says so
			Effect.catchIf(forgotten, () =>
				Effect.flatMap(Clock.currentTimeMillis, (at) =>
					Effect.sync(() => {
						board.hosted.hostLost(waiting.chat.bot, waiting.agent, at)
					}),
				),
			),
			Effect.catch((error) =>
				Effect.flatMap(Clock.currentTimeMillis, (at) =>
					Effect.sync(() => board.hosted.failChat(waiting.chat.id, failureOf(error), at)),
				),
			),
			orRecorded(`bots: starting the chat ${waiting.chat.id} died`, (why, at) =>
				board.hosted.failChat(waiting.chat.id, why, at),
			),
		)

	const tend: Effect.Effect<void> = Effect.sync(() => {
		const jobs = [
			...board.hosted.work().map((work) => [`bot:${work.bot.id}`, tendBot(work)] as const),
			...board.hosted
				.unstarted(BOTS_A_TEND)
				.map((waiting) => [`chat:${waiting.chat.id}`, startChat(waiting)] as const),
			...board.hosted
				.keysWanted(BOTS_A_TEND)
				.map((wanted) => [`key:${wanted.bot}:${wanted.person}`, makeKey(wanted)] as const),
			...board.hosted
				.vaultsGone(BOTS_A_TEND)
				.map((vault) => [`vault:${vault}`, dropVault(vault)] as const),
		]
			.filter(([key]) => !busy.has(key))
			.slice(0, Math.max(0, BOTS_A_TEND - busy.size))
		for (const [key, job] of jobs) {
			busy.add(key)
			later(
				job.pipe(
					Effect.ensuring(Effect.sync(() => busy.delete(key))),
					// a bot made is chats that can start: look again, with nothing else changed. Not
					// after a job whose row could not be settled: it would be asked again at once.
					Effect.flatMap((settled) =>
						settled
							? Effect.andThen(
									after,
									Effect.suspend(() => tend),
								)
							: Effect.void,
					),
				),
			)
		}
	})
	return tend
}
