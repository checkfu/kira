import { Effect, Schema } from "effect"
import type { Cost } from "./Costs.ts"
import { LimitStop, SpendLimit } from "./SpendLimits.ts"
import { rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"

// The most a bot may spend in a calendar month (UTC, as the agent service counts it), over all its
// conversations, tasks and automations, whoever they are with. The limit is a field of the bot, set
// by its person, with history and Undo. The service holds the bot's agent to it with a budget, so
// what it was last told, and last said was spent, is kept here, and a clock (BotBudgetClock.ts)
// keeps the two the same. It counts from when the limit was first set. Amounts are in millionths of
// a dollar.
//
// A request that settles with no price (a custom provider's model, or one stopped before its model said
// what it used) can't be counted, so the service then refuses every request of the bot's, in any
// conversation, until the limit is raised or taken away, or the month ends. That is a stop like the other.
// The conversation the request was in is refused longer: for as long as the bot has a limit at all.
//
// The pictures a bot makes are paid for by kira, so the service's budget knows nothing of them. They are
// added to what it says is spent, here, and the service is told the limit less this month's, so the two
// together keep to it in a turn under way and in an automation too. It is told again as they change.

/** When a limit is nearly used up: the service's own mark, and when the bot's person is told. */
export const nearAt = (limit: number): number => Math.floor((limit * 8) / 10)

/** A calendar month: when it began, and when the next one does. */
interface Month {
	readonly from: number
	readonly to: number
}

/** The calendar month a moment is in. */
export const monthOf = (at: number): Month => {
	const day = new Date(at)
	return {
		from: Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), 1),
		to: Date.UTC(day.getUTCFullYear(), day.getUTCMonth() + 1, 1),
	}
}

/** How a bot stands to its monthly limit, each state its own name. Worked out here and nowhere else. */
export const BudgetStanding = Schema.Union([
	Schema.TaggedStruct("None", {}),
	/** set, changed or taken away, and the service is yet to be told: until then the last one holds */
	Schema.TaggedStruct("Setting", { limit: Schema.NullOr(SpendLimit) }),
	Schema.TaggedStruct("Within", { limit: SpendLimit, spent: Schema.Int }),
	/** four fifths of it or more is spent */
	Schema.TaggedStruct("Near", { limit: SpendLimit, spent: Schema.Int }),
	/** the service starts no more of its turns this month: the limit is spent, or can't be checked */
	Schema.TaggedStruct("Reached", {
		limit: SpendLimit,
		spent: Schema.Int,
		why: LimitStop.pipe(Schema.withDecodingDefaultKey(Effect.succeed("reached" as const))),
	}),
])
export type BudgetStanding = typeof BudgetStanding.Type

/** What the service was last told for a bot, and what it last said was spent, and when. */
export interface Told {
	readonly limit: number
	readonly spent: number
	/** a request had no price, so the service refuses the rest */
	readonly unpriced: boolean
	readonly readAt: number
}

/** What is spent of it this month: a reading from before this month says nothing of it. */
const spentNow = (told: Told, now: number): number =>
	told.readAt >= monthOf(now).from ? told.spent : 0

/** Why the service holds it stopped now, whatever was set here since; null when it does not. */
const holds = (told: Told | undefined, now: number): LimitStop | null =>
	told === undefined
		? null
		: spentNow(told, now) >= told.limit
			? "reached"
			: told.unpriced && told.readAt >= monthOf(now).from
				? "unpriced"
				: null

export const budgetStandingOf = (
	limit: number | null,
	told: Told | undefined,
	now: number,
): BudgetStanding => {
	if (told === undefined || told.limit !== limit) {
		return limit === null && told === undefined ? { _tag: "None" } : { _tag: "Setting", limit }
	}
	const spent = spentNow(told, now)
	const why = holds(told, now)
	return why === null
		? { _tag: spent >= nearAt(limit) ? "Near" : "Within", limit, spent }
		: { _tag: "Reached", limit, spent, why }
}

export const dollars = (micros: number) => `$${(micros / 1_000_000).toFixed(2)}`

/** What its person reads once it nears its limit, or reached it. */
export const budgetNotice = (
	stands: Extract<BudgetStanding, { readonly _tag: "Near" | "Reached" }>,
): string =>
	stands._tag === "Near"
		? `It has spent ${dollars(stands.spent)} of its monthly limit of ${dollars(stands.limit)}. It stops when it gets there.`
		: stands.why === "reached"
			? `It stopped: it reached its monthly limit of ${dollars(stands.limit)}. Nothing it did is lost. Raise the limit on its page, or it goes on next month.`
			: `It stopped: a request had no price, so its monthly limit of ${dollars(stands.limit)} can't be checked. Raise or remove the limit on its page to let it go on.`

/**
 * What is said where someone writes to a bot at its limit. `raiser` is whose the bot is, by name, who
 * alone raises the limit; null when that is who reads it.
 */
export interface AtLimit {
	readonly name: string
	readonly limit: number
	readonly why: LimitStop
	readonly raiser: string | null
}
const stopped = ({ name, limit, why }: AtLimit): string =>
	why === "reached"
		? `${name} reached its monthly limit of ${dollars(limit)}`
		: `${name} stopped: a request had no price, so its monthly limit of ${dollars(limit)} can't be checked`
const raised = ({ raiser }: AtLimit): string =>
	raiser === null ? "you raise the limit on its page" : `${raiser} raises the limit on its page`

/** Over what waits for it in a conversation. */
export const heldWords = (at: AtLimit): string =>
	`Held: ${stopped(at)}. What you write waits here and goes, in order, once ${raised(at)}. If a new month begins first, it stays here for you to send.${at.why === "unpriced" ? " The conversation that request was in goes on only once the limit is removed." : ""}`

/** What a new conversation is refused with. */
export const cantBeginWords = (at: AtLimit): string =>
	`${stopped(at)}. Write to it once ${raised(at)}, or next month.`

/** To a teammate whose chat app is linked to it: what they write there is not kept for later. */
export const chatRestsWords = (at: AtLimit): string =>
	`${stopped(at)}. It doesn't read what you write to it in your chat app, and won't later. It reads you there again once ${raised(at)}, or next month.`

/** Under a message held until the month was over. */
export const LEFT_OVER = "Not sent: the bot was at its monthly limit, and a new month has begun."

/** The bot's one answer in a thread that named it. Everyone there reads it, so it names nobody. */
export const HELD_REPLY =
	"I'm stopped at my monthly limit. I'll read this once it's raised. If a new month begins first, name me again."

/** What a bot is told of its own spending when it asks, in words it can pass on. */
export const spendWords = (month: Cost | null, stands: BudgetStanding) => ({
	month:
		month === null
			? "Nothing read yet this month."
			: month._tag === "NotKnown"
				? "Not known: its model has no price here."
				: `${month._tag === "AtLeast" ? "At least " : ""}${dollars(month.micros)}`,
	limit:
		stands._tag === "None" || stands.limit === null
			? null
			: `${dollars(stands.limit)} a month${stands._tag === "Setting" ? ", being set" : ""}`,
	standing: stands._tag.toLowerCase(),
})

const counted = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`

/**
 * What a person is told as a month begins: what they wrote to the bot at its limit that still waits,
 * and, of their own bot, how many messages that named it got no answer. Short: the inbox cuts a line.
 */
export const leftWords = (left: { readonly written: number; readonly named: number }): string =>
	[
		"A new month began.",
		...(left.written === 0
			? []
			: [
					`${counted(left.written, "message", "messages")} you wrote at its limit still ${left.written === 1 ? "waits" : "wait"}: send what matters.`,
				]),
		...(left.named === 0
			? []
			: [
					`${counted(left.named, "message that", "messages that")} named it got no answer: name it again.`,
				]),
	].join(" ")

/** Why a time of a task's did not run, and what a run asked for by hand is refused with. */
export const AT_LIMIT = "it is stopped at its monthly limit"

/** What a bot asked for in pictures since ?2, each at the most it can cost until that is known. */
const picturesOf = (bot: string): string =>
	`(SELECT COALESCE(SUM(p.micros), 0) FROM bot_pictures p
	WHERE p.bot = ${bot} AND p.at >= ?2 AND p.state <> 'refused')`

/**
 * A bot whose limit the service has not been told, with its agent there, and its budget if it has one.
 * `limit` is what the service is to hold it to: the bot's own, `less` what its pictures cost this month.
 */
const UntoldBudget = Schema.Struct({
	bot: Schema.String,
	name: Schema.String,
	agent: Schema.String,
	limit: Schema.Int,
	less: Schema.Int,
	budget: Schema.NullOr(Schema.String),
})
export type UntoldBudget = typeof UntoldBudget.Type

/** A budget on the service: whose, and its name there. */
const KeptBudget = Schema.Struct({
	bot: Schema.String,
	agent: Schema.String,
	budget: Schema.String,
})
export type KeptBudget = typeof KeptBudget.Type

const StandingRow = Schema.Struct({
	owner: Schema.String,
	wanted: Schema.NullOr(Schema.Int),
	limit: Schema.NullOr(Schema.Int),
	spent: Schema.NullOr(Schema.Int),
	unpriced: Schema.NullOr(Schema.Int),
	readAt: Schema.NullOr(Schema.Int),
	pictures: Schema.Int,
})
const WhoseRow = Schema.Struct({ owner: Schema.String, limit: Schema.NullOr(Schema.Int) })

export const makeBotBudgets = (sql: Sql, beat: () => void) => {
	/**
	 * A bot's limit, and what is spent of it this month: what the service last said, and the pictures it
	 * asked for this month, which kira pays for itself and the service knows nothing of (BotPictures.ts).
	 */
	const one = (bot: string, now: number) => {
		const { from } = monthOf(now)
		const [row] = rows(
			sql,
			StandingRow,
			`SELECT b.owner, h.spend_limit AS wanted, g.hard_limit + g.less AS "limit", g.spent, g.unpriced, g.read_at AS readAt,
				${picturesOf("h.bot")} AS pictures
			FROM hosted_bots h JOIN bots b ON b.id = h.bot LEFT JOIN bot_budgets g ON g.agent = h.agent
			WHERE h.bot = ?1`,
			bot,
			from,
		)
		if (row === undefined) {
			return undefined
		}
		const { owner, wanted, limit, spent, unpriced, readAt, pictures } = row
		return {
			owner,
			wanted,
			told:
				limit === null || spent === null || readAt === null
					? undefined
					: {
							limit,
							spent: (readAt >= from ? spent : 0) + pictures,
							unpriced: unpriced === 1 && readAt >= from,
							readAt: Math.max(readAt, from),
						},
		}
	}
	const whose = (bot: string) =>
		rows(
			sql,
			WhoseRow,
			`SELECT b.owner, h.spend_limit AS "limit" FROM hosted_bots h JOIN bots b ON b.id = h.bot WHERE h.bot = ?`,
			bot,
		)[0]
	return {
		/** How a bot stands to its monthly limit now. */
		standing: (bot: string, now: number): BudgetStanding => {
			const found = one(bot, now)
			return found === undefined
				? { _tag: "None" }
				: budgetStandingOf(found.wanted, found.told, now)
		},

		/** The most its person lets it spend in a month, in millionths of a dollar; null for no limit. */
		limitOf: (bot: string): number | null => whose(bot)?.limit ?? null,

		/** Whose the bot is: who is told of its limit. */
		ownerOf: (bot: string): string | undefined => whose(bot)?.owner,

		/** The limit the service holds it stopped at now, with whose it is; null when it is not stopped. */
		stoppedAt: (
			bot: string,
			now: number,
		): { readonly limit: number; readonly why: LimitStop; readonly owner: string } | null => {
			const found = one(bot, now)
			const why = holds(found?.told, now)
			return found?.told === undefined || why === null
				? null
				: { limit: found.told.limit, why, owner: found.owner }
		},

		/** Whether the service starts no turn of the bot's now: what would wake it waits, or is skipped. */
		stopped: (bot: string, now: number): boolean => holds(one(bot, now)?.told, now) !== null,

		/**
		 * The bots whose limit, less what their pictures cost this month, is not what the service was last
		 * told. One stopped for a request with no price goes on with any higher limit: only its person's
		 * change is told then, never a picture that came to less.
		 */
		untold: (now: number, take: number): ReadonlyArray<UntoldBudget> =>
			rows(
				sql,
				UntoldBudget,
				`SELECT w.bot, w.name, w.agent, w.wanted - w.less AS "limit", w.less, g.budget
				FROM (
					SELECT bot, name, agent, spend_limit AS wanted,
						MIN(spend_limit - 1, ${picturesOf("hosted_bots.bot")}) AS less
					FROM hosted_bots WHERE agent IS NOT NULL AND spend_limit IS NOT NULL
				) AS w LEFT JOIN bot_budgets g ON g.agent = w.agent
				WHERE (w.wanted - w.less IS NOT g.hard_limit OR w.less IS NOT g.less)
					AND NOT (g.unpriced IS 1 AND g.read_at >= ?2 AND w.wanted IS g.hard_limit + g.less)
				ORDER BY w.bot LIMIT ?1`,
				take,
				monthOf(now).from,
			),

		/** Budgets nobody wants now: the limit was taken away, or the agent is no bot's any more. */
		unwanted: (take: number): ReadonlyArray<KeptBudget> =>
			rows(
				sql,
				KeptBudget,
				`SELECT g.bot, g.agent, g.budget FROM bot_budgets g LEFT JOIN hosted_bots h ON h.agent = g.agent
				WHERE h.spend_limit IS NULL ORDER BY g.agent LIMIT ?`,
				take,
			),

		/** The service said how a budget of a bot's stands: told a limit (`less` its pictures), or read. Only a reading does away with one that is due. */
		kept: (
			whose: { readonly bot: string; readonly agent: string },
			said: {
				readonly budget: string
				readonly limit: number
				readonly spent: number
				readonly unpriced?: boolean
				readonly less?: number
			},
			at: number,
		): void => {
			sql.run(
				`INSERT INTO bot_budgets (agent, bot, budget, hard_limit, spent, unpriced, read_at, less)
				VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, COALESCE(?8, 0))
				ON CONFLICT (agent) DO UPDATE SET budget = excluded.budget, hard_limit = excluded.hard_limit,
					less = COALESCE(?8, less),
					spent = excluded.spent, unpriced = excluded.unpriced, read_at = excluded.read_at,
					look_at = CASE WHEN ?8 IS NULL THEN NULL ELSE look_at END`,
				whose.agent,
				whose.bot,
				said.budget,
				said.limit,
				said.spent,
				said.unpriced === true ? 1 : 0,
				at,
				said.less ?? null,
			)
			beat()
		},

		/** The service has the budget no more. If the bot still has a limit, it is made again. */
		dropped: (agent: string): void => {
			sql.run("DELETE FROM bot_budgets WHERE agent = ?", agent)
			beat()
		},

		/**
		 * A turn of a bot's conversation ended, so more of its budget is spent: to be read at this time.
		 * With no conversation, an automation's run did, whose steps may run as several bots: each is read.
		 */
		look: (chat: string | null, at: number): void => {
			sql.run(
				`UPDATE bot_budgets SET look_at = COALESCE(look_at, ?1)
				WHERE ?2 IS NULL OR bot = (SELECT bot FROM code_sessions WHERE id = ?2)`,
				at,
				chat,
			)
		},

		/** When the soonest budget is to be read; null when none is. */
		nextLook: (): number | null =>
			rows(
				sql,
				Schema.Struct({ at: Schema.NullOr(Schema.Int) }),
				"SELECT MIN(look_at) AS at FROM bot_budgets",
			)[0]?.at ?? null,

		toLook: (now: number, take: number): ReadonlyArray<KeptBudget> =>
			rows(
				sql,
				KeptBudget,
				"SELECT bot, agent, budget FROM bot_budgets WHERE look_at <= ? ORDER BY look_at, agent LIMIT ?",
				now,
				take,
			),

		/** The budget could not be read: to be read at this time instead. */
		lookAgain: (agent: string, at: number): void => {
			sql.run("UPDATE bot_budgets SET look_at = ? WHERE agent = ?", at, agent)
		},

		/** Whether the service holds a bot to less than its limit, for its pictures: a new month begins with none. */
		anyLess: (): boolean =>
			rows(
				sql,
				Schema.Struct({ bot: Schema.String }),
				"SELECT bot FROM bot_budgets WHERE less > 0 LIMIT 1",
			).length > 0,

		/** Whether a bot is stopped at its limit: when the month turns, what waited for it goes. */
		anyStopped: (now: number): boolean =>
			rows(sql, Schema.Struct({ bot: Schema.String }), "SELECT DISTINCT bot FROM bot_budgets").some(
				({ bot }) => holds(one(bot, now)?.told, now) !== null,
			),
	}
}
export type BotBudgets = ReturnType<typeof makeBotBudgets>
