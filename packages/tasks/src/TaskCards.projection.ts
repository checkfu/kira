import * as Domain from "@alchemy.run/domain"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import type { Email } from "@kira/core/Email"
import { TaskArchived, TaskRestored } from "./TaskArchive.command.ts"
import { TaskAssigned } from "./TaskAssign.command.ts"
import { Task } from "./Task.aggregate.ts"
import type { TaskId } from "./Task.id.ts"
import { Priority, Status } from "./Task.values.ts"
import type { TaskCard, TaskListed } from "./TaskCard.ts"
import { foldRow } from "@kira/core/StoredRow"
import type { StoredRow } from "@kira/core/StoredRow"
import { foldCard } from "./TaskCard.fold.ts"
import { TaskDescribed } from "./TaskDescribe.command.ts"
import { TaskFiled } from "./TaskFile.command.ts"
import { TaskImported } from "./TaskImport.command.ts"
import { TaskRenamed } from "./TaskRename.command.ts"
import { TaskProjectSet } from "./TaskSetProject.command.ts"
import { TaskPrioritySet } from "./TaskSetPriority.command.ts"
import { TaskStatusSet } from "./TaskSetStatus.command.ts"
import type { ProjectId } from "@kira/core/Project/Project.id"

/**
 * The projection's version. Bump it (and the projection's `version`) when the
 * fold or the row changes: the replay then writes over every row, and the old
 * rows keep answering until it does.
 */
export const TASK_CARDS_VERSION = 0

/** A card as the store keeps it (see StoredRow). */
export type StoredCard = StoredRow<TaskCard>

/** Which cards a list wants. Leaving a field out means any. */
export interface TaskCardFilter {
	readonly statuses?: ReadonlyArray<Status> | undefined
	/** A project, or null for tasks in none. */
	readonly project?: ProjectId | null | undefined
	/** A person, or null for tasks nobody is assigned. */
	readonly assignee?: Email | null | undefined
	/** Include archived tasks. */
	readonly archived?: boolean | undefined
	readonly number?: number | undefined
	/** These words, in any order, somewhere in the title or the key. */
	readonly text?: string | undefined
	/** `newest` (the default): by number, newest first. `board`: by status, then priority, then newest. */
	readonly order?: TaskOrder | undefined
}

export type TaskOrder = "newest" | "board"

/** A page of cards in the order asked for. `cursor` is null on the last page. */
export interface CardPage {
	readonly entries: ReadonlyArray<TaskListed>
	readonly cursor: string | null
}

/** How many tasks a filter finds, by status. */
export type StatusCounts = Readonly<Partial<Record<Status, number>>>

/** Where a status and a priority sit on the board: the order their schemas list them. */
export const statusRank = (status: Status) => Status.literals.indexOf(status)
export const priorityRank = (priority: Priority) => Priority.literals.indexOf(priority)

/** Where a card sits in an order, as a cursor: the next page starts after it. */
export const cursorOf = (card: TaskCard, order: TaskOrder) =>
	order === "board"
		? `${statusRank(card.status)}.${priorityRank(card.priority)}.${card.number}`
		: String(card.number)

/** A cursor's parts: status rank, priority rank, number. Undefined for one this order never made. */
export const boardCursor = (cursor: string) => {
	const [status, priority, number] = cursor.split(".").map(Number)
	return status === undefined ||
		priority === undefined ||
		number === undefined ||
		[status, priority, number].some((part) => !Number.isInteger(part))
		? undefined
		: { status, priority, number }
}

/**
 * The words of a search, lowercased. A key keeps only its number after the
 * dash ("kir-12" is "-12"): search finds a task by its key whatever the
 * workspace's prefix, as its words hold the number after a dash.
 */
export const wordsOf = (text: string) =>
	text
		.toLowerCase()
		.split(/\s+/u)
		.filter((word) => word !== "")
		.map((word) => word.replace(/^\p{L}+(?=-\d+$)/u, ""))

/**
 * What search finds a task by: its number after a dash, then its title. Rows
 * indexed before held the key whole ("KIR-12"), which holds "-12" too.
 */
export const searchWordsOf = (card: Pick<TaskCard, "number">, title: string) =>
	`-${card.number} ${title}`

/** How far a project is: done tasks out of those that count. */
export interface Progress {
	readonly done: number
	readonly total: number
}

/** Tasks that never count toward a project's progress. */
export const LEFT_OUT_OF_PROGRESS: ReadonlyArray<Status> = ["canceled", "duplicate"]
/** Tasks that count as done. */
export const DONE: ReadonlyArray<Status> = ["done"]

/** Where task cards are kept for lists: D1 on Cloudflare, memory in stories. */
export class TaskCardStore extends Context.Service<
	TaskCardStore,
	{
		readonly read: (id: TaskId) => Effect.Effect<Option.Option<StoredCard>>
		readonly write: (row: StoredCard) => Effect.Effect<void>
		readonly find: (
			filter: TaskCardFilter,
			page: { readonly after: string | undefined; readonly take: number },
		) => Effect.Effect<CardPage>
		/** How many tasks the filter finds, by status. Its `order` changes nothing. */
		readonly counts: (filter: TaskCardFilter) => Effect.Effect<StatusCounts>
		readonly progress: (
			projects: ReadonlyArray<ProjectId>,
		) => Effect.Effect<ReadonlyMap<ProjectId, Progress>>
	}
>()("Tasks/TaskCardStore") {}

/** Every task's card, kept in a store a query reads. */
export class TaskCards extends Domain.Projection("TaskCards", {
	from: [Task],
	key: Task,
	on: [
		TaskFiled,
		TaskImported,
		TaskRenamed,
		TaskDescribed,
		TaskStatusSet,
		TaskPrioritySet,
		TaskAssigned,
		TaskProjectSet,
		TaskArchived,
		TaskRestored,
	],
}) {}

/** Folds each task's events into its card, through foldRow. */
export const TaskCardsLive = TaskCards.toLayer(
	Effect.gen(function* () {
		const store = yield* TaskCardStore
		return Effect.fn(function* (batch) {
			const first = batch[0]
			if (first === undefined) {
				return
			}
			const id = first.key.id
			const before = Option.getOrUndefined(yield* store.read(id))
			let row = before
			for (const { event, envelope } of batch) {
				row = foldRow(row, TASK_CARDS_VERSION, envelope.seq, (card) =>
					foldCard(card, id, event, envelope.at),
				)
			}
			if (row !== undefined && row !== before) {
				yield* store.write(row)
			}
		})
	}),
	{ version: TASK_CARDS_VERSION },
)

const matches = (card: TaskListed, filter: TaskCardFilter) =>
	(filter.archived === true || !card.archived) &&
	(filter.statuses === undefined || filter.statuses.includes(card.status)) &&
	(filter.project === undefined || card.project === filter.project) &&
	(filter.assignee === undefined || card.assignee === filter.assignee) &&
	(filter.number === undefined || card.number === filter.number) &&
	(filter.text === undefined ||
		wordsOf(filter.text).every((word) =>
			searchWordsOf(card, card.titleText).toLowerCase().includes(word),
		))

/** Sorts cards into an order. */
const compare = (order: TaskOrder) => (a: TaskCard, b: TaskCard) =>
	order === "board"
		? statusRank(a.status) - statusRank(b.status) ||
			priorityRank(a.priority) - priorityRank(b.priority) ||
			b.number - a.number
		: b.number - a.number

/** Whether a card comes after a cursor in an order. */
const isAfter = (card: TaskCard, order: TaskOrder, after: string | undefined) => {
	if (after === undefined) {
		return true
	}
	if (order === "newest") {
		return card.number < Number(after)
	}
	const cursor = boardCursor(after)
	if (cursor === undefined) {
		return true
	}
	const [status, priority] = [statusRank(card.status), priorityRank(card.priority)]
	return (
		status > cursor.status ||
		(status === cursor.status &&
			(priority > cursor.priority || (priority === cursor.priority && card.number < cursor.number)))
	)
}

/** The cards a filter wants, in its order, from any list of cards. */
export const pageOf = (
	cards: Iterable<TaskListed>,
	filter: TaskCardFilter,
	page: { readonly after: string | undefined; readonly take: number },
): CardPage => {
	const order = filter.order ?? "newest"
	const found = [...cards]
		.filter((card) => isAfter(card, order, page.after) && matches(card, filter))
		.toSorted(compare(order))
	const entries = found.slice(0, page.take)
	const last = entries.at(-1)
	return {
		entries,
		cursor: found.length > page.take && last !== undefined ? cursorOf(last, order) : null,
	}
}

/** How many cards a filter finds, by status, from any list of cards. */
export const countsOf = (cards: Iterable<TaskListed>, filter: TaskCardFilter): StatusCounts => {
	const counts: Partial<Record<Status, number>> = {}
	for (const card of cards) {
		if (matches(card, filter)) {
			counts[card.status] = (counts[card.status] ?? 0) + 1
		}
	}
	return counts
}

/** How far each project is, from any list of cards. */
export const progressOf = (
	cards: Iterable<TaskCard>,
	projects: ReadonlyArray<ProjectId>,
): ReadonlyMap<ProjectId, Progress> => {
	const counts = new Map<ProjectId, { done: number; total: number }>(
		projects.map((project) => [project, { done: 0, total: 0 }]),
	)
	for (const card of cards) {
		const count = card.project === null ? undefined : counts.get(card.project)
		if (count === undefined || card.archived || LEFT_OUT_OF_PROGRESS.includes(card.status)) {
			continue
		}
		count.total += 1
		if (DONE.includes(card.status)) {
			count.done += 1
		}
	}
	return counts
}

const AnyText = Domain.Sealed(Schema.String)

/**
 * The store in memory, for stories and local tools. Titles are opened through
 * the vault the stories run with; without one they read as empty.
 */
export const TaskCardStoreInMemory = Layer.effect(
	TaskCardStore,
	Effect.gen(function* () {
		const vault = yield* Effect.serviceOption(Domain.Vault)
		const titleOf = (card: TaskCard) =>
			Option.match(vault, {
				onNone: () => Effect.succeed(""),
				onSome: (open) =>
					open.open(AnyText, card.title).pipe(
						Effect.map(Option.getOrElse(() => "")),
						Effect.orElseSucceed(() => ""),
					),
			})
		const rows = new Map<TaskId, StoredCard>()
		const cards = () => [...rows.values()].map((row) => row.card)
		const listed = Effect.suspend(() =>
			Effect.forEach(cards(), (card) =>
				titleOf(card).pipe(Effect.map((titleText) => ({ ...card, titleText }))),
			),
		)
		return {
			read: (id) => Effect.sync(() => Option.fromUndefinedOr(rows.get(id))),
			write: (row) =>
				Effect.sync(() => {
					rows.set(row.card.id, row)
				}),
			find: (filter, page) => Effect.map(listed, (found) => pageOf(found, filter, page)),
			counts: (filter) => Effect.map(listed, (found) => countsOf(found, filter)),
			progress: (projects) => Effect.sync(() => progressOf(cards(), projects)),
		}
	}),
)
