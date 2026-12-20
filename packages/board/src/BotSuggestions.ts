import { Schema } from "effect"
import { BotId } from "./Bots.ts"
import { nextOf, shortOf, TaskId } from "./BotTasks.ts"
import type { BotTasks } from "./BotTasks.ts"
import { BOT_MESSAGE_MOST } from "./HostedBots.ts"
import type { HostedBots } from "./HostedBots.ts"
import type { Issue } from "./Issues.ts"
import { emailOf, personOnly } from "./People.ts"
import { refusal } from "./Refused.ts"
import { rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import type { Actor } from "./Values.ts"
import { personFor } from "./Values.ts"

// What a bot that lives in kira suggests to its person, as a card in their conversation: a task it
// would do on its own, or an issue it would take. A suggestion changes nothing, and nothing of it
// reaches the inbox. Its person adds it with one press, which makes the task or gives the bot the
// issue as that person, or dismisses it; either can be undone from the card.
//
// And the one bot of a person's that checks in with them each weekday morning: their main bot. It
// is off until they turn it on, and is a task like any other, held to once a day. A day it suggests
// nothing makes no inbox line (BotTasks.ts, `told`).

/** How many suggestions of one bot's are open at once: past it the oldest fall away. */
export const SUGGESTIONS_OPEN = 5
/** How long a card stays once it is answered, so its answer can be undone. */
export const ANSWERED_SHOWN = 60 * 60_000
/** WHY_MOST, PLAN_MOST: the longest a suggestion's why, and a plan for an issue, may be. */
export const WHY_MOST = 300
const PLAN_MOST = 1000

/** Weekday mornings: when a main bot checks in. */
const CHECK_IN_CRON = "0 9 * * 1-5"
const CHECK_IN_PROMPT = `Check in with your person. Read the issues assigned to them, the messages that name them, and what changed since yesterday. Then write them a short note: what needs them today, in a few lines. If nothing does, say so in one line and stop.

You may suggest at most three things, with TaskSuggest (something you could do regularly) or WorkOffer (an issue you could take). Suggest only what you are sure would help: none is a good answer. Change nothing yourself.`

const State = Schema.Literals(["open", "added", "dismissed", "dropped"])

export const BotSuggestion = Schema.Struct({
	id: Schema.String,
	bot: BotId,
	/** what the bot would do, in its own words */
	words: Schema.String,
	why: Schema.String,
	at: Schema.Int,
	state: Schema.Literals(["open", "added", "dismissed"]),
	of: Schema.Union([
		Schema.TaggedStruct("Task", { cron: Schema.String, timezone: Schema.String }),
		Schema.TaggedStruct("Work", {
			issue: Schema.String,
			number: Schema.Int,
			title: Schema.String,
		}),
	]),
})
export type BotSuggestion = typeof BotSuggestion.Type

export const SuggestionAnswer = Schema.Literals(["add", "dismiss", "undo"])
export type SuggestionAnswer = typeof SuggestionAnswer.Type

/** Whether a bot is its person's main bot, which checks in, and which of theirs is when it is not. */
export const BotCheckIn = Schema.Struct({
	on: Schema.Boolean,
	task: Schema.NullOr(TaskId),
	/** the name of the person's main bot, when it is another */
	other: Schema.NullOr(Schema.String),
})
export type BotCheckIn = typeof BotCheckIn.Type

const Row = Schema.Struct({
	id: Schema.String,
	bot: BotId,
	person: Schema.String,
	kind: Schema.Literals(["task", "work"]),
	issue: Schema.NullOr(Schema.String),
	words: Schema.String,
	cron: Schema.NullOr(Schema.String),
	timezone: Schema.NullOr(Schema.String),
	why: Schema.String,
	at: Schema.Int,
	state: State,
	made: Schema.NullOr(Schema.String),
})
type Row = typeof Row.Type
const SELECT =
	"SELECT id, bot, person, kind, issue, words, cron, timezone, why, at, state, made FROM bot_suggestions"
const SeqRow = Schema.Struct({ seq: Schema.Int })
const MainRow = Schema.Struct({ bot: BotId, task: TaskId })

const plain = (words: string) => words.trim().toLowerCase().replaceAll(/\s+/gu, " ")
/** Words compared as a person would: case and spacing aside. */
const same = (one: string, other: string): boolean => plain(one) === plain(other)

/** Whether an issue is still one the bot could take: open, and not its own already. */
const takes = (issue: Issue, bot: string): boolean =>
	!issue.archived &&
	!["done", "canceled", "duplicate"].includes(issue.status) &&
	issue.delegate !== bot

/** Words as they are kept, trimmed, or a refusal that says how long they may be. */
const said = (words: string, most: number, what: string): string => {
	const kept = words.trim()
	if (kept === "" || kept.length > most) {
		throw refusal("BadInput", `${what} is one to ${most} characters.`)
	}
	return kept
}

/** A suggestion's id: the bot's own name for the call, so one sent again is the card there is. */
export const suggestionId = (bot: string, key: string) => `sugg_${shortOf(`${bot}:${key}`)}`

export const makeBotSuggestions = (
	sql: Sql,
	reads: {
		readonly hosted: Pick<HostedBots, "get" | "zoneOf">
		readonly tasks: Pick<BotTasks, "get" | "remove" | "of" | "add">
		/** makes an automation the way the door's TaskAdd does, on at once */
		readonly makeAutomation: (
			asked: {
				readonly bot: string
				readonly person: string
				readonly words: string
				readonly cron: string
				readonly timezone: string
			},
			actor: Actor,
		) => string
		/** puts away the automation a suggestion's add made, as the door's TaskRemove does */
		readonly takeAutomationBack: (id: string, actor: Actor) => void
		readonly issues: {
			readonly get: (id: string) => Issue | undefined
			readonly edit: (
				id: string,
				field: "delegate",
				was: string | null,
				to: string | null,
				actor: Actor,
				key: string,
			) => Issue
		}
		/** puts back one change, as Undo does anywhere */
		readonly undo: (seq: number, actor: Actor, key: string) => { readonly record: string }
		readonly beat: () => void
	},
) => {
	const { hosted, tasks, issues, makeAutomation, takeAutomationBack } = reads
	const one = (id: string) => rows(sql, Row, `${SELECT} WHERE id = ?`, id)[0]

	/** The bot's person, when the caller is the bot itself acting for them. */
	const itself = (actor: Actor): string => {
		const found = hosted.get(actor.by)
		if (actor.kind !== "agent" || found === undefined) {
			throw refusal("NotAllowedHere", "Only a bot that lives in kira makes suggestions.")
		}
		if (actor.for !== found.owner) {
			throw refusal("NotYours", "A bot suggests only to its own person.")
		}
		return found.owner
	}
	const owns = (bot: string, actor: Actor): string => {
		const found = hosted.get(bot)
		const person = emailOf(personFor(actor))
		if (found === undefined || found.owner !== person) {
			throw refusal("NotFound")
		}
		return person
	}

	const shown = (row: Row): ReadonlyArray<BotSuggestion> => {
		if (row.state === "dropped") {
			return []
		}
		const kept = { id: row.id, bot: row.bot, words: row.words, why: row.why, at: row.at }
		if (row.kind === "task") {
			return [
				{
					...kept,
					state: row.state,
					of: { _tag: "Task", cron: row.cron ?? "", timezone: row.timezone ?? "UTC" },
				},
			]
		}
		const issue = row.issue === null ? undefined : issues.get(row.issue)
		return issue === undefined || (row.state === "open" && !takes(issue, row.bot))
			? []
			: [
					{
						...kept,
						state: row.state,
						of: { _tag: "Work", issue: issue.id, number: issue.number, title: issue.title },
					},
				]
	}
	/** Puts a card in the conversation: the one there is, if it was made before. */
	const put = (
		row: Pick<Row, "id" | "kind" | "issue" | "words" | "cron" | "timezone" | "why">,
		actor: Actor,
	): void =>
		sql.atomically(() => {
			const person = itself(actor)
			if (one(row.id) !== undefined) {
				return
			}
			const before = rows(
				sql,
				Row,
				`${SELECT} WHERE bot = ? AND person = ? AND kind = ? AND state IN ('open', 'dismissed')`,
				actor.by,
				person,
				row.kind,
			).filter((each) =>
				row.kind === "work" ? each.issue === row.issue : same(each.words, row.words),
			)
			if (before.some((each) => each.state === "dismissed")) {
				throw refusal("Changed", "Your person said no to this before: do not suggest it again.")
			}
			if (before.length > 0) {
				throw refusal("Changed", "You suggested this already: it waits for your person.")
			}
			sql.run(
				`INSERT INTO bot_suggestions (id, bot, person, kind, issue, words, cron, timezone, why, at, state)
				VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open')`,
				row.id,
				actor.by,
				person,
				row.kind,
				row.issue,
				row.words,
				row.cron,
				row.timezone,
				row.why,
				actor.at,
			)
			sql.run(
				`UPDATE bot_suggestions SET state = 'dropped', ended_at = ?
				WHERE bot = ? AND person = ? AND state = 'open' AND id NOT IN (
					SELECT id FROM bot_suggestions WHERE bot = ? AND person = ? AND state = 'open'
					ORDER BY at DESC, rowid DESC LIMIT ${SUGGESTIONS_OPEN})`,
				actor.at,
				actor.by,
				person,
				actor.by,
				person,
			)
			reads.beat()
		})

	const added = (row: Row, actor: Actor): string => {
		if (row.kind === "task") {
			// a suggested task, added, is an automation now, as TaskAdd makes one: the bot's chat
			// step carries the words, and it is on at once for its person
			return makeAutomation(
				{
					bot: row.bot,
					person: hosted.get(row.bot)?.owner ?? row.person,
					words: row.words,
					cron: row.cron ?? "",
					timezone: row.timezone ?? "UTC",
				},
				actor,
			)
		}
		const issue = row.issue === null ? undefined : issues.get(row.issue)
		if (issue === undefined || !takes(issue, row.bot)) {
			throw refusal("Changed", "That issue is done, or the bot has it already.")
		}
		const key = `${row.id}:${actor.at}`
		issues.edit(issue.id, "delegate", issue.delegate, row.bot, actor, key)
		return key
	}
	const takenBack = (row: Row, actor: Actor): void => {
		if (row.made === null) {
			return
		}
		if (row.kind === "task") {
			// a suggested task, added, was an automation: it is put away for good, as the door's
			// TaskRemove does, and its runs stay on its page
			takeAutomationBack(row.made, actor)
			return
		}
		const [line] = rows(sql, SeqRow, "SELECT seq FROM changes WHERE key = ?", row.made)
		if (line !== undefined) {
			reads.undo(line.seq, actor, `${row.made}:undo`)
		}
	}

	/** The person's main bot and its check-in, while that task is still there. */
	const mainOf = (person: string) => {
		const [main] = rows(sql, MainRow, "SELECT bot, task FROM main_bots WHERE person = ?", person)
		return main !== undefined && tasks.get(main.task) !== undefined ? main : undefined
	}

	return {
		/** A task the bot would do on its own, for its person to add. */
		suggestTask: (
			input: {
				readonly id: string
				readonly what: string
				readonly cron: string
				readonly timezone: string
				readonly why: string
			},
			actor: Actor,
		): void => {
			// a schedule that can't be kept is refused now, not when its person presses Add
			nextOf(input.cron, input.timezone, actor.at)
			put(
				{
					id: input.id,
					kind: "task",
					issue: null,
					words: said(input.what, BOT_MESSAGE_MOST, "What you would do"),
					cron: input.cron.trim(),
					timezone: input.timezone,
					why: said(input.why, WHY_MOST, "Why"),
				},
				actor,
			)
		},

		/** An issue the bot would take, with how it would go about it. */
		offerWork: (
			input: { readonly id: string; readonly issue: string; readonly plan: string },
			actor: Actor,
		): void => {
			// sent again under its key it is the same offer, whatever became of the issue since
			itself(actor)
			if (one(input.id) !== undefined) {
				return
			}
			const issue = issues.get(input.issue)
			if (issue === undefined || !takes(issue, actor.by)) {
				throw refusal("BadInput", "That issue is done, or it is yours already.")
			}
			put(
				{
					id: input.id,
					kind: "work",
					issue: issue.id,
					words: said(input.plan, PLAN_MOST, "Your plan"),
					cron: null,
					timezone: null,
					why: "",
				},
				actor,
			)
		},

		/** A bot's cards, oldest first: those that wait, and those answered a short while ago. */
		of: (bot: string, actor: Actor): ReadonlyArray<BotSuggestion> =>
			rows(
				sql,
				Row,
				`${SELECT} WHERE bot = ? AND person = ? AND (state = 'open' OR (state IN ('added', 'dismissed') AND ended_at > ?))
				ORDER BY at, rowid`,
				bot,
				owns(bot, actor),
				actor.at - ANSWERED_SHOWN,
			).flatMap(shown),

		/** Its person's press: adds it, dismisses it, or undoes either. Pressed twice it is done once. */
		answer: (id: string, how: SuggestionAnswer, actor: Actor): void =>
			sql.atomically(() => {
				personOnly("ChatWithBot", actor)
				const found = one(id)
				if (found === undefined) {
					throw refusal("NotFound")
				}
				owns(found.bot, actor)
				const to = how === "add" ? "added" : how === "dismiss" ? "dismissed" : "open"
				if (found.state === to) {
					return
				}
				if (how === "undo" ? found.state === "dropped" : found.state !== "open") {
					throw refusal("Changed")
				}
				if (how === "undo") {
					takenBack(found, actor)
				}
				sql.run(
					"UPDATE bot_suggestions SET state = ?, ended_at = ?, made = ? WHERE id = ?",
					to,
					how === "undo" ? null : actor.at,
					how === "add" ? added(found, actor) : null,
					id,
				)
				reads.beat()
			}),

		/** Whether a bot checks in with the caller, as their main bot. */
		checkIn: (bot: string, actor: Actor): BotCheckIn => {
			const main = mainOf(owns(bot, actor))
			return {
				on: main?.bot === bot,
				task: main?.bot === bot ? main.task : null,
				other: main === undefined || main.bot === bot ? null : (hosted.get(main.bot)?.name ?? null),
			}
		},

		/** Makes a bot its person's main bot, which checks in each weekday morning, or stops that. */
		setCheckIn: (bot: string, on: boolean, timezone: string, actor: Actor): void =>
			sql.atomically(() => {
				personOnly("ChatWithBot", actor)
				const person = owns(bot, actor)
				const main = mainOf(person)
				if ((main?.bot === bot) === on) {
					return
				}
				// turning it off for a bot that is not the main one leaves the main one be
				if (main !== undefined) {
					tasks.remove(main.task, actor)
				}
				sql.run("DELETE FROM main_bots WHERE person = ?", person)
				if (on) {
					const { id } = tasks.add(
						{
							id: `task_checkin_${bot.slice("agent_".length)}`,
							bot,
							prompt: CHECK_IN_PROMPT,
							cron: CHECK_IN_CRON,
							timezone,
						},
						actor,
					)
					sql.run(
						"INSERT INTO main_bots (person, bot, task, at) VALUES (?, ?, ?, ?)",
						person,
						bot,
						id,
						actor.at,
					)
				}
				reads.beat()
			}),
	}
}
export type BotSuggestions = ReturnType<typeof makeBotSuggestions>
