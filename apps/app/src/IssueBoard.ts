import { IssueFilter, IssueOrder } from "@kira/board/Issues"
import type { IssueListed } from "@kira/board/Issues"
import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { priorityField, statusField, today } from "./fields.ts"
import { dayLabel } from "./Dates.ts"
import {
	EditIssue,
	GetMe,
	hasMoreIssues,
	loadedIssues,
	People,
	peopleOf,
	prefixShown,
	Projects,
	projectsOf,
	IssueCounts,
	Issues,
	settledAs,
} from "./Kira.ts"
import { issueHref } from "./routes.ts"
import type { Person } from "./Issue.ts"
import type { Project } from "./Project.ts"
import { dueStanding, Status, statusLabel, issueKey } from "./Issue.ts"
import { RecordBoard } from "./ui/uicontext/components/RecordBoard.ts"
import type { BoardCard } from "./ui/uicontext/components/RecordBoard.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"

// The issues as a board: a column per status, each read a page at a time in board order (priority,
// then number) like a list's group, so a big column pages on its own. Dropping a card on another
// column changes its status, as the list's status picker would.

const COLUMNS = ["backlog", "todo", "in_progress", "in_review", "done", "canceled"] as const
type Column = (typeof COLUMNS)[number]

const IssueBoardMessage = UiSchema.TaggedEnum({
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
	query: Issues,
	args: ({
		props,
	}: {
		readonly props: {
			readonly filter: IssueFilter
			readonly statuses: ReadonlyArray<string>
			readonly order?: IssueOrder | undefined
		}
	}) =>
		props.statuses.includes(status)
			? { order: props.order ?? "board", filter: { ...props.filter, statuses: [status] } }
			: undefined,
})

const settled = settledAs((reason) => IssueBoardMessage.Settled({ reason }))

const cardOf =
	(prefix: string, people: ReadonlyArray<Person>, projects: ReadonlyArray<Project>, on = today()) =>
	(issue: IssueListed): BoardCard => {
		const priority = priorityField.options?.find((o) => o.value === issue.priority)?.glyph
		const person = people.find((p) => p.email === issue.assignee)
		const project = projects.find((p) => p.id === issue.project)
		const due = dayLabel(issue.due)
		return {
			id: issue.id,
			href: issueHref(prefix, issue),
			overline: issueKey(prefix, issue),
			title: issue.title,
			...(priority === undefined ? {} : { marks: [priority] }),
			...(project === undefined ? {} : { note: project.title }),
			...(person === undefined ? {} : { person: { id: person.email, name: person.name } }),
			...(due === null
				? {}
				: {
						day: {
							label: `Due ${due}`,
							tone: dueStanding(issue, on) === "overdue" ? ("danger" as const) : ("quiet" as const),
						},
					}),
		}
	}

export const IssueBoard = Html.component({
	name: "IssueBoard",
	props: Schema.Struct({
		filter: IssueFilter,
		statuses: Schema.Array(Status),
		/** the order each column reads in, from Display: its own (by priority) when absent */
		order: Schema.optional(IssueOrder),
	}),
	model: Schema.Struct({ error: Schema.NullOr(Schema.String) }),
	message: IssueBoardMessage,
	queries: {
		backlog: column("backlog"),
		todo: column("todo"),
		in_progress: column("in_progress"),
		in_review: column("in_review"),
		done: column("done"),
		canceled: column("canceled"),
		counts: { query: IssueCounts, args: ({ props }) => ({ filter: props.filter }) },
		me: { query: GetMe, args: () => ({}) },
		people: { query: People, args: () => ({}) },
		projects: { query: Projects, args: () => ({}) },
	},
}).make({
	init: () => ({ error: null }),
	update: ($, message) =>
		IssueBoardMessage.match(message, {
			Moved: ({ item, to }) => {
				const status = decodeStatus(to)
				const issue = COLUMNS.flatMap((c) => loadedIssues($.queries[c])).find((t) => t.id === item)
				return status._tag === "None" || issue === undefined || issue.status === status.value
					? $.model
					: $.evolve({ error: null }).run(
							EditIssue.make({
								id: issue.id,
								number: issue.number,
								field: "status",
								was: issue.status,
								to: status.value,
							}).pipe(settled),
						)
			},
			RequestedMore: ({ column: which }) => {
				const at = COLUMNS.find((c) => c === which)
				return at !== undefined && hasMoreIssues($.queries[at])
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
								cards: loadedIssues(h.queries[status])
									.filter((issue) => issue.status === status)
									.map(cardOf(prefix, people, projects)),
								more: hasMoreIssues(h.queries[status]),
								loading: h.queries[status]._tag === "Initial",
							},
						]
					}),
				},
				onEmit: (event) =>
					event._tag === "Moved"
						? IssueBoardMessage.Moved(event)
						: IssueBoardMessage.RequestedMore({ column: event.column }),
			}),
		)
	},
})

export const BOARD_COLUMNS: ReadonlyArray<Column> = COLUMNS
