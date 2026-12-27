import { ownKeysOf, ownKeysQuery } from "./OwnKeysHere.ts"
import { lookingOf, lookingSource } from "./Looking.ts"
import { FILTER_KEY, filterKey } from "./issue/Keys.ts"
import { PROJECT_FIELDS } from "./ProjectKeys.ts"
import { keptDrawn } from "./Drawn.ts"
import { listToolbar, NewInHeader, newInHeaderLabel } from "./ListToolbar.ts"
import { ownPresses } from "./ui/uicontext/components/OwnKeys.ts"
import { PillRow } from "./ui/uicontext/components/PillRow.ts"
import { LIST_ROW } from "./Density.ts"
import { dayLabel, dayToIso } from "./Dates.ts"
import { REFUSALS } from "@kira/board/Refused"
import { Command, Head, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Effect, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Day } from "@kira/board/Values"
import { Page } from "./ui/uicontext/components/AppFrame.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import type { Item, Property } from "./ui/uicontext/components/domain/Record.ts"
import { Value } from "./ui/uicontext/components/domain/Record.ts"
import { accepted, Outcome, pending, refused } from "./ui/uicontext/components/domain/Outcome.ts"
import { RecordList } from "./ui/uicontext/components/RecordList.ts"
import type { RecordListColumn } from "./ui/uicontext/components/RecordList.core.ts"
import { filterItems, isEmpty, sortItems } from "./ui/uicontext/components/domain/RecordQuery.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import type { Person } from "./Issue.ts"
import { Priority } from "./Issue.ts"
import { listAccess, priorityField } from "./fields.ts"
import type { Progress, Project, ProjectChange } from "./Project.ts"
import { ProjectStatus, projectGroup } from "./Project.ts"
import {
	leadField,
	openProjectPicker,
	ProjectPickerKey,
	projectStatusField,
} from "./ProjectPickers.ts"
import type { ProjectWriting } from "./NewProject.ts"
import {
	closedProjectDraft,
	closeProjectDraft,
	dateProject,
	discardProjectDraft,
	openProjectDraft,
	NewProjectDialog,
	pickProject,
	projectDraftAtRest,
	ProjectDraftSchema,
	writingProject,
	toProjectDescription,
} from "./NewProject.ts"
import { ProjectTimeline } from "./ProjectTimeline.ts"
import { AppRoute, projectHref } from "./routes.ts"
import { Zoom } from "./Timeline.ts"
import {
	progressByProject,
	editProject,
	failureText,
	peopleOf,
	projectsOf,
	NOT_LOADED,
	readFailed,
	CreateProject,
	People,
	Projects,
} from "./Kira.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { NotLoaded } from "./NotLoaded.ts"
import { DisplayPanel } from "./DisplayPanel.ts"
import {
	anyProjectChosen,
	nothingChosenProjects,
	pickedProject,
	ProjectChosen,
	ProjectFilterButton,
	ProjectFilterChips,
	ProjectFilterField,
	ProjectFilterMenu,
	projectFilterOf,
	withoutProjectField,
} from "./ProjectFilter.ts"
import {
	PROJECT_GROUPINGS,
	PROJECT_LAYOUTS,
	PROJECT_ORDERINGS,
	PROJECT_PROPERTIES,
	projectViewOf,
	targetDayField,
} from "./ProjectDisplay.ts"
import { onNarrow } from "./Narrow.ts"
import { pageKeys } from "./ui/uicontext/components/PageKeys.ts"

const Layout = Schema.Literals(["list", "timeline"])

type Tab = "all" | "active" | "backlog" | "closed" | "archived"
const TabSchema = Schema.Literals(["all", "active", "backlog", "closed", "archived"])

const TABS: ReadonlyArray<{ readonly tab: Tab; readonly label: string }> = [
	{ tab: "all", label: "All projects" },
	{ tab: "active", label: "Active" },
	{ tab: "backlog", label: "Backlog" },
	{ tab: "closed", label: "Closed" },
	{ tab: "archived", label: "Archived" },
]

/** Whether a tab lists a project: an archived one under Archived alone, the rest by status. */
const listedUnder = (tab: Tab, project: Pick<Project, "archived" | "status">): boolean =>
	tab === "archived"
		? project.archived
		: !project.archived && (tab === "all" || projectGroup(project.status) === tab)

const ProjectsPageMessage = UiSchema.TaggedEnum({
	ChoseTab: { tab: TabSchema },
	ChangedComposer: { open: Schema.Boolean },
	/** The progress read so far stops short of the list. */
	ComposedInGroup: { group: Schema.String },
	UpdatedTitle: { title: Schema.String },
	UpdatedDescription: { description: Schema.String },
	EnteredNewTitle: {},
	OpenedPicker: { key: ProjectPickerKey },
	ClosedPicker: {},
	Discarded: {},
	TypedQuery: { query: Schema.String },
	PickedChoice: { value: Schema.String },
	PickedDay: { key: Schema.Literals(["start", "target"]), day: Schema.NullOr(Day) },
	SubmittedNewProject: {},
	CreatedProject: { id: Schema.String },
	FailedCreateProject: { reason: Schema.String },
	/** the window turned as narrow as the frame's phone layout, or wide again */
	ChangedWidth: { narrow: Schema.Boolean },
	RequestedEdits: {
		edits: Schema.Array(
			Schema.Struct({
				request: Schema.String,
				item: Schema.String,
				key: Schema.String,
				value: Value,
			}),
		),
	},
	EditSettled: { request: Schema.String, reason: Schema.NullOr(Schema.String) },
	OpenedFilter: {},
	/** a chip's value was pressed: the menu opens on that field */
	OpenedFilterField: { field: ProjectFilterField },
	ClosedFilter: {},
	TypedFilter: { query: Schema.String },
	PickedFilter: { value: Schema.String },
	RemovedFilter: { field: ProjectFilterField },
	ClearedFilters: {},
	ChoseGrouping: { value: Schema.String },
	ChoseSubGrouping: { value: Schema.String },
	ChoseOrdering: { value: Schema.String },
	ToggledEmptyGroups: {},
	ChoseLayout: { layout: Layout },
	ChoseZoom: { zoom: Zoom },
	ToggledProperty: { key: Schema.String },
})

const createProject = (draft: ProjectWriting) => {
	return CreateProject.make({
		project: {
			title: draft.title.trim(),
			description: draft.description,
			status: draft.status,
			priority: draft.priority,
			lead: draft.lead,
			start: draft.start,
			target: draft.target,
		},
	}).pipe(
		Command.match({
			onSuccess: (project) => ProjectsPageMessage.CreatedProject({ id: project.id }),
			onFailure: (failure) =>
				ProjectsPageMessage.FailedCreateProject({ reason: failureText(failure) }),
		}),
	)
}

const projectListFields = (people: ReadonlyArray<Person>): ReadonlyArray<Property> => [
	projectStatusField,
	priorityField,
	leadField(people),
	{ key: "target", label: "Target date", kind: "text", empty: "No target" },
	targetDayField,
	{
		key: "issues",
		label: "Scope",
		kind: "number",
		readOnly: "How many issues its progress counts: every one but duplicates",
	},
	{
		key: "progress",
		// a project's status is the group it sits under: this is how far along its issues are
		label: "Progress",
		kind: "number",
		format: { style: "percent", decimals: 0, ring: true },
		readOnly: "Worked out from the project's issues",
	},
]

/**
 * Where each field sits in a row. Every named column has a width in pixels: the row of names above
 * is drawn in a smaller type, and a width in characters is measured in the element's own type, so
 * the names would sit off their columns. The target date shows only while a listed project
 * has one: on most boards none does, and the column would be a name over nothing.
 */
const projectColumns = (items: ReadonlyArray<Item>): ReadonlyArray<RecordListColumn> => {
	const anyHas = (key: string) => items.some((item) => !isEmpty(item.values[key]))
	return [
		{ key: "priority", at: "start", iconOnly: true },
		{ key: "status", at: "start", iconOnly: true },
		...(anyHas("target") ? [{ key: "target", width: 112 }] : []),
		{ key: "issues", width: 56 },
		{ key: "progress", width: 72 },
		{ key: "lead", iconOnly: true, headed: true },
	]
}

const toProjectItem = (project: Project, progress: Progress): Item => ({
	id: project.id,
	title: project.title,
	href: projectHref(project.id),
	values: {
		status: project.status,
		priority: project.priority === "none" ? null : project.priority,
		lead: project.lead,
		target: dayLabel(project.target),
		targetDay: dayToIso(project.target),
		issues: progress.total,
		progress: progress.total === 0 ? 0 : progress.done / progress.total,
	},
})

const decodeStatus = Schema.decodeUnknownOption(ProjectStatus)
const decodePriority = Schema.decodeUnknownOption(Priority)

const projectChangeOf = (key: string, value: Value): ProjectChange | undefined => {
	if (key === "title" && typeof value === "string" && value.trim() !== "") {
		return { title: value.trim() }
	}
	if (key === "status") {
		const status = decodeStatus(value)
		return status._tag === "Some" ? { status: status.value } : undefined
	}
	if (key === "priority") {
		const priority = decodePriority(value ?? "none")
		return priority._tag === "Some" ? { priority: priority.value } : undefined
	}
	if (key === "lead" && (value === null || typeof value === "string")) {
		return { lead: value === null || value === "" ? null : value }
	}
	return undefined
}

const styles = stylex.create({
	list: { flexGrow: 1, minHeight: 0, display: "flex", flexDirection: "column" },
})

export const ProjectsPage = Html.component({
	name: "ProjectsPage",
	// the pieces' words: kira's, from the shell
	reads: { looking: lookingSource, locale: localeSource },
	props: Schema.Struct({
		/** both from the address (`?view=timeline&zoom=week`), so a link and a reload keep them */
		layout: Layout,
		zoom: Zoom,
	}),
	model: Schema.Struct({
		tab: TabSchema,
		draft: ProjectDraftSchema,
		fresh: Schema.Array(Schema.String),
		outcomes: Schema.Array(Outcome),
		/** what the filter keeps, and its menu */
		chosen: ProjectChosen.pipe(
			Schema.withDecodingDefaultKey(Effect.succeed(nothingChosenProjects)),
		),
		filterMenu: ProjectFilterMenu.pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
		/** how the rows show: null is the list's own (by status; by priority) */
		grouping: Schema.NullOr(Schema.String).pipe(
			Schema.withDecodingDefaultKey(Effect.succeed(null)),
		),
		subGrouping: Schema.NullOr(Schema.String).pipe(
			Schema.withDecodingDefaultKey(Effect.succeed(null)),
		),
		ordering: Schema.NullOr(Schema.String).pipe(
			Schema.withDecodingDefaultKey(Effect.succeed(null)),
		),
		emptyGroups: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
		/** the properties pressed off in Display */
		hidden: Schema.Array(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
		/** the frame is narrow: the views and the buttons share one line, the views scrolling (Narrow.ts) */
		narrow: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
	}),
	message: ProjectsPageMessage,
	restore: (model) => ({ ...model, draft: projectDraftAtRest(model.draft) }),
	queries: {
		preferences: ownKeysQuery,
		projects: { query: Projects, args: () => ({}) },
		people: { query: People, args: () => ({}) },
	},
}).make({
	init: () => ({
		tab: "all",
		draft: closedProjectDraft,
		fresh: [],
		outcomes: [],
		chosen: nothingChosenProjects,
		filterMenu: null,
		grouping: null,
		subGrouping: null,
		ordering: null,
		emptyGroups: false,
		hidden: [],
		narrow: false,
	}),
	// F opens the filter, as on the issues
	subscriptions: ($) => [
		onNarrow((narrow) => ProjectsPageMessage.ChangedWidth({ narrow })),
		pageKeys(
			ownPresses(ownKeysOf($), [{ ...FILTER_KEY, message: ProjectsPageMessage.OpenedFilter() }]),
		),
	],
	update: ($, message) => {
		const draft = (change: (d: ProjectWriting) => ProjectWriting) =>
			$.evolve({ draft: (d) => (d._tag === "Writing" ? change(d) : d) })
		const readdress = (layout: typeof Layout.Type, zoom: Zoom) =>
			$.run(
				Router.replace(
					AppRoute,
					AppRoute.Projects({
						search:
							layout === "list" ? {} : { view: layout, ...(zoom === "month" ? {} : { zoom }) },
					}),
				).pipe(Command.asNoop),
			)
		return ProjectsPageMessage.match(message, {
			ChoseTab: ({ tab }) => $.evolve({ tab }),
			ChoseLayout: ({ layout }) => readdress(layout, $.props.zoom),
			ChoseZoom: ({ zoom }) => readdress($.props.layout, zoom),
			OpenedFilter: () => $.evolve({ filterMenu: { step: "fields", query: "" } }),
			OpenedFilterField: ({ field }) => $.evolve({ filterMenu: { step: field, query: "" } }),
			ClosedFilter: () => $.evolve({ filterMenu: null }),
			TypedFilter: ({ query }) =>
				$.evolve({
					filterMenu: $.model.filterMenu === null ? null : { ...$.model.filterMenu, query },
				}),
			PickedFilter: ({ value }) => {
				const next = pickedProject($.model.filterMenu, $.model.chosen, value)
				return $.evolve({ filterMenu: next.menu, chosen: next.chosen })
			},
			RemovedFilter: ({ field }) =>
				$.evolve({ chosen: withoutProjectField($.model.chosen, field) }),
			ClearedFilters: () => $.evolve({ chosen: nothingChosenProjects }),
			ChoseGrouping: ({ value }) =>
				$.evolve({
					grouping: PROJECT_GROUPINGS.some((each) => each.value === value) ? value : null,
				}),
			ChoseSubGrouping: ({ value }) =>
				$.evolve({
					subGrouping: PROJECT_GROUPINGS.some((each) => each.value === value) ? value : null,
				}),
			ChoseOrdering: ({ value }) =>
				$.evolve({
					ordering: PROJECT_ORDERINGS.some((each) => each.value === value) ? value : null,
				}),
			ChangedWidth: ({ narrow }) => $.evolve({ narrow }),
			ToggledEmptyGroups: () => $.evolve({ emptyGroups: !$.model.emptyGroups }),
			ToggledProperty: ({ key }) =>
				$.evolve({
					hidden: $.model.hidden.includes(key)
						? $.model.hidden.filter((each) => each !== key)
						: [...$.model.hidden, key],
				}),
			// what was written is kept as the dialog closes, and taken up again as it opens
			ChangedComposer: ({ open }) =>
				$.evolve({
					draft: (d) =>
						open && !lookingOf($) ? openProjectDraft(d, writingProject()) : closeProjectDraft(d),
				}),
			Discarded: () => $.evolve({ draft: discardProjectDraft }),
			ComposedInGroup: ({ group }) => {
				const status = decodeStatus(group)
				const start = status._tag === "Some" ? status.value : "backlog"
				// what was kept is taken up again, in that group's status
				return $.evolve({
					draft: (d) => {
						const next = openProjectDraft(d, writingProject(start))
						return next._tag === "Writing" ? { ...next, status: start } : next
					},
				})
			},
			UpdatedTitle: ({ title }) => draft((d) => ({ ...d, title })),
			UpdatedDescription: ({ description }) => draft((d) => ({ ...d, description })),
			EnteredNewTitle: () => $.run(toProjectDescription()),
			OpenedPicker: ({ key }) => draft((d) => ({ ...d, picker: openProjectPicker(key) })),
			ClosedPicker: () => draft((d) => ({ ...d, picker: null })),
			TypedQuery: ({ query }) =>
				draft((d) => ({ ...d, picker: d.picker === null ? null : { ...d.picker, query } })),
			PickedChoice: ({ value }) => draft((d) => pickProject(d, value)),
			PickedDay: ({ key, day }) => draft((d) => dateProject(d, key, day)),
			SubmittedNewProject: () => {
				const d = $.model.draft
				if (d._tag !== "Writing" || d.title.trim() === "") {
					return $.model
				}
				const { picker: _, error: __, ...form } = d
				return $.evolve({ draft: { ...form, _tag: "Saving" } }).run(createProject(d))
			},
			CreatedProject: ({ id }) =>
				$.evolve({ draft: closedProjectDraft, fresh: (fresh) => [...fresh, id] }),
			FailedCreateProject: ({ reason }) =>
				$.evolve({
					draft: (d) =>
						d._tag === "Saving" ? { ...d, _tag: "Writing", picker: null, error: reason } : d,
				}),
			RequestedEdits: ({ edits }) => {
				const outcomes: Array<Outcome> = []
				const runs: Array<ReturnType<typeof editProject>> = []
				for (const { request, item, key, value } of edits) {
					const change = projectChangeOf(key, value)
					const shown = projectsOf($.queries.projects).find((project) => project.id === item)
					if (change === undefined) {
						outcomes.push(refused(request, "That value can't be set here."))
					} else if (shown === undefined) {
						outcomes.push(refused(request, REFUSALS.NotFound))
					} else {
						outcomes.push(pending(request))
						runs.push(editProject(request, shown, change))
					}
				}
				return $.evolve({ outcomes: (o) => [...o, ...outcomes] }).run(...runs)
			},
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
	head: () => [Head.title("Projects")],
	view: keptDrawn((h, model) => {
		const people = peopleOf(h.queries.people)
		const progress = progressByProject(h.queries.projects)
		const projects = projectsOf(h.queries.projects).filter((project) =>
			listedUnder(model.tab, project),
		)
		const records = projects.map((project) =>
			toProjectItem(project, progress.get(project.id) ?? { done: 0, total: 0 }),
		)
		const looking = lookingOf(h)
		const fields = listAccess(projectListFields(people), looking)
		const timeline = h.props.layout === "timeline"
		// the timeline has no list to filter and order its rows: they are the list's, one under another
		const byId = new Map(projects.map((project) => [project.id, project]))
		const onTimeline = timeline
			? sortItems(
					filterItems(records, projectFilterOf(model.chosen), fields),
					fields,
					projectViewOf(model).sort,
					undefined,
				).flatMap(({ id }) => byId.get(id) ?? [])
			: []
		return Page(
			h,
			{
				trail: [{ label: "Projects" }],
				actions:
					!looking &&
					NewProjectDialog(
						h,
						model.draft,
						people,
						{
							opened: (open) => ProjectsPageMessage.ChangedComposer({ open }),
							typedTitle: (title) => ProjectsPageMessage.UpdatedTitle({ title }),
							typedDescription: (description) =>
								ProjectsPageMessage.UpdatedDescription({ description }),
							enteredTitle: ProjectsPageMessage.EnteredNewTitle(),
							openedPicker: (key) => ProjectsPageMessage.OpenedPicker({ key }),
							closedPicker: ProjectsPageMessage.ClosedPicker(),
							typedQuery: (query) => ProjectsPageMessage.TypedQuery({ query }),
							picked: (value) => ProjectsPageMessage.PickedChoice({ value }),
							dated: (key, day) => ProjectsPageMessage.PickedDay({ key, day }),
							submitted: ProjectsPageMessage.SubmittedNewProject(),
							discarded: ProjectsPageMessage.Discarded(),
						},
						(dialog) =>
							dialog.trigger(NewInHeader(h)).children(...newInHeaderLabel(h, "New project")),
					),
			},
			h.div.attrs(sx(listToolbar.bar, model.narrow && listToolbar.barNarrow)).children(
				h.div.attrs(sx(listToolbar.start, model.narrow && listToolbar.startNarrow)).children(
					PillRow(h, {
						key: "views",
						label: "Views",
						value: model.tab,
						options: TABS.map(({ tab, label }) => ({ value: tab, label })),
						onChange: (value) =>
							ProjectsPageMessage.ChoseTab({
								tab: TABS.find((each) => each.tab === value)?.tab ?? "all",
							}),
					}),
				),
				h.div.attrs(sx(listToolbar.end, model.narrow && listToolbar.endNarrow)).children(
					ProjectFilterButton(h, {
						shortcut: filterKey(ownKeysOf(h)),
						chosen: model.chosen,
						people,
						menu: model.filterMenu,
						messages: {
							opened: ProjectsPageMessage.OpenedFilter(),
							closed: ProjectsPageMessage.ClosedFilter(),
							typed: (query) => ProjectsPageMessage.TypedFilter({ query }),
							picked: (value) => ProjectsPageMessage.PickedFilter({ value }),
						},
					}),
					DisplayPanel(h, {
						key: "display",
						props: {
							layouts: PROJECT_LAYOUTS,
							layout: h.props.layout,
							groupings: PROJECT_GROUPINGS,
							orderings: PROJECT_ORDERINGS,
							groupingStarts: "status",
							orderingStarts: "priority",
							grouping: model.grouping,
							ordering: model.ordering,
							subGrouping: model.subGrouping,
							shows: timeline
								? []
								: [
										{
											key: "emptyGroups",
											label: "Empty groups",
											on: model.emptyGroups,
											starts: false,
										},
									],
							groups: !timeline,
							properties: timeline ? [] : PROJECT_PROPERTIES,
							hidden: model.hidden,
							csv: false,
						},
						onEmit: only({
							ChoseDisplay: ({ choice, value }) =>
								choice === "layout"
									? ProjectsPageMessage.ChoseLayout({
											layout: value === "timeline" ? "timeline" : "list",
										})
									: choice === "grouping"
										? ProjectsPageMessage.ChoseGrouping({ value })
										: choice === "subGrouping"
											? ProjectsPageMessage.ChoseSubGrouping({ value })
											: choice === "ordering"
												? ProjectsPageMessage.ChoseOrdering({ value })
												: undefined,
							ToggledProperty: ({ key }) => ProjectsPageMessage.ToggledProperty({ key }),
							ToggledShown: () => ProjectsPageMessage.ToggledEmptyGroups(),
						}),
					}),
				),
			),
			// what is chosen, in a row of its own under the toolbar
			ProjectFilterChips(h, {
				chosen: model.chosen,
				people,
				removed: (field) => ProjectsPageMessage.RemovedFilter({ field }),
				reopened: (field) => ProjectsPageMessage.OpenedFilterField({ field }),
				added: ProjectsPageMessage.OpenedFilter(),
				cleared: ProjectsPageMessage.ClearedFilters(),
			}),
			h.div.attrs(sx(styles.list)).children(
				onTimeline.length > 0
					? ProjectTimeline(h, {
							key: "timeline",
							props: { projects: onTimeline, zoom: h.props.zoom },
							onEmit: only({ ChoseZoom: ({ zoom }) => ProjectsPageMessage.ChoseZoom({ zoom }) }),
						})
					: RecordList(h, {
							key: looking ? "read" : "edit",
							props: {
								ownKeys: ownKeysOf(h),
								pageKeys: true,
								rowHeight: LIST_ROW,
								label: "Projects",
								heads: "Name",
								records,
								loading: AsyncResult.isInitial(h.queries.projects),
								fields,
								view: {
									...projectViewOf(model),
									...(anyProjectChosen(model.chosen)
										? { filter: projectFilterOf(model.chosen) }
										: {}),
								},
								columns: projectColumns(records).filter(
									(column) => !model.hidden.includes(column.key),
								),
								...(looking ? {} : { shortcuts: PROJECT_FIELDS }),
								barFields: false,
								noPeekButton: true,
								selectable: false,
								...(looking ? {} : { create: "New project" }),
								noun: { one: "project", other: "projects" },
								empty: readFailed(h.queries.projects)
									? { title: "Couldn't load the projects", hint: NOT_LOADED, art: "statuses" }
									: model.tab === "archived"
										? {
												title: "No archived projects",
												hint: "A project archived from its page is kept here, to open and restore.",
												art: "statuses",
											}
										: {
												title: "No projects yet",
												hint: "A project groups issues toward a goal.",
												...(looking ? {} : { create: "New project" }),
												art: "statuses",
											},
								fresh: model.fresh,
								outcomes: model.outcomes,
							},
							slots: {
								empty: readFailed(h.queries.projects)
									? NotLoaded(h, { key: "not-loaded", props: { what: "the projects" } })
									: null,
							},
							onEmit: only({
								RequestedEdits: ({ edits }) => ProjectsPageMessage.RequestedEdits({ edits }),
								RequestedCreate: ({ group }) =>
									ProjectsPageMessage.ComposedInGroup({ group: group ?? "" }),
							}),
						}),
			),
		)
	}),
})
