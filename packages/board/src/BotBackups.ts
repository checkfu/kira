import { Schema } from "effect"
import type { BudgetStanding } from "./BotBudgets.ts"
import { rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"

// The models a bot goes over to when the one it runs on gives out. They are a field of the bot, in
// the order they are tried. A conversation that went over is on the backup for an hour, then goes
// back: which turn it went over for is kept here before the agent service is asked, so a turn whose
// answer was lost goes over once, to the same model, however often it is looked at.

/** The most backup models one bot has. */
export const BACKUPS_MOST = 3
/** How long a conversation stays on a backup before it goes back to its own model. */
export const BACK_AFTER = 60 * 60_000

/** A bot's backup models, each once, the first to be tried first. */
export const Backups = Schema.Array(
	Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200)),
).check(
	Schema.isMaxLength(BACKUPS_MOST),
	Schema.makeFilter((models: ReadonlyArray<string>) => new Set(models).size === models.length),
)
export type Backups = typeof Backups.Type

const BackupsJson = Schema.fromJsonString(Backups)
/** The field of a bot's record that holds them. */
export const BackupsText = Schema.String.check(
	Schema.makeFilter((text: string) => Schema.decodeOption(BackupsJson)(text)._tag === "Some"),
)
export const backupsText = Schema.encodeSync(BackupsJson)
export const backupsOf = (text: string): Backups => {
	const read = Schema.decodeOption(BackupsJson)(text)
	return read._tag === "Some" ? read.value : []
}

/** The models still to try once `was` gave out: those after it, so a run of failures ends. */
export const backupsAfter = (backups: Backups, was: string): ReadonlyArray<string> =>
	backups.slice(backups.indexOf(was) + 1).filter((model) => model !== was)

/** A conversation going over from one model to another. */
const Move = Schema.Struct({ was: Schema.String, model: Schema.String })
export type Move = typeof Move.Type

/** A conversation to go back to its own model; no run where the agent service has none any more. */
const ToGoBack = Schema.Struct({
	session: Schema.String,
	run: Schema.NullOr(Schema.String),
	was: Schema.String,
})
type ToGoBack = typeof ToGoBack.Type

/** Where a conversation may go now, and whether its bot has a limit on what it spends. */
interface BackupsNow {
	readonly backups: Backups
	readonly limited: boolean
}

export const makeBotBackups = (
	sql: Sql,
	budgets: { readonly standing: (bot: string, now: number) => BudgetStanding },
) => ({
	/**
	 * What the bot of a conversation may go over to now: none when it has no backup, or when it is at
	 * its monthly limit, or the agent service was not yet told of the limit it has. `limited`: it has one,
	 * so a model with no price, whose cost nothing could hold to it, is no backup.
	 */
	forSession: (session: string, now: number): BackupsNow => {
		const [bot] = rows(
			sql,
			Schema.Struct({ bot: Schema.String, backups: Schema.String }),
			"SELECT h.bot, h.backups FROM code_sessions s JOIN hosted_bots h ON h.bot = s.bot WHERE s.id = ?",
			session,
		)
		if (bot === undefined) {
			return { backups: [], limited: false }
		}
		const stands = budgets.standing(bot.bot, now)
		return stands._tag === "Reached" || stands._tag === "Setting"
			? { backups: [], limited: true }
			: { backups: backupsOf(bot.backups), limited: stands._tag !== "None" }
	},

	/** Where a conversation went for the turn that ended at `turn`, if it was decided. */
	moveFor: (session: string, turn: number): Move | undefined =>
		rows(
			sql,
			Move,
			"SELECT was, model FROM bot_model_moves WHERE session = ? AND turn = ?",
			session,
			turn,
		)[0],

	/** Keeps where it goes for that turn, before the agent service is asked. */
	moves: (session: string, turn: number, { was, model }: Move, at: number): void => {
		sql.run(
			`INSERT INTO bot_model_moves (session, turn, was, model, back_at) VALUES (?, ?, ?, ?, ?)
			ON CONFLICT (session, turn) DO UPDATE SET was = excluded.was, model = excluded.model, back_at = excluded.back_at`,
			session,
			turn,
			was,
			model,
			at + BACK_AFTER,
		)
	},

	/** It did not go: the agent service would not have it. */
	stays: (session: string, turn: number): void => {
		sql.run("DELETE FROM bot_model_moves WHERE session = ? AND turn = ?", session, turn)
	},

	/** When the next conversation goes back to its own model; null when none is away from it. */
	nextBack: (): number | null =>
		rows(
			sql,
			Schema.Struct({ at: Schema.NullOr(Schema.Int) }),
			"SELECT MIN(at) AS at FROM (SELECT MAX(back_at) AS at FROM bot_model_moves GROUP BY session)",
		)[0]?.at ?? null,

	/** The conversations whose hour on a backup is over, with the model each first went over from. */
	toGoBack: (now: number, take: number): ReadonlyArray<ToGoBack> =>
		rows(
			sql,
			ToGoBack,
			`SELECT m.session, s.checkfu AS run,
				(SELECT was FROM bot_model_moves WHERE session = m.session ORDER BY turn LIMIT 1) AS was
			FROM bot_model_moves m LEFT JOIN code_sessions s ON s.id = m.session
			GROUP BY m.session HAVING MAX(m.back_at) <= ? ORDER BY MAX(m.back_at), m.session LIMIT ?`,
			now,
			take,
		),

	/** It is on its own model again, or never will be. */
	wentBack: (session: string): void => {
		sql.run("DELETE FROM bot_model_moves WHERE session = ?", session)
	},

	/** It could not go back just now: to be tried again then. */
	backLater: (session: string, at: number): void => {
		sql.run("UPDATE bot_model_moves SET back_at = ? WHERE session = ?", at, session)
	},
})
