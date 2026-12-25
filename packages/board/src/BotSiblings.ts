import { Schema } from "effect"
import { BotId } from "./Bots.ts"
import type { BotSiblingChange, HostedBot, HostedBots, NewHostedBot } from "./HostedBots.ts"
import { botCalled, LOOKS } from "./HostedBotTypes.ts"
import { emailOf } from "./People.ts"
import { refusal } from "./Refused.ts"
import { any, rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import { digestOf } from "./TextDigest.ts"
import type { Actor } from "./Values.ts"

// A bot makes, changes and retires its person's other bots, where they let it (`mayManage`). Each
// is asked of them first, whole, and runs on their yes (DoorBots.ts); what is refused is refused both
// as it is asked and as it runs, by the same words here.

/** SIBLINGS_A_DAY: how many bots a person's bots may make for them in one day (UTC). */
export const SIBLINGS_A_DAY = 3
/** How much of what a bot should do whoami shows of each: get with bot reads it whole. */
const GLANCE = 200

/** What a change asked of another would come to. */
interface SiblingPlan {
	readonly to: HostedBot
	/** what it is told to do as it stands */
	readonly told: string
	readonly now: BotSiblingChange
}
/** What a bot asks to change of another: `base` is of the instructions it read, which it must give to write them. */
interface SiblingAsked extends BotSiblingChange {
	readonly base?: string | undefined
}

/** Which of these bots a name or an id is of. */
export const siblingNamed = (bots: ReadonlyArray<HostedBot>, named: string): HostedBot => {
	const wanted = named.trim()
	const found = bots.filter(
		(each) => each.id === wanted || each.name.toLowerCase() === wanted.toLowerCase(),
	)
	const [one] = found
	if (found.length > 1) {
		throw refusal(
			"Ambiguous",
			`More than one bot here is called "${wanted}": only its id says which.`,
		)
	}
	if (one === undefined) {
		throw refusal(
			"NotFound",
			"That bot isn't another of the same person's, or it was retired. whoami lists the ones there are.",
		)
	}
	return one
}

/** The id of the bot a key makes: the same key again is the same bot. */
export const siblingIdOf = (key: string) =>
	BotId.make(`agent_${digestOf(key).slice(0, 16)}${digestOf(`bot:${key}`).slice(0, 16)}`)

/** What a bot should do, as its page shows it to be edited: a shared one's draft, where it has one. */
const toldOf = (bot: HostedBot): string => bot.draft ?? bot.instructions

export const makeBotSiblings = (
	sql: Sql,
	hosted: Pick<HostedBots, "get" | "of" | "makeFor" | "editFor" | "atWorkNow">,
	/** Retires a bot, with a line of history its person can undo. */
	retire: (id: string, actor: Actor, key: string) => void,
	mayActUnasked: (actor: Actor) => boolean,
) => {
	/** The bot that acts, if its person lets it set up their others. */
	const manager = (actor: Actor): HostedBot | undefined => {
		// an automation's run is no conversation with its person, nor is a chat somebody else woke:
		// they did not ask for it there
		const me =
			actor.kind === "agent" && actor.run === undefined && actor.bare !== true
				? hosted.get(actor.by)
				: undefined
		return me !== undefined && me.mayManage && actor.for !== null && me.owner === emailOf(actor.for)
			? me
			: undefined
	}
	/** The same, or why it may not: not let, or its words may be from outside. */
	const managing = (actor: Actor): HostedBot => {
		const me = manager(actor)
		const name = botCalled(hosted, actor.by)
		if (actor.run !== undefined) {
			throw refusal(
				"NotAllowedHere",
				`${name} sets up other bots only in a conversation with its person, not in an automation's run.`,
			)
		}
		if (actor.bare === true) {
			throw refusal(
				"NotAllowedHere",
				`Somebody else than its person woke ${name} here, so it neither reads nor sets up their other bots.`,
			)
		}
		if (me === undefined) {
			throw refusal(
				"NotAllowedHere",
				`${name} may not set up its person's other bots. They can allow it in ${name}'s settings, under "Let it set up your other bots".`,
			)
		}
		if (!mayActUnasked(actor)) {
			throw refusal(
				"NotAllowedHere",
				`${name} sets up other bots only while its person trusts it, nothing it read today came from outside, and it has no app that brings such words. Its person can make the change themselves.`,
			)
		}
		return me
	}
	const others = (me: HostedBot) => hosted.of(me.owner).filter(({ id }) => id !== me.id)
	const named = (me: HostedBot, bot: string) => siblingNamed(others(me), bot)

	/** Refuses the next one once a person's bots made as many as they may in a day. */
	const roomToday = (owner: string, at: number): void => {
		const [made] = rows(
			sql,
			Schema.Struct({ n: Schema.Int }),
			`SELECT COUNT(*) AS n FROM hosted_bots h JOIN bots b ON b.id = h.bot
			WHERE b.owner = ? AND h.made_by IS NOT NULL AND h.created_at >= ?`,
			owner,
			at - (at % 86_400_000),
		)
		if ((made?.n ?? 0) >= SIBLINGS_A_DAY) {
			throw refusal(
				"TooMany",
				`One person's bots make ${SIBLINGS_A_DAY} bots a day at most, and that was today's last. Their person can make one themselves.`,
			)
		}
	}
	/** Whether this bot already made that one, under the same key. */
	const madeBefore = (id: string, by: string): boolean =>
		any(sql, "SELECT 1 FROM hosted_bots WHERE bot = ? AND made_by = ?", id, by)

	const planMake = (actor: Actor): HostedBot => {
		const me = managing(actor)
		roomToday(me.owner, actor.at)
		return me
	}

	/** Which bot a change is of, and what of it would differ: refused where it is not what was read. */
	const planChange = (bot: string, asked: SiblingAsked, actor: Actor): SiblingPlan => {
		const to = named(managing(actor), bot)
		const told = toldOf(to)
		const words = asked.instructions?.trim()
		const writes = words !== undefined && words !== told
		if (writes && asked.base !== digestOf(told)) {
			throw refusal(
				"Changed",
				`What ${to.name} should do now isn't what this was written from. get with bot reads it whole, with the base to give.`,
			)
		}
		return {
			to,
			told,
			now: {
				...(asked.name === undefined || asked.name === to.name ? {} : { name: asked.name }),
				...(asked.emoji === undefined || asked.emoji === to.emoji ? {} : { emoji: asked.emoji }),
				...(asked.model === undefined || asked.model === to.model ? {} : { model: asked.model }),
				...(writes ? { instructions: words } : {}),
			},
		}
	}

	/** Which bot is to go: not one at work, whose turn nobody would hear the end of. */
	const planRetire = (bot: string, actor: Actor): HostedBot => {
		const to = named(managing(actor), bot)
		if (hosted.atWorkNow(to.id).length > 0) {
			throw refusal(
				"Unavailable",
				`${to.name} is in the middle of something, or waits for an answer. It can be retired once it is done, or by its person on its page.`,
			)
		}
		return to
	}

	return {
		planMake,
		planChange,
		planRetire,
		madeBefore,

		/** Its person's other bots at a glance, for one that may set them up; undefined for any other. */
		glance: (actor: Actor) => {
			const me = manager(actor)
			return me === undefined
				? undefined
				: others(me).map((each) => ({
						id: each.id,
						name: each.name,
						purpose: each.purpose,
						instructions: toldOf(each).slice(0, GLANCE),
					}))
		},

		/** One of them whole, with the base a change of what it should do is made from. */
		read: (bot: string, actor: Actor) => {
			const found = named(managing(actor), bot)
			const instructions = toldOf(found)
			return {
				id: found.id,
				name: found.name,
				look: found.emoji,
				purpose: found.purpose,
				model: found.model,
				instructions,
				base: digestOf(instructions),
				shared: found.shared,
			}
		},

		/** Makes one, after its person's yes. */
		make: (
			asked: Omit<NewHostedBot, "emoji"> & { readonly emoji?: string | undefined },
			actor: Actor,
		) =>
			sql.atomically(() => {
				const me = madeBefore(asked.id, actor.by) ? managing(actor) : planMake(actor)
				// each new face differs from the last: any one of them, always the same for the same bot
				const face = LOOKS[Number.parseInt(asked.id.slice(-4), 16) % LOOKS.length] ?? LOOKS[0]
				return hosted.makeFor({ ...asked, emoji: asked.emoji ?? face }, me, actor.at)
			}),

		/** Changes one, after its person's yes. */
		change: (bot: string, asked: SiblingAsked, actor: Actor, key: string) =>
			sql.atomically(() => {
				const { to, now } = planChange(bot, asked, actor)
				return hosted.editFor(to.id, now, actor, key)
			}),

		/** Retires one, after its person's yes. They can bring it back. */
		retire: (bot: string, actor: Actor, key: string): HostedBot =>
			sql.atomically(() => {
				const to = planRetire(bot, actor)
				retire(to.id, actor, key)
				return to
			}),
	}
}
