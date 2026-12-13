import { listToolbar } from "./ListToolbar.ts"
import { SegmentedControl } from "./ui/uicontext/components/SegmentedControl.ts"
import { LIST_ROW } from "./Density.ts"
import { dayLabel } from "./Dates.ts"
import { REFUSALS } from "@kira/board/Refused"
import { Command, Head, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Day } from "@kira/board/Values"
import { FrameIcon, Page } from "./ui/uicontext/components/AppFrame.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import type { Item, Property } from "./ui/uicontext/components/domain/Record.ts"
import { Value } from "./ui/uicontext/components/domain/Record.ts"
import { accepted, Outcome, pending, refused } from "./ui/uicontext/components/domain/Outcome.ts"
import { RecordList } from "./ui/uicontext/components/RecordList.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { text } from "./text.stylex.ts"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"
import type { Person } from "./Issue.ts"
import { Priority } from "./Issue.ts"
import { healthField, priorityField } from "./fields.ts"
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
	dateProject,
	NewProjectDialog,
	pickProject,
	ProjectDraftSchema,
	writingProject,
} from "./NewProject.ts"
import { AppRoute, projectHref } from "./routes.ts"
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

type Tab = "all" | "active" | "backlog" | "closed"
const TabSchema = Schema.Literals(["all", "active", "backlog", "closed"])

const TABS: ReadonlyArray<{ readonly tab: Tab; readonly label: string }> = [
	{ tab: "all", label: "All projects" },
	{ tab: "active", label: "Active" },
	{ tab: "backlog", label: "Backlog" },
	{ tab: "closed", label: "Closed" },
]

export const ProjectsPageMessage = UiSchema.TaggedEnum({
	ChoseTab: { tab: TabSchema },
	ChangedComposer: { open: Schema.Boolean },
	/** The progress read so far stops short of the list. */
	ComposedInGroup: { group: Schema.String },
	UpdatedTitle: { title: Schema.String },
	UpdatedDescription: { description: Schema.String },
	OpenedPicker: { key: ProjectPickerKey },
	ClosedPicker: {},
	TypedQuery: { query: Schema.String },
	PickedChoice: { value: Schema.String },
	PickedDay: { key: Schema.Literals(["start", "target"]), day: Schema.NullOr(Day) },
	SubmittedNewProject: {},
	CreatedProject: { id: Schema.String },
	FailedCreateProject: { reason: Schema.String },
	RequestedEdit: { request: Schema.String, item: Schema.String, key: Schema.String, value: Value },
	EditSettled: { request: Schema.String, reason: Schema.NullOr(Schema.String) },
	/** open a project's page: Enter on its row, or Open on its peek */
	RequestedOpen: { item: Schema.String },
	WentToProject: {},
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
	{ ...healthField, required: false, empty: "No updates", readOnly: "From its latest update" },
	{ key: "target", label: "Target date", kind: "text", empty: "No target" },
	{
		key: "issues",
		label: "Issues",
		kind: "number",
		readOnly: "How many issues the project holds",
	},
	{
		key: "progress",
		label: "Status",
		kind: "number",
		format: { style: "percent", decimals: 0, ring: true },
		readOnly: "Worked out from the project's issues",
	},
]

const toProjectItem = (project: Project, progress: Progress): Item => ({
	id: project.id,
	title: project.title,
	href: projectHref(project.id),
	values: {
		status: project.status,
		priority: project.priority === "none" ? null : project.priority,
		lead: project.lead,
		health: project.health,
		target: dayLabel(project.target),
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
	newProject: {
		color: { default: color.muted, ":hover": color.fg },
		fontSize: text.base,
		fontWeight: 500,
		gap: 6,
	},
	list: { flexGrow: 1, minHeight: 0, display: "flex", flexDirection: "column" },
})

export const ProjectsPage = Html.component({
	name: "ProjectsPage",
	// the pieces' words: Kira's, from the shell
	reads: { locale: localeSource },
	model: Schema.Struct({
		tab: TabSchema,
		draft: ProjectDraftSchema,
		fresh: Schema.Array(Schema.String),
		outcomes: Schema.Array(Outcome),
	}),
	message: ProjectsPageMessage,
	queries: {
		projects: { query: Projects, args: () => ({}) },
		people: { query: People, args: () => ({}) },
	},
}).make({
	init: () => ({ tab: "all", draft: closedProjectDraft, fresh: [], outcomes: [] }),
	update: ($, message) => {
		const draft = (change: (d: ProjectWriting) => ProjectWriting) =>
			$.evolve({ draft: (d) => (d._tag === "Writing" ? change(d) : d) })
		return ProjectsPageMessage.match(message, {
			ChoseTab: ({ tab }) => $.evolve({ tab }),
			ChangedComposer: ({ open }) =>
				$.evolve({
					draft: (d) =>
						d._tag === "Saving"
							? d
							: open
								? d._tag === "Writing"
									? d
									: writingProject()
								: closedProjectDraft,
				}),
			RequestedOpen: ({ item }) =>
				$.run(
					Router.push(AppRoute, AppRoute.Project({ params: { id: item } })).pipe(
						Command.as(ProjectsPageMessage.WentToProject()),
					),
				),
			WentToProject: () => $.model,
			ComposedInGroup: ({ group }) => {
				const status = decodeStatus(group)
				return $.evolve({
					draft: (d) =>
						d._tag === "Saving"
							? d
							: writingProject(status._tag === "Some" ? status.value : "backlog"),
				})
			},
			UpdatedTitle: ({ title }) => draft((d) => ({ ...d, title })),
			UpdatedDescription: ({ description }) => draft((d) => ({ ...d, description })),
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
			RequestedEdit: ({ request, item, key, value }) => {
				const change = projectChangeOf(key, value)
				if (change === undefined) {
					return $.evolve({
						outcomes: (o) => [...o, refused(request, "That value can't be set here.")],
					})
				}
				const shown = projectsOf($.queries.projects).find((project) => project.id === item)
				if (shown === undefined) {
					return $.evolve({
						outcomes: (o) => [...o, refused(request, REFUSALS.NotFound)],
					})
				}
				return $.evolve({ outcomes: (o) => [...o, pending(request)] }).run(
					editProject(request, shown, change),
				)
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
	view: (h, model) => {
		const people = peopleOf(h.queries.people)
		const progress = progressByProject(h.queries.projects)
		const projects = projectsOf(h.queries.projects).filter(
			(project) =>
				!project.archived && (model.tab === "all" || projectGroup(project.status) === model.tab),
		)
		return Page(
			h,
			{
				trail: [{ label: "Projects" }],
				actions: NewProjectDialog(
					h,
					model.draft,
					people,
					{
						opened: (open) => ProjectsPageMessage.ChangedComposer({ open }),
						typedTitle: (title) => ProjectsPageMessage.UpdatedTitle({ title }),
						typedDescription: (description) =>
							ProjectsPageMessage.UpdatedDescription({ description }),
						openedPicker: (key) => ProjectsPageMessage.OpenedPicker({ key }),
						closedPicker: ProjectsPageMessage.ClosedPicker(),
						typedQuery: (query) => ProjectsPageMessage.TypedQuery({ query }),
						picked: (value) => ProjectsPageMessage.PickedChoice({ value }),
						dated: (key, day) => ProjectsPageMessage.PickedDay({ key, day }),
						submitted: ProjectsPageMessage.SubmittedNewProject(),
					},
					(dialog) =>
						dialog
							.trigger(Button(h, { size: "sm", emphasis: "ghost", style: styles.newProject }))
							.children(FrameIcon(h, "plus"), "New project"),
				),
			},
			h.div.attrs(sx(listToolbar.bar)).children(
				h.div.attrs(sx(listToolbar.start)).children(
					SegmentedControl(h, {
						key: "views",
						label: "Views",
						size: "sm",
						value: model.tab,
						options: TABS.map(({ tab, label }) => ({ value: tab, label })),
						onChange: (value) =>
							ProjectsPageMessage.ChoseTab({
								tab: TABS.find((each) => each.tab === value)?.tab ?? "all",
							}),
					}),
				),
			),
			h.div.attrs(sx(styles.list)).children(
				RecordList(h, {
					props: {
						pageKeys: true,
						rowHeight: LIST_ROW,
						label: "Projects",
						heads: "Name",
						records: projects.map((project) =>
							toProjectItem(project, progress.get(project.id) ?? { done: 0, total: 0 }),
						),
						loading: AsyncResult.isInitial(h.queries.projects),
						fields: projectListFields(people),
						view: { groupBy: "status", sort: [{ key: "priority", direction: "asc" }] },
						columns: [
							{ key: "priority", at: "start", iconOnly: true },
							{ key: "status", at: "start", iconOnly: true },
							{ key: "health" },
							{ key: "target" },
							{ key: "issues" },
							{ key: "progress" },
							{ key: "lead", iconOnly: true },
						],
						shortcuts: [
							{ key: "s", field: "status" },
							{ key: "p", field: "priority" },
							{ key: "l", field: "lead" },
						],
						barFields: false,
						noPeekButton: true,
						selectable: false,
						create: "New project",
						noun: { one: "project", other: "projects" },
						empty: readFailed(h.queries.projects)
							? { title: "Couldn't load the projects", hint: NOT_LOADED, art: "statuses" }
							: {
									title: "No projects yet",
									hint: "Start one to group issues toward a goal.",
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
						RequestedEdit: (edit) => ProjectsPageMessage.RequestedEdit(edit),
						RequestedCreate: ({ group }) =>
							ProjectsPageMessage.ComposedInGroup({ group: group ?? "" }),
						RequestedOpen: ({ item }) => ProjectsPageMessage.RequestedOpen({ item }),
					}),
				}),
			),
		)
	},
})
