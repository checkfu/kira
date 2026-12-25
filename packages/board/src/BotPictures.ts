import { Schema } from "effect"
import { shortOf } from "./BotTasks.ts"
import { dollars } from "./BotBudgets.ts"
import type { BotBudgets } from "./BotBudgets.ts"
import type { HostedBots } from "./HostedBots.ts"
import { botCalled } from "./HostedBotTypes.ts"
import { emailOf } from "./People.ts"
import { PICTURE_MODEL, PICTURES_A_DAY, PictureQuality, PictureShape } from "./Pictures.ts"
import type { MadeBy, PictureAsk } from "./Pictures.ts"
import { refusal } from "./Refused.ts"
import { rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import { workingIn } from "./WorkingIn.ts"
import type { Actor } from "./Values.ts"

// The pictures bots make. A bot asks for one from its conversation; the server asks the image service
// for it with the workspace's own key (PictureMaking.ts), and it is kept as a file of the conversation.
//
// It costs money, so the most it can cost is counted against the bot's monthly limit from the moment it
// is asked for (BotBudgets.ts), until the service says what it did cost. The service is asked for each
// once: where its answer was lost, what it may have cost stays counted, and nothing asks again.

/** How long the service may take before its answer is taken as lost. */
const LOST_AFTER = 10 * 60_000
/**
 * What is set aside for the picture itself at each quality, in millionths of a dollar: twice what the
 * service lists for its dearest shape, a square, or more. It publishes no most.
 */
const PICTURE_MOST: Readonly<Record<PictureQuality, number>> = {
	low: 50_000,
	medium: 90_000,
	high: 110_000,
}
/** What a token of the words costs, in millionths of a dollar. */
const WORD_TOKEN = 5
/** What is set aside for one: the picture, and its words at a token a byte, which no words come to. */
const mostOf = ({ prompt, quality }: PictureAsk): number =>
	PICTURE_MOST[quality] + new TextEncoder().encode(prompt).length * WORD_TOKEN

/** The picture a key asks for: the same key is the same picture. */
const pictureId = (key: string) => `picture_${shortOf(key)}`

const PictureRow = Schema.Struct({
	id: Schema.String,
	/** null once its conversation was deleted */
	session: Schema.NullOr(Schema.String),
	bot: Schema.String,
	person: Schema.String,
	name: Schema.String,
	prompt: Schema.String,
	shape: PictureShape,
	quality: PictureQuality,
	model: Schema.String,
	/** `unsure`: the service was asked, and what came of it is not known */
	state: Schema.Literals(["asked", "making", "made", "refused", "unsure"]),
	/** what it cost; until that is known, the most it can */
	micros: Schema.Int,
	why: Schema.NullOr(Schema.String),
	blob: Schema.NullOr(Schema.String),
	size: Schema.Int,
	at: Schema.Int,
})
export type BotPicture = typeof PictureRow.Type
const COLUMNS =
	"id, session, bot, person, name, prompt, shape, quality, model, state, micros, why, blob, size, at"

/** A picture that was made, as a file of its conversation. */
export interface MadePicture {
	readonly id: string
	readonly name: string
	readonly size: number
	readonly at: number
	readonly made: MadeBy
}

/** A command's words as the picture they ask for, with what they leave out filled in. */
export const pictureAskOf = (given: {
	readonly name: string
	readonly prompt: string
	readonly shape?: PictureShape | undefined
	readonly quality?: PictureQuality | undefined
}): PictureAsk => ({
	name: `${given.name.trim()}.png`,
	prompt: given.prompt.trim(),
	shape: given.shape ?? "square",
	quality: given.quality ?? "medium",
})

/** What the bot that asked is told of it, in words it can pass on. */
export const pictureSaid = (picture: BotPicture): string => {
	switch (picture.state) {
		case "asked":
		case "making":
			return `"${picture.name}" is being made. Your person sees it in this conversation when it is ready. Don't ask for it again.`
		case "made":
			return `Made "${picture.name}" for ${dollars(picture.micros)}. Your person sees it in this conversation, marked as made by ${picture.model}. Tell them what it cost.`
		case "refused":
			return `Not made, and nothing was spent. ${picture.why ?? ""}`.trim()
		case "unsure":
			return `You don't have "${picture.name}": ${picture.why ?? "the image service's answer was lost."} What it cost isn't known, so ${dollars(picture.micros)} is counted, the most it can be. Ask your person before you ask for it again.`
	}
}

export const makeBotPictures = (
	sql: Sql,
	hosted: Pick<HostedBots, "get">,
	budgets: Pick<BotBudgets, "standing">,
	/** whether the workspace has a key that pays for pictures */
	keyed: () => boolean,
	beat: () => void,
) => {
	const get = (id: string): BotPicture | undefined =>
		rows(sql, PictureRow, `SELECT ${COLUMNS} FROM bot_pictures WHERE id = ?`, id)[0]
	/** Refused unless what a picture may cost fits in what is left of the bot's monthly limit. */
	const affords = (bot: string, most: number, at: number) => {
		const stands = budgets.standing(bot, at)
		if (stands._tag === "None" || stands.limit === null) {
			return
		}
		const name = botCalled(hosted, bot)
		if (stands._tag === "Setting") {
			throw refusal(
				"Unavailable",
				`${name}'s monthly limit was just changed, and what it has spent of it is being read. It can ask again in a minute.`,
			)
		}
		if (stands.spent + most > stands.limit) {
			throw refusal(
				"TooMany",
				`A picture may cost ${dollars(most)}, and ${name} has spent ${dollars(stands.spent)} of its monthly limit of ${dollars(stands.limit)}. Its person can raise it on ${name}'s page.`,
			)
		}
	}

	/**
	 * The picture these words already asked for: the one this key made, or one still being made for the
	 * same words in the same conversation, as when a call was cut and is sent again under another key.
	 */
	const found = (key: string, asked: PictureAsk, actor: Actor): BotPicture | undefined => {
		const before = get(pictureId(key))
		if (before !== undefined) {
			// one bot's keys are one list, whoever it talks to: another's picture is not this one's answer
			if (
				before.person !== (actor.for === null ? null : emailOf(actor.for)) ||
				before.prompt !== asked.prompt ||
				before.shape !== asked.shape ||
				before.quality !== asked.quality
			) {
				throw refusal("IdTaken")
			}
			return before
		}
		const session = actor.for === null ? undefined : workingIn(sql, actor.by, actor.for)
		return session === undefined
			? undefined
			: rows(
					sql,
					PictureRow,
					`SELECT ${COLUMNS} FROM bot_pictures
					WHERE session = ? AND bot = ? AND prompt = ? AND shape = ? AND quality = ? AND state IN ('asked', 'making')`,
					session,
					actor.by,
					asked.prompt,
					asked.shape,
					asked.quality,
				)[0]
	}
	/** Whether a bot may ask for one now, refused in words that say why: where it is kept, for whom, and the most it can cost. */
	const plan = (asked: PictureAsk, actor: Actor) => {
		const bot = hosted.get(actor.by)
		if (bot === undefined || actor.for === null) {
			throw refusal("NotAllowedHere", "Only a bot that lives in kira makes pictures here.")
		}
		if (!keyed()) {
			throw refusal(
				"NotAllowedHere",
				"This workspace has no key for pictures, so no bot makes any. An admin adds one in Settings, under AI models.",
			)
		}
		if (!bot.pictures) {
			throw refusal(
				"NotAllowedHere",
				`Making pictures is off for ${bot.name}, as it is for every bot at first. Its person turns it on on ${bot.name}'s page.`,
			)
		}
		const session = workingIn(sql, actor.by, actor.for)
		if (session === undefined) {
			throw refusal("NotFound", "There is no conversation to keep the picture in.")
		}
		const today =
			rows(
				sql,
				Schema.Struct({ n: Schema.Int }),
				"SELECT COUNT(*) AS n FROM bot_pictures WHERE bot = ? AND at >= ?",
				actor.by,
				actor.at - (actor.at % 86_400_000),
			)[0]?.n ?? 0
		if (today >= PICTURES_A_DAY) {
			throw refusal(
				"TooMany",
				`A bot makes ${PICTURES_A_DAY} pictures a day at most, and ${bot.name} asked for that many today.`,
			)
		}
		const most = mostOf(asked)
		affords(actor.by, most, actor.at)
		return { session, person: emailOf(actor.for), most }
	}

	return {
		get,

		found,
		plan,

		/** A bot asks for a picture in the conversation it is working in. The same key again is the same picture. */
		ask: (key: string, asked: PictureAsk, actor: Actor): BotPicture =>
			sql.atomically(() => {
				const before = found(key, asked, actor)
				if (before !== undefined) {
					return before
				}
				const { session, person, most } = plan(asked, actor)
				const id = pictureId(key)
				sql.run(
					`INSERT INTO bot_pictures (id, session, bot, person, name, prompt, shape, quality, model, state, micros, size, at)
					VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'asked', ?, 0, ?)`,
					id,
					session,
					actor.by,
					person,
					asked.name,
					asked.prompt,
					asked.shape,
					asked.quality,
					PICTURE_MODEL,
					most,
					actor.at,
				)
				beat()
				const made = get(id)
				if (made === undefined) {
					throw refusal("NotFound")
				}
				return made
			}),

		/** Those the service is yet to be asked for, oldest first. */
		wanted: (): ReadonlyArray<string> =>
			rows(
				sql,
				Schema.Struct({ id: Schema.String }),
				"SELECT id FROM bot_pictures WHERE state = 'asked' ORDER BY at, id LIMIT 20",
			).map(({ id }) => id),

		/** Takes one to ask the service for: whoever takes it is the only one who does. */
		begin: (id: string, at: number): BotPicture | undefined =>
			sql.atomically(() => {
				const found = get(id)
				if (found?.state !== "asked") {
					return undefined
				}
				sql.run("UPDATE bot_pictures SET state = 'making', begun_at = ? WHERE id = ?", at, id)
				return found
			}),

		/** It was made: its bytes are in the bucket under this key. `micros`: null where the service did not say. */
		made: (
			id: string,
			kept: { readonly blob: string; readonly size: number; readonly micros: number | null },
		): void =>
			sql.atomically(() => {
				// one told of late, after it was given up as lost, was made and paid for all the same
				sql.run(
					"UPDATE bot_pictures SET state = 'made', why = NULL, micros = COALESCE(?, micros), blob = ?, size = ? WHERE id = ? AND state IN ('making', 'unsure')",
					kept.micros,
					kept.blob,
					kept.size,
					id,
				)
				// its conversation was deleted while it was made: what it cost stays, its bytes go
				sql.run("UPDATE bot_pictures SET blob = NULL WHERE id = ? AND session IS NULL", id)
				beat()
			}),

		/** The service made none, and takes nothing for it. */
		refused: (id: string, why: string): void => {
			sql.run(
				"UPDATE bot_pictures SET state = 'refused', micros = 0, why = ? WHERE id = ? AND state = 'making'",
				why,
				id,
			)
			beat()
		},

		/** What came of it is not known: the most it can have cost stays counted. */
		unsure: (id: string, why: string): void => {
			sql.run(
				"UPDATE bot_pictures SET state = 'unsure', why = ? WHERE id = ? AND state = 'making'",
				why,
				id,
			)
			beat()
		},

		/** When there is something to do: one to ask for, or one whose answer is taken as lost. */
		nextDue: (now: number): number | null => {
			const [first] = rows(
				sql,
				Schema.Struct({ asked: Schema.Int, begun: Schema.NullOr(Schema.Int) }),
				`SELECT COUNT(CASE WHEN state = 'asked' THEN 1 END) AS asked,
					MIN(CASE WHEN state = 'making' THEN begun_at END) AS begun
				FROM bot_pictures WHERE state IN ('asked', 'making')`,
			)
			return first === undefined
				? null
				: first.asked > 0
					? now
					: first.begun === null
						? null
						: first.begun + LOST_AFTER
		},

		/** kira stopped while these were being made: what came of them is not known. */
		giveUp: (now: number): void => {
			sql.run(
				"UPDATE bot_pictures SET state = 'unsure', why = 'kira restarted while it was being made.' WHERE state = 'making' AND begun_at <= ?",
				now - LOST_AFTER,
			)
			beat()
		},

		/** The pictures made in a conversation, oldest first. */
		of: (session: string): ReadonlyArray<MadePicture> =>
			rows(
				sql,
				PictureRow,
				`SELECT ${COLUMNS} FROM bot_pictures WHERE session = ? AND state = 'made' ORDER BY at, id`,
				session,
			).map(({ id, name, size, at, model, micros }) => ({
				id,
				name,
				size,
				at,
				made: { by: model, micros },
			})),

		/** Where the bytes of a conversation's picture are. */
		bytesOf: (
			session: string,
			id: string,
		): { readonly blob: string; readonly name: string } | undefined => {
			const found = get(id)
			return found?.session === session && found.state === "made" && found.blob !== null
				? { blob: found.blob, name: found.name }
				: undefined
		},
	}
}
