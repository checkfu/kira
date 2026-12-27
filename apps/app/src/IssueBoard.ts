import { lookingOf, lookingSource } from "./Looking.ts"
import { ownKeysOf, ownKeysQuery } from "./OwnKeysHere.ts"
import { IssueFilter, IssueOrder } from "@kira/board/Issues"
import type { IssueListed } from "@kira/board/Issues"
import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import {
	changeOf,
	ISSUE_KEYS,
	labelsField,
	listFields,
	priorityField,
	projectField,
	slaOf,
	statusField,
	today,
} from "./fields.ts"
import { labelsOf } from "./ActionsPalette.ts"
import { dayLabel } from "./Dates.ts"
import { nowOf, nowSource } from "./Now.ts"
import {
	ALL_LABELS,
	Bots,
	botsOf,
	EditIssue,
	GetMe,
	hasMoreIssues,
	HostedBots,
	LabelsOf,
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
import { automateHref } from "./AutomateLink.ts"
import { comesTo } from "./AutomateView.ts"
import { issueHref } from "./routes.ts"
import { countIn, KeepWalk, walkFrom } from "./issue/Walk.ts"
import type { Label } from "./Kira.ts"
import type { Person } from "./Issue.ts"
import type { Project } from "./Project.ts"
import { dueStanding, Status, statusLabel, issueKey } from "./Issue.ts"
import { RecordBoard } from "./ui/uicontext/components/RecordBoard.ts"
import type { BoardCard } from "./ui/uicontext/components/RecordBoard.ts"
import { Value } from "./ui/uicontext/components/Property.ts"
import type { Property } from "./ui/uicontext/components/Property.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"

// The issues as a board: a column per status, each read a page at a time in board order (priority,
// then number) like a list's group, so a big column pages on its own. Dropping a card on another
// column changes its status, as the list's status picker would.

const COLUMNS = ["backlog", "todo", "in_progress", "in_review", "done", "canceled"] as const
type Column = (typeof COLUMNS)[number]

const IssueBoardMessage = UiSchema.TaggedEnum({
	Moved: { item: Schema.String, to: Schema.String },
	/** a field's picker, opened by its key on a card, picked a value */
	Edited: { item: Schema.String, key: Schema.String, value: Value },
	RequestedMore: { column: Schema.String },
	Settled: { reason: Schema.NullOr(Schema.String) },
	/** a card is being opened, among the cards shown: its page goes on to the others */
	Opened: { item: Schema.String, among: Schema.Array(Schema.String) },
})

const styles = stylex.create({
	board: { display: "flex", flexDirection: "column", flexGrow: 1, minHeight: 0 },
	error: { paddingInline: 16 },
})

const decodeStatus = Schema.decodeUnknownOption(Status)

/** The fields a key changes on a card, beside the status its column is: the list's field keys. */
const EDITED = ["priority", "assignee", "delegate", "project"] as const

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

/** The mark a field draws for a value. */
const glyphIn = (field: Property, value: string) =>
	field.options?.find((option) => option.value === value)?.glyph

const cardOf = (
	prefix: string,
	{
		people,
		projects,
		labels,
		hidden,
	}: {
		readonly people: ReadonlyArray<Person>
		readonly projects: ReadonlyArray<Project>
		readonly labels: ReadonlyArray<Label>
		/** the properties Display leaves out, as the list leaves out their columns */
		readonly hidden: ReadonlyArray<string>
	},
	on = today(),
	/** the shared time, for what an SLA leaves; null before its first reading */
	now: number | null = null,
) => {
	const shows = (key: string) => !hidden.includes(key)
	return (issue: IssueListed): BoardCard => {
		const status = glyphIn(statusField, issue.status)
		const priority = glyphIn(priorityField, issue.priority)
		// the chips a list's row draws, the project's with its own mark
		const named = labelsField(labels).options?.filter((each) => issue.labels.includes(each.value))
		const person = people.find((p) => p.email === issue.assignee)
		const project = projectField(projects).options?.find((each) => each.value === issue.project)
		const sla = slaOf(issue, now)
		const due = dayLabel(issue.due)
		return {
			id: issue.id,
			href: issueHref(prefix, issue),
			overline: issueKey(prefix, issue),
			title: issue.title,
			// what the fields' pickers tick, as the list's rows hold them
			values: {
				status: issue.status,
				priority: issue.priority === "none" ? null : issue.priority,
				assignee: issue.assignee,
				delegate: issue.delegate,
				project: issue.project,
			},
			...(status === undefined || !shows("status") ? {} : { mark: status }),
			...(priority === undefined || !shows("priority") ? {} : { level: priority }),
			...(sla === undefined || !shows("sla") ? {} : { marked: { icon: "clock" as const, ...sla } }),
			chips: [
				...(shows("labels") ? (named ?? []) : []),
				...(project === undefined || !shows("project") ? [] : [project]),
			],
			...(shows("assignee")
				? {
						person:
							person === undefined
								? { _tag: "NoOne" as const, label: "No assignee" }
								: { _tag: "One" as const, id: person.email, name: person.name },
					}
				: {}),
			...(due === null || !shows("due")
				? {}
				: {
						day: {
							label: `Due ${due}`,
							tone: dueStanding(issue, on) === "overdue" ? ("danger" as const) : ("quiet" as const),
						},
					}),
		}
	}
}

export const IssueBoard = Html.component({
	name: "IssueBoard",
	reads: { now: nowSource, looking: lookingSource },
	props: Schema.Struct({
		filter: IssueFilter,
		statuses: Schema.Array(Status),
		/** the order each column reads in, from Display: its own (by priority) when absent */
		order: Schema.optional(IssueOrder),
		/** the properties Display leaves out of a card */
		hidden: Schema.Array(Schema.String),
	}),
	model: Schema.Struct({ error: Schema.NullOr(Schema.String) }),
	message: IssueBoardMessage,
	queries: {
		preferences: ownKeysQuery,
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
		labels: { query: LabelsOf, args: () => ALL_LABELS },
		// who can do an issue, beside who it belongs to: the bots, with the faces of the ones made in kira
		bots: { query: Bots, args: () => ({}) },
		hosted: { query: HostedBots, args: () => ({}) },
	},
}).make({
	init: () => ({ error: null }),
	update: ($, message) => {
		const shown = (item: string) =>
			COLUMNS.flatMap((c) => loadedIssues($.queries[c])).find((t) => t.id === item)
		return IssueBoardMessage.match(message, {
			Moved: ({ item, to }) => {
				const status = decodeStatus(to)
				const issue = shown(item)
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
			// one field at a time, from what the card showed to what its picker picked
			Edited: ({ item, key, value }) => {
				const issue = shown(item)
				const field = EDITED.find((name) => name === key)
				const to = field === undefined ? undefined : changeOf(field, value)?.[field]
				return issue === undefined || field === undefined || to === undefined || issue[field] === to
					? $.model
					: $.evolve({ error: null }).run(
							EditIssue.make({
								id: issue.id,
								number: issue.number,
								field,
								was: issue[field],
								to,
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
			Opened: ({ item, among }) =>
				$.run(
					KeepWalk.make({
						walk: walkFrom(
							item,
							among,
							COLUMNS.flatMap((c) => loadedIssues($.queries[c])),
							{
								more: COLUMNS.some(
									(c) => $.props.statuses.includes(c) && hasMoreIssues($.queries[c]),
								),
								...countIn($.queries.counts, $.props.statuses),
								list: {
									filter: { ...$.props.filter, statuses: $.props.statuses },
									order: $.props.order ?? "board",
									columns: COLUMNS.filter((c) => $.props.statuses.includes(c)),
								},
							},
						),
					}).pipe(Command.asNoop),
				),
		})
	},
	view: (h, model) => {
		const looking = lookingOf(h)
		const prefix = prefixShown(h.queries.me)
		const people = peopleOf(h.queries.people)
		const projects = projectsOf(h.queries.projects)
		const labels = labelsOf(h.queries.labels)
		const counts = h.queries.counts
		const countOf = (status: Column) =>
			counts._tag === "Success" ? counts.value[status] : undefined
		return h.div.attrs(sx(styles.board)).children(
			model.error !== null &&
				InlineNotice(h, { tone: "danger", text: model.error, style: styles.error }),
			RecordBoard(h, {
				key: looking ? "read" : "edit",
				props: {
					ownKeys: ownKeysOf(h),
					label: "Board",
					// the list's keys: the page's main board hears the moves from anywhere, and a field's
					// letter opens the list's picker on the focused card
					pageKeys: true,
					...(looking
						? { fixed: true }
						: {
								fields: listFields(people, projects, botsOf(h.queries.bots, h.queries.hosted)),
								shortcuts: ISSUE_KEYS,
								field: "status",
							}),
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
								...(looking
									? {}
									: {
											link: {
												label: `Automate issues that come to ${statusLabel[status]}`,
												href: automateHref(comesTo(status, h.props.filter.project)),
												glyph: { _tag: "Text" as const, text: "", icon: "pulse" as const },
											},
										}),
								// a card dropped elsewhere leaves at once: its status changed before the read
								cards: loadedIssues(h.queries[status])
									.filter((issue) => issue.status === status)
									.map(
										cardOf(
											prefix,
											{ people, projects, labels, hidden: h.props.hidden },
											today(),
											nowOf(h),
										),
									),
								more: hasMoreIssues(h.queries[status]),
							},
						]
					}),
				},
				onEmit: (event) =>
					event._tag === "Moved"
						? IssueBoardMessage.Moved(event)
						: event._tag === "RequestedEdit"
							? IssueBoardMessage.Edited(event)
							: event._tag === "Opened"
								? IssueBoardMessage.Opened(event)
								: IssueBoardMessage.RequestedMore({ column: event.column }),
			}),
		)
	},
})

export const BOARD_COLUMNS: ReadonlyArray<Column> = COLUMNS
