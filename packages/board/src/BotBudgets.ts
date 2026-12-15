import { Schema } from "effect"
import { SpendLimit } from "./SpendLimits.ts"
import { rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"

// The most a bot may spend in a calendar month (UTC, as the agent service counts it), over all its
// conversations, tasks and automations, whoever they are with. The limit is a field of the bot, set
// by its person, with history and Undo. The service holds the bot's agent to it with a budget, so
// what it was last told, and last said was spent, is kept here, and a clock (BotBudgetClock.ts)
// keeps the two the same. It counts from when the limit was first set. Amounts are in millionths of
// a dollar.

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
	/** the service starts no more of its turns this month */
	Schema.TaggedStruct("Reached", { limit: SpendLimit, spent: Schema.Int }),
])
export type BudgetStanding = typeof BudgetStanding.Type

/** What the service was last told for a bot, and what it last said was spent, and when. */
export interface Told {
	readonly limit: number
	readonly spent: number
	readonly readAt: number
}

/** What is spent of it this month: a reading from before this month says nothing of it. */
const spentNow = (told: Told, now: number): number =>
	told.readAt >= monthOf(now).from ? told.spent : 0

/** Whether the service holds it stopped now, whatever was set here since. */
const holds = (told: Told | undefined, now: number): boolean =>
	told !== undefined && spentNow(told, now) >= told.limit

export const budgetStandingOf = (
	limit: number | null,
	told: Told | undefined,
	now: number,
): BudgetStanding => {
	if (told === undefined || told.limit !== limit) {
		return limit === null && told === undefined ? { _tag: "None" } : { _tag: "Setting", limit }
	}
	const spent = spentNow(told, now)
	return {
		_tag: spent >= limit ? "Reached" : spent >= nearAt(limit) ? "Near" : "Within",
		limit,
		spent,
	}
}

const dollars = (micros: number) => `$${(micros / 1_000_000).toFixed(2)}`

/** What its person reads once it nears its limit, or reached it. */
export const budgetNotice = (
	stands: Extract<BudgetStanding, { readonly _tag: "Near" | "Reached" }>,
): string =>
	stands._tag === "Near"
		? `It has spent ${dollars(stands.spent)} of its monthly limit of ${dollars(stands.limit)}. It stops when it gets there.`
		: `It stopped: it reached its monthly limit of ${dollars(stands.limit)}. Nothing it did is lost. Raise the limit on its page, or it goes on next month.`

/** Why a time of a task's did not run, and what a run asked for by hand is refused with. */
export const AT_LIMIT = "it reached its monthly limit"

/** A bot whose limit the service has not been told, with its agent there, and its budget if it has one. */
const UntoldBudget = Schema.Struct({
	bot: Schema.String,
	name: Schema.String,
	agent: Schema.String,
	limit: Schema.Int,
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
	readAt: Schema.NullOr(Schema.Int),
})

export const makeBotBudgets = (sql: Sql, beat: () => void) => {
	const one = (bot: string) => {
		const [row] = rows(
			sql,
			StandingRow,
			`SELECT b.owner, h.spend_limit AS wanted, g.hard_limit AS "limit", g.spent, g.read_at AS readAt
			FROM hosted_bots h JOIN bots b ON b.id = h.bot LEFT JOIN bot_budgets g ON g.agent = h.agent
			WHERE h.bot = ?`,
			bot,
		)
		if (row === undefined) {
			return undefined
		}
		const { owner, wanted, limit, spent, readAt } = row
		return {
			owner,
			wanted,
			told:
				limit === null || spent === null || readAt === null ? undefined : { limit, spent, readAt },
		}
	}
	return {
		/** How a bot stands to its monthly limit now. */
		standing: (bot: string, now: number): BudgetStanding => {
			const found = one(bot)
			return found === undefined
				? { _tag: "None" }
				: budgetStandingOf(found.wanted, found.told, now)
		},

		/** Whose the bot is: who is told of its limit. */
		ownerOf: (bot: string): string | undefined => one(bot)?.owner,

		/** Whether the service starts no turn of the bot's now: what would wake it waits, or is skipped. */
		stopped: (bot: string, now: number): boolean => holds(one(bot)?.told, now),

		/** The bots whose limit is not what the service was last told. */
		untold: (take: number): ReadonlyArray<UntoldBudget> =>
			rows(
				sql,
				UntoldBudget,
				`SELECT h.bot, h.name, h.agent, h.spend_limit AS "limit", g.budget
				FROM hosted_bots h LEFT JOIN bot_budgets g ON g.agent = h.agent
				WHERE h.agent IS NOT NULL AND h.spend_limit IS NOT NULL AND h.spend_limit IS NOT g.hard_limit
				ORDER BY h.bot LIMIT ?`,
				take,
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

		/** The service said how a budget of a bot's stands: told a limit, or read. */
		kept: (
			whose: { readonly bot: string; readonly agent: string },
			said: { readonly budget: string; readonly limit: number; readonly spent: number },
			at: number,
		): void => {
			sql.run(
				`INSERT INTO bot_budgets (agent, bot, budget, hard_limit, spent, read_at) VALUES (?, ?, ?, ?, ?, ?)
				ON CONFLICT (agent) DO UPDATE SET budget = excluded.budget, hard_limit = excluded.hard_limit,
					spent = excluded.spent, read_at = excluded.read_at, look_at = NULL`,
				whose.agent,
				whose.bot,
				said.budget,
				said.limit,
				said.spent,
				at,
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

		/** Whether a bot is stopped at its limit: when the month turns, what waited for it goes. */
		anyStopped: (now: number): boolean =>
			rows(
				sql,
				Schema.Struct({ limit: Schema.Int, spent: Schema.Int, readAt: Schema.Int }),
				`SELECT hard_limit AS "limit", spent, read_at AS readAt FROM bot_budgets WHERE spent >= hard_limit`,
			).some((told) => holds(told, now)),
	}
}
