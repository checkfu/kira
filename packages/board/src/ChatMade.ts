import type { Skill } from "./Skills.ts"
import { Array as Arr, Effect, Schema } from "effect"
import { BotTask, TaskId } from "./BotTasks.ts"
import type { BotTasks } from "./BotTasks.ts"
import { BotWatch, WatchId } from "./BotWatches.ts"
import type { BotWatches } from "./BotWatches.ts"
import { AutomationGlance } from "./AutomationRecord.ts"
import { CodeLife } from "./CodeSessions.ts"
import type { HostedBots } from "./HostedBots.ts"
import { Status } from "./Issues.ts"
import { rows } from "./Sql.ts"
import { stands } from "./Records.ts"
import type { Sql } from "./Sql.ts"
import { Id } from "./Values.ts"
import type { Actor } from "./Values.ts"

// What a bot made or changed in kira from a chat, as the chat's cards show it. The door answers
// each of its acts with a receipt, the lines of history it wrote; the chat's page reads those off
// the bot's calls and asks here what they are. A page's word is never taken for it: only lines this
// bot wrote for this chat's person, and only their own tasks and watches, are answered.

/** The most receipts, tasks or watches one question names: a page asks of its newest. */
const MADE_ASKED_MOST = 200
/** The most lines of history one answer reads, and one receipt of it. */
const LINES_MOST = 2000
const LINES_A_RECEIPT = 1000

/** The lines of history one act wrote: the first and the last. */
export const MadeReceipt = Schema.Struct({ from: Schema.Int, to: Schema.Int })
export type MadeReceipt = typeof MadeReceipt.Type

const asked = <S extends Schema.Top>(of: S) =>
	Schema.Array(of).check(Schema.isMaxLength(MADE_ASKED_MOST))

/** What a chat's calls were answered: receipts, and the automations, tasks and watches named. */
export const MadeAsked = Schema.Struct({
	receipts: asked(MadeReceipt),
	/** the ones a TaskAdd made; defaults to none, so an older server's answer reads */
	automations: asked(Id).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
	tasks: asked(TaskId),
	watches: asked(WatchId),
})
export type MadeAsked = typeof MadeAsked.Type

// as the door writes it: inside an answer's words a quote is escaped, so no title can look like one
const RECEIPT = /"receipt":"(\d{1,15})-(\d{1,15})"/gu
/** What the door says it did when a bot makes an automation, sets or changes a task or a watch:
 * the automation's id is named in the answer's words; tasks and watches leave no receipt. */
const KEPT =
	/"done":"(?:Made the automation .*?\((automation_[0-9a-z_]{4,120})\), on|(?:Set|Changed|Paused) the (?:task|watch) ((?:task|watch)_[0-9a-z_]{4,120}))/gu

/** The receipts in an act's answer. One cut short by the agent service may have lost some. */
export const receiptsOf = (answer: string): ReadonlyArray<MadeReceipt> =>
	[...answer.matchAll(RECEIPT)].map(([, from, to]) => ({ from: Number(from), to: Number(to) }))

/** What these answers of the door say was made, to ask of the board: the newest, each once. */
export const madeIn = (answers: ReadonlyArray<string>): MadeAsked => {
	const kept = [
		...new Set(
			answers.flatMap((answer) =>
				[...answer.matchAll(KEPT)].flatMap(([, automation = "", taskOrWatch = ""]) => [
					automation,
					taskOrWatch,
				]),
			),
		),
	]
	return {
		receipts: answers.flatMap(receiptsOf).slice(-MADE_ASKED_MOST),
		automations: kept.filter(Schema.is(Id)).slice(-MADE_ASKED_MOST),
		tasks: kept.filter(Schema.is(TaskId)).slice(-MADE_ASKED_MOST),
		watches: kept.filter(Schema.is(WatchId)).slice(-MADE_ASKED_MOST),
	}
}

/** One of a bot's lines on a record, and whether something has put it back since. */
const MadeLine = Schema.Struct({
	seq: Schema.Int,
	created: Schema.Boolean,
	undone: Schema.Boolean,
})

/** A record as it is now, with the lines the bot's acts wrote on it, oldest first. */
export const Made = Schema.Union([
	Schema.TaggedStruct("Issue", {
		id: Id,
		number: Schema.Int,
		title: Schema.String,
		status: Status,
		assignee: Schema.NullOr(Schema.String),
		archived: Schema.Boolean,
		lines: Schema.Array(MadeLine),
	}),
	Schema.TaggedStruct("Project", {
		id: Id,
		title: Schema.String,
		archived: Schema.Boolean,
		lines: Schema.Array(MadeLine),
	}),
	Schema.TaggedStruct("Doc", {
		id: Id,
		title: Schema.String,
		kind: Schema.String,
		archived: Schema.Boolean,
		lines: Schema.Array(MadeLine),
	}),
	Schema.TaggedStruct("Code", {
		id: Id,
		title: Schema.String,
		life: CodeLife,
		lines: Schema.Array(MadeLine),
	}),
	// the bot itself: each line names what of it changed
	Schema.TaggedStruct("Bot", {
		id: Id,
		name: Schema.String,
		lines: Schema.Array(Schema.Struct({ ...MadeLine.fields, field: Schema.String })),
	}),
	// a skill the bot drafted, or one its draft became
	Schema.TaggedStruct("Skill", {
		id: Id,
		name: Schema.String,
		saved: Schema.Boolean,
		archived: Schema.Boolean,
		lines: Schema.Array(MadeLine),
	}),
	// an automation a TaskAdd made: its glance, as the list shows it. It keeps no history to put back
	Schema.TaggedStruct("Automation", {
		glance: AutomationGlance,
		/** its name, and whether it stands on */
		title: Schema.String,
		on: Schema.Boolean,
	}),
	// these two keep no history: they are stopped on the bot's page, not put back
	Schema.TaggedStruct("Task", { task: BotTask }),
	Schema.TaggedStruct("Watch", { watch: BotWatch }),
])
export type Made = typeof Made.Type

const Line = Schema.Struct({
	seq: Schema.Int,
	type: Schema.String,
	record: Schema.String,
	field: Schema.String,
	created: Schema.Int,
	undone: Schema.Int,
})

/** What a card reads of each kind of record, by its id. */
interface Reads {
	readonly hosted: Pick<HostedBots, "readChat">
	readonly automations: (
		ids: ReadonlyArray<string>,
		at: number,
	) => ReadonlyArray<AutomationGlance & { readonly title: string; readonly on: boolean }>
	readonly tasks: Pick<BotTasks, "of">
	readonly watches: Pick<BotWatches, "of">
	readonly issue: (id: string) =>
		| {
				readonly id: string
				readonly number: number
				readonly title: string
				readonly status: Status
				readonly assignee: string | null
				readonly archived: boolean
		  }
		| undefined
	readonly project: (
		id: string,
	) => { readonly id: string; readonly title: string; readonly archived: boolean } | undefined
	readonly doc: (id: string) =>
		| {
				readonly id: string
				readonly title: string
				readonly kind: string
				readonly archived: boolean
		  }
		| undefined
	readonly bot: (id: string) => { readonly id: string; readonly name: string } | undefined
	readonly skill: (id: string) => Pick<Skill, "id" | "name" | "saved" | "archived"> | undefined
	readonly code: (
		id: string,
	) => { readonly id: string; readonly title: string; readonly life: CodeLife } | undefined
}

export const makeChatMade =
	(sql: Sql, reads: Reads) =>
	(chat: string, given: MadeAsked, actor: Actor): ReadonlyArray<Made> => {
		// refused when it isn't the caller's own chat, as the chat itself is
		const { bot, person } = reads.hosted.readChat(chat, actor)
		const found = rows(
			sql,
			Line,
			`SELECT c.seq AS seq, c.type AS type, c.record AS record, c.field AS field, c.field = 'created' AS created,
				NOT ${stands("c")} AS undone
			FROM json_each(?) AS asked JOIN changes AS c
				ON c.seq BETWEEN json_extract(asked.value, '$.from')
					AND MIN(json_extract(asked.value, '$.to'), json_extract(asked.value, '$.from') + ?)
			WHERE c.by = ? AND c.on_behalf = ?
			GROUP BY c.seq ORDER BY c.seq DESC LIMIT ?`,
			JSON.stringify(given.receipts),
			LINES_A_RECEIPT,
			bot,
			person,
			LINES_MOST,
		).toReversed()
		const made = Object.values(Arr.groupBy(found, (line) => `${line.type} ${line.record}`)).flatMap(
			(on): ReadonlyArray<Made> => {
				const [first] = on
				const lines = on.map((line) => ({
					seq: line.seq,
					created: line.created === 1,
					undone: line.undone === 1,
				}))
				switch (first.type) {
					case "issue": {
						const it = reads.issue(first.record)
						return it === undefined
							? []
							: [
									{
										_tag: "Issue",
										id: it.id,
										number: it.number,
										title: it.title,
										status: it.status,
										assignee: it.assignee,
										archived: it.archived,
										lines,
									},
								]
					}
					case "project": {
						const it = reads.project(first.record)
						return it === undefined
							? []
							: [{ _tag: "Project", id: it.id, title: it.title, archived: it.archived, lines }]
					}
					case "doc": {
						const it = reads.doc(first.record)
						return it === undefined
							? []
							: [
									{
										_tag: "Doc",
										id: it.id,
										title: it.title,
										kind: it.kind,
										archived: it.archived,
										lines,
									},
								]
					}
					case "code_session": {
						const it = reads.code(first.record)
						return it === undefined
							? []
							: [{ _tag: "Code", id: it.id, title: it.title, life: it.life, lines }]
					}
					case "hosted_bot": {
						const it = reads.bot(first.record)
						return it === undefined
							? []
							: [
									{
										_tag: "Bot",
										id: it.id,
										name: it.name,
										lines: lines.map((line, i) => ({ ...line, field: on[i]?.field ?? "" })),
									},
								]
					}
					case "skill": {
						const it = reads.skill(first.record)
						return it === undefined
							? []
							: [
									{
										_tag: "Skill",
										id: it.id,
										name: it.name,
										saved: it.saved !== null,
										archived: it.archived,
										lines,
									},
								]
					}
					// a message, a link, a label: its call's own line says it
					default:
						return []
				}
			},
		)
		const wanted = new Set(given.automations)
		const made_ =
			wanted.size === 0
				? []
				: reads.automations([...wanted], actor.at).filter((each) => wanted.has(each.id))
		const tasks = new Set(given.tasks)
		const watches = new Set(given.watches)
		return [
			...made,
			...made_.map((glance): Made => ({
				_tag: "Automation",
				glance,
				title: glance.title,
				on: glance.on,
			})),
			...(tasks.size === 0 ? [] : reads.tasks.of(bot, person))
				.filter((task) => tasks.has(task.id))
				.map((task): Made => ({ _tag: "Task", task })),
			...(watches.size === 0 ? [] : reads.watches.of(bot, person))
				.filter((watch) => watches.has(watch.id))
				.map((watch): Made => ({ _tag: "Watch", watch })),
		]
	}
