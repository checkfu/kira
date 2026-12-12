import { listToolbar } from "./ListToolbar.ts"
import { LIST_ROW } from "./Density.ts"
import { REFUSALS } from "@kira/board/Refused"
import { Command, Head, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Effect, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import type { TaskFilter } from "@kira/board/Tasks"
import { FrameIcon, Page } from "./ui/uicontext/components/AppFrame.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { Value } from "./ui/uicontext/components/domain/Record.ts"
import { accepted, Outcome, pending, refused } from "./ui/uicontext/components/domain/Outcome.ts"
import { showToast, ToastProvider } from "./ui/uicontext/components/Toast.ts"
import { RecordList } from "./ui/uicontext/components/RecordList.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { text } from "./text.stylex.ts"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"
import {
	Chosen,
	FilterBar,
	FilterField,
	FilterMenu,
	filterOf,
	nothingChosen,
	picked,
} from "./FilterBar.ts"
import { BOARD_COLUMNS, TaskBoard } from "./TaskBoard.ts"
import { changeOf, listFields, TASK_KEYS, toItem } from "./fields.ts"
import type { Status as StatusType } from "./Task.ts"
import { Status, taskKey } from "./Task.ts"
import type { Writing } from "./NewTask.ts"
import { closedDraft, DraftSchema, NewTaskDialog, pick, writing } from "./NewTask.ts"
import { closedPicker, openPicker, PickerKey } from "./TaskPickers.ts"
import type { PaletteState as PaletteStateType } from "./ActionsPalette.ts"
import { ActionsPalette, openPalette, paletteEntries, PaletteState } from "./ActionsPalette.ts"
import { AppRoute, projectHref } from "./routes.ts"
import { SavedViews } from "./SavedViews.ts"
import { ProjectTabs } from "./ProjectTabs.ts"
import {
	countsOf,
	editTask,
	hasMoreTasks,
	loadedTasks,
	totalOf,
	liveProjectsOf,
	projectsOf,
	failureText,
	FileTask,
	GetMe,
	People,
	peopleOf,
	Projects,
	TaskCounts,
	Tasks,
	NOT_LOADED,
	readFailed,
	prefixShown,
	Agents,
	agentsOf,
} from "./Kira.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { NotLoaded } from "./NotLoaded.ts"
import { SegmentedControl } from "./ui/uicontext/components/SegmentedControl.ts"

export const TasksPageMessage = UiSchema.TaggedEnum({
	ChoseTab: { tab: Schema.Literals(["all", "active", "backlog"]) },
	ChangedComposer: { open: Schema.Boolean },
	ComposedInGroup: { group: Schema.String },
	UpdatedTitle: { title: Schema.String },
	UpdatedDescription: { description: Schema.String },
	OpenedPicker: { key: PickerKey },
	ClosedPicker: {},
	TypedQuery: { query: Schema.String },
	PickedChoice: { value: Schema.String },
	SubmittedNewTask: {},
	CreatedTask: { id: Schema.String, number: Schema.Int, title: Schema.String },
	FreshFaded: { id: Schema.String },
	FailedCreateTask: { reason: Schema.String },
	RequestedEdit: { request: Schema.String, item: Schema.String, key: Schema.String, value: Value },
	RequestedAction: { action: Schema.String, items: Schema.Array(Schema.String) },
	ClosedPalette: {},
	TypedPalette: { query: Schema.String },
	MovedPalette: { highlight: Schema.Int },
	ChosePalette: { id: Schema.String },
	EditSettled: { request: Schema.String, reason: Schema.NullOr(Schema.String) },
	RequestedMore: {},
	OpenedFilter: {},
	ClosedFilter: {},
	TypedFilter: { query: Schema.String },
	PickedFilter: { value: Schema.String },
	RemovedFilter: { field: FilterField },
	ChoseLayout: { layout: Schema.Literals(["list", "board"]) },
	Went: {},
})

/** How long a row the page just added stays tinted before it fades back. */
const FRESH_FOR = "2 seconds"

/** Lets go of a just-added row after a moment, so only the newest stands out. */
const FadeFresh = Command.make("FadeFresh", { args: { id: Schema.String } }, ({ id }) =>
	Effect.sleep(FRESH_FOR).pipe(Effect.as(TasksPageMessage.FreshFaded({ id }))),
)

const fileTask = (draft: Writing) => {
	return FileTask.make({
		task: {
			title: draft.title.trim(),
			description: draft.description,
			status: draft.status,
			priority: draft.priority,
			assignee: draft.assignee,
			project: draft.project,
		},
	}).pipe(
		Command.match({
			onSuccess: (task) =>
				TasksPageMessage.CreatedTask({ id: task.id, number: task.number, title: task.title }),
			onFailure: (failure) => TasksPageMessage.FailedCreateTask({ reason: failureText(failure) }),
		}),
	)
}

type Tab = "all" | "active" | "backlog"

const TABS: ReadonlyArray<{ readonly tab: Tab; readonly label: string }> = [
	{ tab: "all", label: "All tasks" },
	{ tab: "active", label: "Active" },
	{ tab: "backlog", label: "Backlog" },
]

/** The statuses a tab lists, or undefined for every status. */
const statusesOf = (tab: Tab): ReadonlyArray<StatusType> | undefined =>
	tab === "all" ? undefined : tab === "backlog" ? ["backlog"] : ["todo", "in_progress", "in_review"]

/** Whether the page shows a board: Triage is always a list. */
const onBoard = (list: TaskList, layout: "list" | "board") =>
	layout === "board" && list !== "triage"

/** Which tasks the page lists: a project's, or every one. */
const within = (project: string | null) => (project === null ? {} : { project })

/** The lists the page shows: every task, the ones assigned to me, or triage. */
const TaskList = Schema.Literals(["all", "mine", "triage"])
type TaskList = typeof TaskList.Type

const TITLES: Record<TaskList, string> = { all: "Tasks", mine: "My tasks", triage: "Triage" }

/**
 * The filter a list reads with, before its tab: undefined while "mine" waits
 * to know who I am.
 */
const listFilter = (
	props: { readonly project: string | null; readonly list: TaskList },
	me: AsyncResult.AsyncResult<{ readonly email: string }, unknown>,
	chosen: Chosen,
): TaskFilter | undefined => {
	// what the reader chose narrows the list; what the list itself is (a project, mine, triage) holds
	const base = { ...filterOf(chosen), ...within(props.project) }
	switch (props.list) {
		case "all":
			return base
		case "triage":
			return { ...base, statuses: ["triage"] }
		case "mine":
			return AsyncResult.isSuccess(me) ? { ...base, assignee: me.value.email } : undefined
	}
}

const styles = stylex.create({
	newTask: {
		color: { default: color.muted, ":hover": color.fg },
		fontSize: text.base,
		fontWeight: 500,
		gap: 6,
	},

	list: {
		flexGrow: 1,
		minHeight: 0,
		display: "flex",
		flexDirection: "column",
	},
})

const projectOf = (id: string | null) => (id === null ? null : id)

export const TasksPage = Html.component({
	name: "TasksPage",
	// the pieces' words: Kira's, from the shell
	reads: { locale: localeSource },
	/** The project whose tasks to list, or null for every task. */
	props: Schema.Struct({
		project: Schema.NullOr(Schema.String),
		list: TaskList,
		/** from the address (`?view=board`), so a link and a reload keep it */
		layout: Schema.Literals(["list", "board"]),
		/** the saved view this page shows: the list starts as it was saved */
		view: Schema.optional(
			Schema.Struct({
				id: Schema.String,
				tab: Schema.Literals(["all", "active", "backlog"]),
				chosen: Chosen,
			}),
		),
	}),
	model: Schema.Struct({
		tab: Schema.Literals(["all", "active", "backlog"]),
		draft: DraftSchema,
		fresh: Schema.Array(Schema.String),
		outcomes: Schema.Array(Outcome),
		palette: Schema.NullOr(PaletteState),
		chosen: Chosen,
		filterMenu: FilterMenu,
	}),
	message: TasksPageMessage,
	queries: {
		me: { query: GetMe, args: () => ({}) },
		// A page at a time, in the order the list shows them: more as the reader scrolls.
		tasks: {
			query: Tasks,
			args: ({ props, model, queries }) => {
				const filter = listFilter(props, queries.me, model.chosen)
				// triage is one status, oldest first; the other lists take the tab's statuses
				const tab = props.list === "triage" ? undefined : statusesOf(model.tab)
				const statuses =
					tab === undefined
						? filter?.statuses
						: filter?.statuses === undefined
							? tab
							: tab.filter((status) => filter.statuses?.includes(status))
				// the board reads its own columns
				return filter === undefined || onBoard(props.list, props.layout)
					? undefined
					: {
							order: props.list === "triage" ? ("oldest" as const) : ("board" as const),
							filter: { ...filter, ...(statuses === undefined ? {} : { statuses }) },
						}
			},
		},
		// What each group's header says: the list holds only its first pages.
		counts: {
			query: TaskCounts,
			args: ({ props, model, queries }) => {
				const filter = listFilter(props, queries.me, model.chosen)
				return filter === undefined ? undefined : { filter }
			},
		},
		projects: { query: Projects, args: () => ({}) },
		people: { query: People, args: () => ({}) },
		agents: { query: Agents, args: () => ({}) },
	},
}).make({
	init: ($) => ({
		tab: $.props.view?.tab ?? ("all" as const),
		draft: closedDraft,
		fresh: [],
		outcomes: [],
		palette: null,
		chosen: $.props.view?.chosen ?? nothingChosen,
		filterMenu: null,
	}),
	update: ($, message) => {
		const inProject = projectOf($.props.project)
		const loaded = () => loadedTasks($.queries.tasks)
		const people = () => peopleOf($.queries.people)
		const me = () => (AsyncResult.isSuccess($.queries.me) ? $.queries.me.value : undefined)
		const selectedTasks = (items: ReadonlyArray<string>) =>
			loaded().filter((task) => items.includes(task.id))
		const palette = (part: Partial<PaletteStateType>) =>
			$.evolve({ palette: (p) => (p === null ? null : { ...p, ...part }) })
		const draft = (change: (d: Writing) => Writing) =>
			$.evolve({ draft: (d) => (d._tag === "Writing" ? change(d) : d) })
		return TasksPageMessage.match(message, {
			ChoseTab: ({ tab }) => $.evolve({ tab }),
			// the layout lives in the address: choosing one replaces it, and the page follows
			ChoseLayout: ({ layout }) => {
				const search = layout === "board" ? { view: "board" as const } : {}
				const { project, list, view } = $.props
				return $.run(
					Router.replace(
						AppRoute,
						// a saved view keeps its own address: the layout chosen here rides on it
						view !== undefined
							? AppRoute.View({ params: { id: view.id }, search: { layout } })
							: project !== null
								? AppRoute.ProjectTasks({ params: { id: project }, search })
								: list === "mine"
									? AppRoute.MyTasks({ search })
									: AppRoute.Tasks({ search }),
					).pipe(Command.as(TasksPageMessage.Went())),
				)
			},
			Went: () => $.model,
			OpenedFilter: () => $.evolve({ filterMenu: { step: "fields", query: "" } }),
			ClosedFilter: () => $.evolve({ filterMenu: null }),
			TypedFilter: ({ query }) =>
				$.evolve({ filterMenu: (menu) => (menu === null ? null : { ...menu, query }) }),
			PickedFilter: ({ value }) => {
				const next = picked($.model.filterMenu, $.model.chosen, value)
				return $.evolve({ filterMenu: next.menu, chosen: next.chosen })
			},
			RemovedFilter: ({ field }) => $.evolve({ chosen: (chosen) => ({ ...chosen, [field]: [] }) }),
			ChangedComposer: ({ open }) =>
				$.evolve({
					draft: (d) =>
						d._tag === "Saving"
							? d
							: open
								? d._tag === "Writing"
									? d
									: writing("backlog", inProject)
								: closedDraft,
				}),
			ComposedInGroup: ({ group }) => {
				const status = Schema.decodeUnknownOption(Status)(group)
				return $.evolve({
					draft: (d) =>
						d._tag === "Saving"
							? d
							: writing(status._tag === "Some" ? status.value : "backlog", inProject),
				})
			},
			UpdatedTitle: ({ title }) => draft((d) => ({ ...d, title })),
			UpdatedDescription: ({ description }) => draft((d) => ({ ...d, description })),
			OpenedPicker: ({ key }) => draft((d) => ({ ...d, picker: openPicker(key) })),
			ClosedPicker: () => draft((d) => ({ ...d, picker: closedPicker })),
			TypedQuery: ({ query }) =>
				draft((d) => ({ ...d, picker: d.picker === null ? null : { ...d.picker, query } })),
			PickedChoice: ({ value }) => draft((d) => pick(d, value)),
			SubmittedNewTask: () => {
				const d = $.model.draft
				if (d._tag !== "Writing" || d.title.trim() === "") {
					return $.model
				}
				const { picker: _, error: __, ...form } = d
				return $.evolve({ draft: { ...form, _tag: "Saving" } }).run(fileTask(d))
			},
			CreatedTask: ({ id, number, title }) =>
				$.evolve({ draft: closedDraft, fresh: (fresh) => [...fresh, id] })
					.send(
						ToastProvider,
						showToast({
							id: `filed:${id}`,
							title: `Filed ${taskKey(prefixShown($.queries.me), { number })}`,
							description: title,
							variant: "success",
						}),
					)
					.run(FadeFresh.make({ id })),
			FreshFaded: ({ id }) => $.evolve({ fresh: (fresh) => fresh.filter((f) => f !== id) }),
			FailedCreateTask: ({ reason }) =>
				$.evolve({
					draft: (d) =>
						d._tag === "Saving"
							? { ...d, _tag: "Writing", picker: closedPicker, error: reason }
							: d,
				}),
			RequestedAction: ({ action, items }) =>
				action === "actions" ? $.evolve({ palette: openPalette(items) }) : $.model,
			ClosedPalette: () => $.evolve({ palette: null }),
			TypedPalette: ({ query }) => palette({ query, highlight: 0 }),
			MovedPalette: ({ highlight }) => palette({ highlight }),
			ChosePalette: ({ id }) => {
				const open = $.model.palette
				if (open === null) {
					return $.model
				}
				const entry = paletteEntries(
					open,
					selectedTasks(open.items),
					people(),
					me(),
					liveProjectsOf($.queries.projects),
				).find((e) => e.id === id)
				if (entry === undefined) {
					return $.model
				}
				if ("step" in entry.does) {
					return palette({ step: entry.does.step, query: "", highlight: 0 })
				}
				const change = entry.does.change
				const requests = loaded()
					.filter((task) => open.items.includes(task.id))
					// named by the row and by how many edits this page has made: the list of outcomes only grows
					.map((shown) => ({ shown, request: `bulk:${shown.id}:${$.model.outcomes.length}` }))
				return $.evolve({
					palette: null,
					outcomes: (o) => [...o, ...requests.map(({ request }) => pending(request))],
				}).run(...requests.map(({ shown, request }) => editTask(request, shown, change)))
			},
			RequestedEdit: ({ request, item, key, value }) => {
				const change = changeOf(key, value)
				if (change === undefined) {
					return $.evolve({
						outcomes: (o) => [...o, refused(request, "That value can't be set here.")],
					})
				}
				const shown = loaded().find((task) => task.id === item)
				if (shown === undefined) {
					return $.evolve({
						outcomes: (o) => [...o, refused(request, REFUSALS.NotFound)],
					})
				}
				return $.evolve({ outcomes: (o) => [...o, pending(request)] }).run(
					editTask(request, shown, change),
				)
			},
			RequestedMore: () =>
				hasMoreTasks($.queries.tasks) ? $.set($.model).loadMore("tasks") : $.model,
			EditSettled: ({ request, reason }) =>
				$.evolve({
					outcomes: (o) =>
						o.map((outcome) =>
							outcome.request !== request
								? outcome
								: reason === null
									? accepted(request)
									: refused(request, reason),
						),
				}),
		})
	},
	head: ({ props, queries }) => [
		Head.title(
			props.project === null
				? TITLES[props.list]
				: `${projectsOf(queries.projects).find((p) => p.id === props.project)?.title ?? "Project"} · Tasks`,
		),
	],
	view: (h, model) => {
		const inProject = projectOf(h.props.project)
		const project =
			inProject === null
				? undefined
				: projectsOf(h.queries.projects).find((p) => p.id === inProject)
		const projects = liveProjectsOf(h.queries.projects)
		const boardFilter = listFilter(h.props, h.queries.me, model.chosen)
		const tasks = loadedTasks(h.queries.tasks)
		return Page(
			h,
			{
				trail:
					inProject === null
						? [{ label: TITLES[h.props.list] }]
						: [
								{ label: "Projects", href: AppRoute.print(AppRoute.Projects()) },
								{ label: project?.title ?? "Project", href: projectHref(inProject) },
								{ label: "Tasks" },
							],
				actions: NewTaskDialog(
					h,
					model.draft,
					peopleOf(h.queries.people),
					projects,
					{
						opened: (open) => TasksPageMessage.ChangedComposer({ open }),
						typedTitle: (title) => TasksPageMessage.UpdatedTitle({ title }),
						typedDescription: (description) => TasksPageMessage.UpdatedDescription({ description }),
						openedPicker: (key) => TasksPageMessage.OpenedPicker({ key }),
						closedPicker: TasksPageMessage.ClosedPicker(),
						typedQuery: (query) => TasksPageMessage.TypedQuery({ query }),
						picked: (value) => TasksPageMessage.PickedChoice({ value }),
						submitted: TasksPageMessage.SubmittedNewTask(),
					},
					(dialog) =>
						dialog
							.trigger(Button(h, { size: "sm", emphasis: "ghost", style: styles.newTask }))
							.children(FrameIcon(h, "plus"), "New task"),
				),
			},
			inProject !== null &&
				ProjectTabs(h, inProject, "tasks", totalOf(h.queries.counts) ?? tasks.length),
			// one row under the title: the views at the start; the filter and the layout at the end
			h.div.attrs(sx(listToolbar.bar)).children(
				h.props.list !== "triage" &&
					h.div.attrs(sx(listToolbar.start)).children(
						// one Tab stop: the arrow keys move between the views and pick one
						SegmentedControl(h, {
							key: "views",
							label: "Views",
							size: "sm",
							value: model.tab,
							options: TABS.map(({ tab, label }) => ({ value: tab, label })),
							onChange: (value) =>
								TasksPageMessage.ChoseTab({
									tab: TABS.find((each) => each.tab === value)?.tab ?? "all",
								}),
						}),
						SavedViews(h, {
							key: "saved-views",
							props: {
								home: h.props.project ?? (h.props.list === "mine" ? "mine" : "all"),
								current: h.props.view?.id ?? null,
								tab: model.tab,
								chosen: model.chosen,
								layout: h.props.layout,
							},
						}),
					),
				h.div.attrs(sx(listToolbar.end)).children(
					FilterBar(h, {
						chosen: model.chosen,
						menu: model.filterMenu,
						people: peopleOf(h.queries.people),
						projects: projectsOf(h.queries.projects),
						agents: agentsOf(h.queries.agents),
						parents: tasks
							.filter((task) => task.subtasks > 0)
							.map((task) => ({
								value: task.id,
								label: `${taskKey(prefixShown(h.queries.me), task)} ${task.title}`,
							})),
						fixed: [
							...(h.props.list === "triage" ? (["status"] as const) : []),
							...(h.props.list === "mine" ? (["assignee"] as const) : []),
							...(h.props.project === null ? [] : (["project"] as const)),
						],
						messages: {
							opened: TasksPageMessage.OpenedFilter(),
							closed: TasksPageMessage.ClosedFilter(),
							typed: (query) => TasksPageMessage.TypedFilter({ query }),
							picked: (value) => TasksPageMessage.PickedFilter({ value }),
							removed: (field) => TasksPageMessage.RemovedFilter({ field }),
						},
					}),
					h.props.list !== "triage" &&
						SegmentedControl(h, {
							key: "layout",
							label: "Layout",
							size: "sm",
							value: h.props.layout,
							options: [
								{ value: "list", label: "List" },
								{ value: "board", label: "Board" },
							],
							onChange: (value) =>
								TasksPageMessage.ChoseLayout({ layout: value === "board" ? "board" : "list" }),
						}),
				),
			),
			onBoard(h.props.list, h.props.layout)
				? boardFilter === undefined
					? null
					: TaskBoard(h, {
							props: {
								filter: boardFilter,
								statuses: BOARD_COLUMNS.filter(
									(status) =>
										(statusesOf(model.tab)?.includes(status) ?? true) &&
										(boardFilter.statuses?.includes(status) ?? true),
								),
							},
						})
				: h.div.attrs(sx(styles.list)).children(
						RecordList(h, {
							props: {
								pageKeys: true,
								rowHeight: LIST_ROW,
								label: "Tasks",
								records: tasks.map(toItem(prefixShown(h.queries.me))),
								more: hasMoreTasks(h.queries.tasks),
								...(countsOf(h.queries.counts) === undefined
									? {}
									: { totals: countsOf(h.queries.counts) }),
								loading: AsyncResult.isInitial(h.queries.tasks),
								fields: listFields(
									peopleOf(h.queries.people),
									projectsOf(h.queries.projects),
									agentsOf(h.queries.agents),
								),
								view: { groupBy: "status", sort: [{ key: "priority", direction: "asc" }] },
								columns: [
									{ key: "priority", at: "start", iconOnly: true },
									{ key: "status", at: "start", iconOnly: true },
									...(inProject === null ? [{ key: "project" }] : []),
									{ key: "subtasks" },
									{ key: "created" },
									{ key: "delegate", iconOnly: true },
									{ key: "assignee", iconOnly: true },
								],
								shortcuts: TASK_KEYS,
								actions: [{ id: "actions", label: "Actions" }],
								barFields: false,
								prefixAt: 1,
								noPeekButton: true,
								create: "New task",
								noun: { one: "task", other: "tasks" },
								empty: readFailed(h.queries.tasks)
									? { title: "Couldn't load the tasks", hint: NOT_LOADED, art: "statuses" }
									: {
											title: inProject === null ? "No tasks yet" : "No tasks in this project yet",
											hint: "File the first one above.",
											art: "statuses",
										},
								fresh: model.fresh,
								outcomes: model.outcomes,
							},
							slots: {
								empty: readFailed(h.queries.tasks)
									? NotLoaded(h, { key: "not-loaded", props: { what: "the tasks" } })
									: null,
							},
							onEmit: only({
								RequestedEdit: (edit) => TasksPageMessage.RequestedEdit(edit),
								RequestedAction: ({ action, items }) =>
									TasksPageMessage.RequestedAction({ action, items }),
								RequestedMore: () => TasksPageMessage.RequestedMore(),
								RequestedCreate: ({ group }) =>
									TasksPageMessage.ComposedInGroup({ group: group ?? "" }),
							}),
						}),
					),
			model.palette === null
				? null
				: ActionsPalette(
						h,
						model.palette,
						paletteEntries(
							model.palette,
							tasks.filter((task) => model.palette?.items.includes(task.id)),
							peopleOf(h.queries.people),
							AsyncResult.isSuccess(h.queries.me) ? h.queries.me.value : undefined,
							projects,
						),
						{
							closed: TasksPageMessage.ClosedPalette(),
							typed: (query) => TasksPageMessage.TypedPalette({ query }),
							moved: (highlight) => TasksPageMessage.MovedPalette({ highlight }),
							chose: (id) => TasksPageMessage.ChosePalette({ id }),
						},
					),
		)
	},
})
