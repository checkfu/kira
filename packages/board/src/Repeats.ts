import { Schema } from "effect"
import type { Automation, Automations, Definition } from "./Automations.ts"
import { Trigger } from "./Automations.ts"
import { wordsFromOutside } from "./CopiedWords.ts"
import { dayIn } from "./Cron.ts"
import { DaysApart, DueIn, FiledAgain, WhileOpen } from "./FiledAgain.ts"
import type { CopiedWords } from "./FiledAgain.ts"
import { OPEN } from "./Issues.ts"
import type { Issue } from "./Issues.ts"
import { emailOf } from "./People.ts"
import { refusal } from "./Refused.ts"
import { rows } from "./Sql.ts"
import type { Sql } from "./Sql.ts"
import { Id } from "./Values.ts"
import type { Actor } from "./Values.ts"

// An issue that repeats: an ordinary automation with one step, which files the issue again. It can
// be opened and changed as any other. What it files and the issue it was made from all carry its id
// (issues.repeats), so "is the last one still open" and "the last one is done" can be asked.

const DAY = 86_400_000

/** When the next one is filed. */
const RepeatWhen = Schema.Union([
	/** On a schedule; `apart` leaves out a slot sooner than that many days after the last one filed. */
	Schema.TaggedStruct("Scheduled", {
		cron: Schema.String.check(Schema.isMaxLength(100)),
		timezone: Schema.String.check(Schema.isMaxLength(64)),
		apart: Schema.NullOr(DaysApart),
	}),
	/** When the last one is done. */
	Schema.TaggedStruct("WhenDone", { timezone: Schema.String.check(Schema.isMaxLength(64)) }),
])
type RepeatWhen = typeof RepeatWhen.Type

export const Repeat = Schema.Struct({
	when: RepeatWhen,
	whileOpen: WhileOpen,
	/** each is due this many days after it is filed; null for no due day */
	dueIn: Schema.NullOr(DueIn),
})
export type Repeat = typeof Repeat.Type

/** What files an issue again, as the issue's page says it. */
export const Repeating = Schema.Struct({
	automation: Id,
	/** off, it files nothing until a person turns it on */
	on: Schema.Boolean,
	trigger: Trigger,
	/** slots it leaves out, where it is every so many days */
	apart: Schema.NullOr(Schema.Int),
})
export type Repeating = typeof Repeating.Type

/** The step that files it: the one a repeating automation is made with. */
const FILE = "file_it_again"

/** A repeat as the automation that does it. */
const repeatDefinition = (
	repeat: Repeat,
	issue: Issue,
	labels: ReadonlyArray<string>,
	bot: string,
	automation: string,
	outside: ReadonlyArray<CopiedWords>,
): Definition => ({
	trigger:
		repeat.when._tag === "Scheduled"
			? { kind: "schedule", cron: repeat.when.cron, timezone: repeat.when.timezone }
			: {
					kind: "event",
					on: "issue",
					when: { kind: "changed", field: "status" },
					conditions: [
						{ field: "status", is: "done" },
						{ field: "repeats", is: automation },
					],
				},
	start: FILE,
	steps: {
		[FILE]: {
			kind: "act",
			command: "IssueFile",
			input: {
				title: issue.title,
				...(issue.description === "" ? {} : { description: issue.description }),
				status: "todo",
				priority: issue.priority,
				...(issue.assignee === null ? {} : { assignee: issue.assignee }),
				// a sub-issue shows its parent's project
				...(issue.parent === null
					? issue.project === null
						? {}
						: { project: issue.project }
					: { parent: issue.parent }),
				...(labels.length === 0 ? {} : { labels: [...labels] }),
				...(repeat.dueIn === null ? {} : { dueIn: repeat.dueIn }),
				again: {
					whileOpen: repeat.whileOpen,
					outside: [...outside],
					...(repeat.when._tag === "WhenDone"
						? { timezone: repeat.when.timezone }
						: repeat.when.apart === null
							? {}
							: { apart: repeat.when.apart }),
				},
			},
			next: null,
		},
	},
	bot,
	// it uses no model
	budget: 25,
})

/** The issue that keeps the next one from being filed, if any. */
type InTheWay =
	| { readonly _tag: "Nothing" }
	| { readonly _tag: "StillOpen"; readonly number: number }
	| { readonly _tag: "TooSoon"; readonly number: number }

const WORDS = ["title", "description"] as const
/** Both, for an issue whose first one can't be read any more. */
const UNREAD: ReadonlyArray<CopiedWords> = WORDS

const againOf = Schema.decodeUnknownOption(Schema.Struct({ again: FiledAgain }))

/** Whether a version's own words hold some copied from outside: an issue's that it files again. */
export const copiesOutside = (definition: Definition): boolean =>
	Object.values(definition.steps).some((step) => {
		const again = step.kind === "act" ? againOf(step.input) : undefined
		return again?._tag === "Some" && (again.value.again.outside ?? []).length > 0
	})

/** An issue an automation is about to file again. */
export interface Filing {
	readonly automation: string
	readonly inTheWay: InTheWay
	/** which of its words are from outside, as the first one's were when they were copied */
	readonly outside: ReadonlyArray<CopiedWords>
}

export const makeRepeats = (
	sql: Sql,
	automations: Automations,
	issueOf: (id: string) => Issue | undefined,
	labelOf: (id: string) => string | undefined,
	/** Whose a bot is, as an email; none for one this workspace does not have. */
	botOwner: (bot: string) => string | undefined,
) => {
	/** The automation an issue is filed again by, or null. */
	const repeatsOf = (issue: string): string | null =>
		rows(
			sql,
			Schema.Struct({ repeats: Schema.NullOr(Schema.String) }),
			"SELECT repeats FROM issues WHERE id = ?",
			issue,
		)[0]?.repeats ?? null
	/** Which of an issue's words are from outside. */
	const outsideIn = (issue: string) => wordsFromOutside(sql, "issue", issue, WORDS)
	const mark = (issue: string, automation: string) =>
		sql.run("UPDATE issues SET repeats = ? WHERE id = ?", automation, issue)

	return {
		/**
		 * Makes an issue repeat: its automation made, turned on by the person who asks, and the issue
		 * marked as its first, all in one change. Refused for an issue that repeats already.
		 */
		start: (
			given: { readonly issue: string; readonly automation: string; readonly bot: string },
			repeat: Repeat,
			actor: Actor,
			key: string,
		): Automation =>
			sql.atomically(() => {
				const issue = issueOf(given.issue)
				if (issue === undefined) {
					throw refusal("NotFound")
				}
				// its step acts through this bot for the person who asks: a run acts as one person
				const owner = botOwner(given.bot)
				if (owner !== undefined && emailOf(owner) !== emailOf(actor.for ?? actor.by)) {
					throw refusal("NotAllowedHere", "That bot is not yours. A run acts as one person.")
				}
				const now = repeatsOf(issue.id)
				if (now !== null && now !== given.automation && automations.get(now)?.on === true) {
					throw refusal("NotAllowedHere", "It repeats already. Open its automation to change how.")
				}
				// a step fills in what stands between double braces, so an issue that says some is not copied
				if (`${issue.title}${issue.description}`.includes("{{")) {
					throw refusal(
						"NotAllowedHere",
						"Its words hold {{ }}, which an automation fills in. Take them out, then set it to repeat.",
					)
				}
				const labels = issue.labels.flatMap((id) => labelOf(id) ?? [])
				const { automation, bot } = given
				const title = `Repeat: ${issue.title}`.slice(0, 256).trim()
				automations.create(
					{
						id: automation,
						title,
						...(issue.project === null ? {} : { project: issue.project }),
					},
					actor,
					`${key}:made`,
				)
				const saved = automations.saveDraft(
					automation,
					0,
					repeatDefinition(repeat, issue, labels, bot, automation, outsideIn(issue.id)),
					actor,
					`${key}:saved`,
				)
				const [problem] = saved.problems
				if (problem !== undefined) {
					throw refusal("NotAllowedHere", problem.why)
				}
				const on = automations.turnOn(automation, 1, saved.digest, {}, actor, `${key}:on`)
				mark(issue.id, automation)
				return on
			}),

		/** What files this issue again, for its page; null for one that doesn't repeat. */
		of: (issue: string): Repeating | null => {
			const id = repeatsOf(issue)
			const automation = id === null ? undefined : automations.get(id)
			const version =
				automation === undefined
					? undefined
					: automations.version(automation.id, automation.live ?? automation.latest)
			if (automation === undefined || version === undefined || automation.archived) {
				return null
			}
			const step = version.definition.steps[FILE]
			const again = step?.kind === "act" ? againOf(step.input) : undefined
			return {
				automation: automation.id,
				on: automation.on,
				trigger: version.definition.trigger,
				apart: again?._tag === "Some" ? (again.value.again.apart ?? null) : null,
			}
		},

		/**
		 * The automation a run files an issue again for, and the one that is in the way now, if any:
		 * the last one still open where those are skipped, or filed too short a time ago.
		 */
		filing: (run: string | undefined, again: FiledAgain, at: number): Filing => {
			const automation = run === undefined ? undefined : automations.run(run)?.automation
			if (automation === undefined) {
				throw refusal("BadInput", "Only a step of an automation files an issue again.")
			}
			const [open] =
				again.whileOpen === "file"
					? []
					: rows(
							sql,
							Schema.Struct({ number: Schema.Int }),
							`SELECT number FROM issues WHERE repeats = ? AND archived = 0
							AND status IN (${OPEN.map(() => "?").join(", ")}) ORDER BY number DESC LIMIT 1`,
							automation,
							...OPEN,
						)
			// half a day's room: a slot moves by an hour when the clocks change, and runs start late
			const [recent] =
				again.apart === undefined
					? []
					: rows(
							sql,
							Schema.Struct({ number: Schema.Int }),
							`SELECT number FROM issues WHERE repeats = ? AND created_at > ?
							ORDER BY number DESC LIMIT 1`,
							automation,
							at - again.apart * DAY + DAY / 2,
						)
			const [first] = rows(
				sql,
				Schema.Struct({ id: Schema.String }),
				"SELECT id FROM issues WHERE repeats = ? ORDER BY number LIMIT 1",
				automation,
			)
			return {
				automation,
				outside: first === undefined ? UNREAD : (again.outside ?? outsideIn(first.id)),
				inTheWay:
					open !== undefined
						? { _tag: "StillOpen", number: open.number }
						: recent !== undefined
							? { _tag: "TooSoon", number: recent.number }
							: { _tag: "Nothing" },
			}
		},

		filed: mark,

		/** The day so many days from now, where a run's automation keeps its time, or in `zone`. */
		dueIn: (run: string | undefined, zone: string, days: number, at: number): number => {
			const known = run === undefined ? undefined : automations.run(run)
			const trigger =
				known === undefined
					? undefined
					: automations.version(known.automation, known.version)?.definition.trigger
			return dayIn(trigger?.kind === "schedule" ? trigger.timezone : zone, at + days * DAY)
		},
	}
}
export type Repeats = ReturnType<typeof makeRepeats>
