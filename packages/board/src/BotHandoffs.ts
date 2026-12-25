import { Schema } from "effect"
import { shortOf } from "./BotTasks.ts"
import { BOT_MESSAGE_MOST, titleOf } from "./HostedBots.ts"
import type { HostedBot, HostedBots } from "./HostedBots.ts"
import { emailOf } from "./People.ts"
import { refusal } from "./Refused.ts"
import { keepWith, noteOf } from "./SentWith.ts"
import { rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import { workingIn } from "./WorkingIn.ts"

// One of a person's bots hands work to another of theirs: a chat starts for the other, with the
// words it was handed, and when that chat's turn stops the first bot is told what came of it, in the
// chat it was working in, as it is when a coding session it started stops. It is the same person's
// bots only, at most three hand-offs deep (a bot that was handed work hands on at most twice more),
// and ten a day for each bot. A hand-off waits for the person's yes unless both bots are trusted.

/** How deep hand-offs go: the first bot hands to a second, which hands to a third, which to a fourth. */
export const HANDOFF_DEPTH = 3
/** How many hand-offs one bot makes in a day. */
export const HANDOFFS_A_DAY = 10
/** The longest words that are handed on. */
export const HANDOFF_WORDS_MOST = BOT_MESSAGE_MOST

/** The chat a hand-off makes for the other bot: the same key is the same chat. */
export const handoffChatId = (key: string) => `chat_${shortOf(key)}h`

/** What the other bot is told: kira says it, not its person, and says whose bot handed it. */
const handoffPrompt = (from: string, what: string) =>
	[
		`kira here, not your person: ${from}, another of your person's bots, hands you this work. Do it, and say in a few lines what came of it: your last words go back to ${from}, which tells your person.`,
		"",
		what,
	].join("\n")

/** One hand-off, as the first bot's page can show it: to whom, and the chat it went to. */
export const Handoff = Schema.Struct({
	chat: Schema.String,
	from: Schema.String,
	to: Schema.String,
	depth: Schema.Int,
	at: Schema.Int,
})
export type Handoff = typeof Handoff.Type

/** A hand-off that may be made: to which bot, and how deep it goes. */
interface HandoffPlan {
	readonly to: HostedBot
	readonly depth: number
}

const Row = Handoff

/** A hand-off as the first bot's chat shows it: the other bot, with its mark, and how its chat stands. */
export const HandoffCard = Schema.Struct({
	/** the chat made for the other bot: where its run is read */
	chat: Schema.String,
	bot: Schema.String,
	name: Schema.String,
	emoji: Schema.String,
	/** what it was handed, in a line */
	title: Schema.String,
	/** how its chat stands: "working", "idle", "waiting"; empty before it has run */
	standing: Schema.String,
	at: Schema.Int,
})
export type HandoffCard = typeof HandoffCard.Type

/** What a chat made for a bot by another, or by itself, begins with. */
interface HandedChat {
	readonly chat: string
	readonly from: string
	readonly to: string
	readonly person: string
	/** the chat it was handed from */
	readonly fromChat: string | null
	readonly depth: number
	/** what is handed on: its first line is the chat's title */
	readonly what: string
	/** what the bot is told, `what` within it */
	readonly prompt: string
	/** the model the chat runs on; null for its bot's own */
	readonly model: string | null
	readonly at: number
}

/** Another of a person's own bots, by its name or its id: `bots` are all of theirs, `from` the one
 * that asks, or null where it may name itself. */
export const anotherOf = (
	bots: ReadonlyArray<HostedBot>,
	from: string | null,
	named: string,
): HostedBot => {
	const said = named.trim()
	const [one, ...more] = bots.filter(
		(each) =>
			each.id !== from && (each.id === said || each.name.toLowerCase() === said.toLowerCase()),
	)
	if (more.length > 0) {
		throw refusal(
			"Ambiguous",
			`More than one of your person's bots is called "${said}": give its id.`,
		)
	}
	if (one === undefined) {
		throw refusal(
			"NotFound",
			"That isn't another of your person's bots. whoami's bots lists them: take one with inKira.",
		)
	}
	return one
}

export const makeBotHandoffs = (
	sql: Sql,
	hosted: Pick<HostedBots, "get" | "of" | "nameOf">,
	/** tells the first bot, when the chat stops (Board.ts: the same follow a coding session has) */
	follow: (chat: string, bot: string, person: string, at: number) => void,
	beat: () => void = () => undefined,
) => {
	const one = (chat: string) =>
		rows(
			sql,
			Row,
			"SELECT id AS chat, from_bot AS 'from', to_bot AS 'to', depth, at FROM bot_handoffs WHERE id = ?",
			chat,
		)[0]

	/**
	 * The bot of the same person a piece of work is for, made and not paused; the first itself only
	 * where `itself` lets it. Refused in words that say why.
	 */
	const taker = (from: string, person: string, named: string, itself = false): HostedBot => {
		const me = hosted.get(from)
		const owner = emailOf(person)
		if (me === undefined || me.owner !== owner) {
			throw refusal(
				me === undefined ? "NotAllowedHere" : "NotYours",
				"Only a bot that lives in kira hands work on, and only to another of its own person's bots.",
			)
		}
		const to = anotherOf(hosted.of(owner), itself ? null : from, named)
		if (to.state !== "ready" || to.paused) {
			throw refusal(
				"Unavailable",
				`${to.name} can't take work now: ${to.paused ? "it is paused" : "it isn't ready yet"}.`,
			)
		}
		return to
	}

	/** How deep what a bot hands on now goes. One at work as a helper is one deep at least, whichever chat it is in. */
	const depthFrom = (from: string, person: string): number => {
		const working = workingIn(sql, from, person)
		const helping =
			rows(
				sql,
				Schema.Struct({ depth: Schema.NullOr(Schema.Int) }),
				`SELECT MAX(h.depth) AS depth FROM bot_helpers p JOIN bot_handoffs h ON h.id = p.session
				WHERE p.state = 'running' AND h.to_bot = ? AND h.person = ?`,
				from,
				emailOf(person),
			)[0]?.depth ?? 0
		const depth = Math.max(working === undefined ? 0 : (one(working)?.depth ?? 0), helping) + 1
		if (depth > HANDOFF_DEPTH) {
			throw refusal(
				"TooMany",
				`Work is handed on ${HANDOFF_DEPTH} bots deep at most, and yours came by that many: do it yourself, or say so.`,
			)
		}
		return depth
	}

	/** Refuses `many` more hand-offs today past the day's most; a helper counts as one. */
	const roomToday = (from: string, many: number, at: number): void => {
		const start = at - (at % 86_400_000)
		const today =
			rows(
				sql,
				Schema.Struct({ n: Schema.Int }),
				"SELECT COUNT(*) AS n FROM bot_handoffs WHERE from_bot = ? AND at >= ?",
				from,
				start,
			)[0]?.n ?? 0
		if (today + many > HANDOFFS_A_DAY) {
			throw refusal(
				"TooMany",
				today >= HANDOFFS_A_DAY
					? `A bot hands work on ${HANDOFFS_A_DAY} times a day at most: that was today's last.`
					: `A bot hands work on ${HANDOFFS_A_DAY} times a day at most, each helper counted: ${HANDOFFS_A_DAY - today} left today.`,
			)
		}
	}

	/**
	 * Who a hand-off is to, and whether it may be made: another of the same person's bots; at most
	 * three deep, and ten a day for the first. Answers the other bot, and how deep this makes it.
	 */
	const plan = (from: string, person: string, named: string, at: number): HandoffPlan => {
		const to = taker(from, person, named)
		const depth = depthFrom(from, person)
		roomToday(from, 1, at)
		return { to, depth }
	}

	/** Refuses words that are none, or more than one chat begins with. */
	const words = (what: string): void => {
		if (what.trim() === "" || what.length > HANDOFF_WORDS_MOST) {
			throw refusal("BadInput", `What is handed on is one to ${HANDOFF_WORDS_MOST} characters.`)
		}
	}

	/** The chat handed work is done in, its run to be started as any chat's is, and the line that says who handed it. */
	const begin = (made: HandedChat): void => {
		sql.run(
			`INSERT INTO code_sessions (id, bot, owner, title, prompt, harness, model, created_at, updated_at)
			VALUES (?, ?, ?, ?, ?, 'pi', ?, ?, ?)`,
			made.chat,
			made.to,
			made.person,
			titleOf(made.what),
			made.prompt.slice(0, BOT_MESSAGE_MOST),
			made.model,
			made.at,
			made.at,
		)
		keepWith(sql, made.chat, {
			kira: noteOf(
				"handed",
				`${hosted.get(made.from)?.name ?? "A bot"} handed over: ${titleOf(made.what)}`,
			),
		})
		sql.run(
			"INSERT INTO bot_handoffs (id, from_bot, to_bot, person, from_chat, depth, at) VALUES (?, ?, ?, ?, ?, ?, ?)",
			made.chat,
			made.from,
			made.to,
			made.person,
			made.fromChat,
			made.depth,
			made.at,
		)
	}

	return {
		plan,
		taker,
		depthFrom,
		roomToday,
		words,
		begin,

		/**
		 * Hands work on: a chat is made for the other bot, with a run to be started as any chat's is,
		 * and the first bot is to be told when it stops. The same chat again (the same key) is the
		 * hand-off there is. Answers the chat.
		 */
		start: (
			chat: string,
			from: string,
			person: string,
			named: string,
			what: string,
			at: number,
		): { readonly chat: string; readonly to: string; readonly name: string } =>
			sql.atomically(() => {
				words(what)
				const before = one(chat)
				if (before !== undefined) {
					return { chat, to: before.to, name: hosted.nameOf(before.to) ?? before.to }
				}
				const { to, depth } = plan(from, person, named, at)
				const owner = emailOf(person)
				begin({
					chat,
					from,
					to: to.id,
					person: owner,
					fromChat: workingIn(sql, from, owner) ?? null,
					depth,
					what,
					prompt: handoffPrompt(hosted.get(from)?.name ?? "A bot", what),
					model: null,
					at,
				})
				// the first bot is told when it stops, in the chat it was working in
				follow(chat, from, owner, at)
				beat()
				return { chat, to: to.id, name: to.name }
			}),

		/** The hand-offs made from one chat, oldest first: the cards its feed shows. Helpers have a card of their own. */
		ofChat: (chat: string): ReadonlyArray<HandoffCard> =>
			rows(
				sql,
				HandoffCard,
				`SELECT h.id AS chat, h.to_bot AS bot, hb.name AS name, hb.emoji AS emoji, cs.title AS title,
					COALESCE(cs.standing, '') AS standing, h.at AS at
				FROM bot_handoffs AS h
				JOIN code_sessions AS cs ON cs.id = h.id
				JOIN hosted_bots AS hb ON hb.bot = h.to_bot
				WHERE h.from_chat = ? AND h.id NOT IN (SELECT session FROM bot_helpers) ORDER BY h.at, h.id LIMIT 20`,
				chat,
			),

		/** A hand-off by its chat, or undefined. */
		get: one,

		/** The hand-offs a bot made, newest first. */
		of: (from: string): ReadonlyArray<Handoff> =>
			rows(
				sql,
				Row,
				`SELECT id AS chat, from_bot AS 'from', to_bot AS 'to', depth, at FROM bot_handoffs
				WHERE from_bot = ? ORDER BY at DESC, id LIMIT 50`,
				from,
			),
	}
}
export type BotHandoffs = ReturnType<typeof makeBotHandoffs>
