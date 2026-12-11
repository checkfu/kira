import * as Domain from "@alchemy.run/domain"
import type { Page } from "@kira/core/History/HistoryReader"
import { matchesOwn } from "@kira/core/Record/Record"
import type {
	RecordFilter,
	RecordRow,
	RecordSort,
	RecordSource,
	StatusGroup,
} from "@kira/core/Record/Record"
import * as Effect from "effect/Effect"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import { Task } from "./Task.aggregate.ts"
import { TaskId } from "./Task.id.ts"
import { Status } from "./Task.values.ts"
import type { TaskCard, TaskListed } from "./TaskCard.ts"
import { TaskCardStore } from "./TaskCards.projection.ts"
import type { TaskCardFilter } from "./TaskCards.projection.ts"

/** Each task status's group. */
export const TASK_STATUS_GROUPS: Readonly<Record<Status, StatusGroup>> = {
	triage: "triage",
	backlog: "backlog",
	todo: "unstarted",
	in_progress: "started",
	in_review: "started",
	done: "completed",
	canceled: "canceled",
	duplicate: "canceled",
}

/** A task as any record: its card, with its title opened. */
export const taskRow = (card: TaskListed): RecordRow => ({
	id: card.id,
	type: "Task",
	title: card.titleText,
	stage: card.archived ? "archived" : "live",
	status: card.status,
	statusGroup: TASK_STATUS_GROUPS[card.status],
	assignee: card.assignee,
	delegate: null,
	project: card.project,
	created: card.filedAt.epochMilliseconds,
	updated: card.updatedAt.epochMilliseconds,
	// The key is the workspace's prefix and the number: a screen puts them together.
	own: { number: card.number, priority: card.priority },
})

/** The task card filter a record filter asks for, or none when no task can match. */
const cardFilterOf = (filter: RecordFilter): Option.Option<TaskCardFilter> => {
	const stages = filter.stages ?? ["live"]
	const statuses =
		filter.statusGroups === undefined
			? undefined
			: Status.literals.filter((status) =>
					filter.statusGroups?.includes(TASK_STATUS_GROUPS[status]),
				)
	// No task has a delegate yet, and none is purged while its card is kept.
	const none =
		(filter.delegate !== undefined && filter.delegate !== null) ||
		statuses?.length === 0 ||
		!stages.some((stage) => stage !== "purged")
	return none
		? Option.none()
		: Option.some({
				statuses,
				project: filter.project,
				assignee: filter.assignee,
				archived: stages.includes("archived"),
			})
}

const AnyText = Domain.Sealed(Schema.String)

/** Tasks as records: their cards for lists, their state for the live card's body. */
export const TaskRecords = Effect.gen(function* () {
	const store = yield* TaskCardStore
	const tasks = yield* Task
	const vault = yield* Effect.serviceOption(Domain.Vault)
	const titleOf = (card: TaskCard) =>
		Option.match(vault, {
			onNone: () => Effect.succeed(""),
			onSome: (keys) =>
				keys.open(AnyText, card.title).pipe(
					Effect.map(Option.getOrElse(() => "")),
					Effect.orElseSucceed(() => ""),
				),
		})
	const listed = (card: TaskCard) =>
		Effect.map(titleOf(card), (titleText) => ({ ...card, titleText }))
	const readRow = (id: string) =>
		Effect.flatMap(store.read(TaskId.make(id)), (row) =>
			Option.match(row, {
				onNone: () => Effect.succeedNone,
				onSome: (stored) =>
					Effect.map(listed(stored.card), (card) =>
						Option.some({ row: taskRow(card), version: stored.seq }),
					),
			}),
		)
	const count = (filter: TaskCardFilter) =>
		Effect.map(store.counts(filter), (counts) =>
			Object.values(counts).reduce((sum, total) => sum + (total ?? 0), 0),
		)
	return {
		type: "Task",
		sorts: ["newest", "board"],
		read: (id) =>
			Effect.gen(function* () {
				const found = yield* readRow(id)
				if (Option.isNone(found)) {
					return Option.none()
				}
				const state = yield* tasks.get(TaskId.make(id))
				return Option.some({
					...found.value,
					body: state._tag === "Absent" ? null : { subject: id, box: state.description },
				})
			}),
		readMany: (ids) =>
			Effect.map(Effect.forEach(ids, readRow, { concurrency: 10 }), (rows) =>
				rows.flatMap((row) => (Option.isSome(row) ? [row.value.row] : [])),
			),
		find: (filter: RecordFilter, sort: RecordSort, page) =>
			Option.match(cardFilterOf(filter), {
				onNone: () => Effect.succeed<Page<RecordRow>>({ entries: [], cursor: null }),
				onSome: (cards) =>
					Effect.map(
						store.find({ ...cards, order: sort === "board" ? "board" : "newest" }, page),
						(found) => ({
							// A filter for archived tasks alone reads them with the live ones, and leaves those out here.
							entries: found.entries.map(taskRow).filter((row) => matchesOwn(row, filter)),
							cursor: found.cursor,
						}),
					),
			}),
		count: (filter) =>
			Option.match(cardFilterOf(filter), {
				onNone: () => Effect.succeed(0),
				onSome: (cards) =>
					(filter.stages ?? ["live"]).includes("live")
						? count(cards)
						: // Archived alone: every task the filter finds, less the live ones.
							Effect.zipWith(
								count(cards),
								count({ ...cards, archived: false }),
								(all, live) => all - live,
							),
			}),
	} satisfies RecordSource
})
