import { TaskFilter } from "@kira/board/Tasks"
import type { TaskListed } from "@kira/board/Tasks"
import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { priorityField, statusField } from "./fields.ts"
import {
	EditTask,
	GetMe,
	hasMoreTasks,
	loadedTasks,
	People,
	peopleOf,
	prefixShown,
	Projects,
	projectsOf,
	TaskCounts,
	Tasks,
	settledAs,
} from "./Kira.ts"
import { taskHref } from "./routes.ts"
import type { Person } from "./Task.ts"
import type { Project } from "./Project.ts"
import { Status, statusLabel, taskKey } from "./Task.ts"
import { RecordBoard } from "./ui/uicontext/components/RecordBoard.ts"
import type { BoardCard } from "./ui/uicontext/components/RecordBoard.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"

// The tasks as a board: a column per status, each read a page at a time in board order (priority,
// then number) like a list's group, so a big column pages on its own. Dropping a card on another
// column changes its status, as the list's status picker would.

const COLUMNS = ["backlog", "todo", "in_progress", "in_review", "done", "canceled"] as const
type Column = (typeof COLUMNS)[number]

const TaskBoardMessage = UiSchema.TaggedEnum({
	Moved: { item: Schema.String, to: Schema.String },
	RequestedMore: { column: Schema.String },
	Settled: { reason: Schema.NullOr(Schema.String) },
})

const styles = stylex.create({
	board: { display: "flex", flexDirection: "column", flexGrow: 1, minHeight: 0 },
	error: { margin: 0, paddingInline: 16, color: color.danger },
})

const decodeStatus = Schema.decodeUnknownOption(Status)

/** One column's read: the board's filter, held to the column's status. */
const column = (status: Column) => ({
	query: Tasks,
	args: ({
		props,
	}: {
		readonly props: { readonly filter: TaskFilter; readonly statuses: ReadonlyArray<string> }
	}) =>
		props.statuses.includes(status)
			? { order: "board" as const, filter: { ...props.filter, statuses: [status] } }
			: undefined,
})

const settled = settledAs((reason) => TaskBoardMessage.Settled({ reason }))

const cardOf =
	(prefix: string, people: ReadonlyArray<Person>, projects: ReadonlyArray<Project>) =>
	(task: TaskListed): BoardCard => {
		const priority = priorityField.options?.find((o) => o.value === task.priority)?.glyph
		const person = people.find((p) => p.email === task.assignee)
		const project = projects.find((p) => p.id === task.project)
		return {
			id: task.id,
			href: taskHref(prefix, task),
			overline: taskKey(prefix, task),
			title: task.title,
			...(priority === undefined ? {} : { marks: [priority] }),
			...(project === undefined ? {} : { note: project.title }),
			...(person === undefined ? {} : { person: { id: person.email, name: person.name } }),
		}
	}

export const TaskBoard = Html.component({
	name: "TaskBoard",
	props: Schema.Struct({ filter: TaskFilter, statuses: Schema.Array(Status) }),
	model: Schema.Struct({ error: Schema.NullOr(Schema.String) }),
	message: TaskBoardMessage,
	queries: {
		backlog: column("backlog"),
		todo: column("todo"),
		in_progress: column("in_progress"),
		in_review: column("in_review"),
		done: column("done"),
		canceled: column("canceled"),
		counts: { query: TaskCounts, args: ({ props }) => ({ filter: props.filter }) },
		me: { query: GetMe, args: () => ({}) },
		people: { query: People, args: () => ({}) },
		projects: { query: Projects, args: () => ({}) },
	},
}).make({
	init: () => ({ error: null }),
	update: ($, message) =>
		TaskBoardMessage.match(message, {
			Moved: ({ item, to }) => {
				const status = decodeStatus(to)
				const task = COLUMNS.flatMap((c) => loadedTasks($.queries[c])).find((t) => t.id === item)
				return status._tag === "None" || task === undefined || task.status === status.value
					? $.model
					: $.evolve({ error: null }).run(
							EditTask.make({
								id: task.id,
								number: task.number,
								field: "status",
								was: task.status,
								to: status.value,
							}).pipe(settled),
						)
			},
			RequestedMore: ({ column: which }) => {
				const at = COLUMNS.find((c) => c === which)
				return at !== undefined && hasMoreTasks($.queries[at])
					? $.set($.model).loadMore(at)
					: $.model
			},
			Settled: ({ reason }) => $.evolve({ error: reason }),
		}),
	view: (h, model) => {
		const prefix = prefixShown(h.queries.me)
		const people = peopleOf(h.queries.people)
		const projects = projectsOf(h.queries.projects)
		const counts = h.queries.counts
		const countOf = (status: Column) =>
			counts._tag === "Success" ? counts.value[status] : undefined
		return h.div.attrs(sx(styles.board)).children(
			model.error !== null &&
				h.p.attrs({ role: "alert", ...sx(styles.error) }).children(model.error),
			RecordBoard(h, {
				props: {
					label: "Board",
					columns: COLUMNS.flatMap((status) => {
						if (!h.props.statuses.includes(status)) {
							return []
						}
						const glyph = statusField.options?.find((o) => o.value === status)?.glyph
						const count = countOf(status)
						return [
							{
								value: status,
								label: statusLabel[status],
								...(glyph === undefined ? {} : { glyph }),
								...(count === undefined ? {} : { count }),
								// a card dropped elsewhere leaves at once: its status changed before the read
								cards: loadedTasks(h.queries[status])
									.filter((task) => task.status === status)
									.map(cardOf(prefix, people, projects)),
								more: hasMoreTasks(h.queries[status]),
								loading: h.queries[status]._tag === "Initial",
							},
						]
					}),
				},
				onEmit: (event) =>
					event._tag === "Moved"
						? TaskBoardMessage.Moved(event)
						: TaskBoardMessage.RequestedMore({ column: event.column }),
			}),
		)
	},
})

export const BOARD_COLUMNS: ReadonlyArray<Column> = COLUMNS
