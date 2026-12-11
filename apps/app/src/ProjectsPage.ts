import { wordsFor } from "@kira/domain/Refusals"
import { Command, Head, UiSchema } from "effect/ui"
import * as Id from "@kira/kit/Id"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Email } from "@kira/core/Email"
import { WORKSPACE } from "@kira/core/Workspace"
import { ProjectId } from "@kira/core/Project/Project.id"
import { Day, ProjectDescription, ProjectTitle } from "@kira/core/Project/Project.values"
import { FrameIcon, PageBar } from "./ui/uicontext/components/AppFrame.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import type { Item, Property } from "./ui/uicontext/components/domain/Record.ts"
import { Value } from "./ui/uicontext/components/domain/Record.ts"
import { accepted, Outcome, pending, refused } from "./ui/uicontext/components/domain/Outcome.ts"
import { RecordList } from "./ui/uicontext/components/RecordList.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { text } from "./text.stylex.ts"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"
import type { Person } from "./Task.ts"
import { Priority } from "./Task.ts"
import { priorityField } from "./fields.ts"
import type { Progress, Project, ProjectChange } from "./Project.ts"
import { dayLabel, ProjectStatus, projectGroup } from "./Project.ts"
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
import { projectHref } from "./routes.ts"
import {
	progressByProject,
	editProject,
	failureText,
	Kira,
	namesOf,
	peopleOf,
	projectCardsOf,
	projectsOf,
	textsOf,
	textsToOpen,
	NOT_LOADED,
	readFailed,
} from "./Kira.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"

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
	ProgressHasMore: {},
	ComposedInGroup: { group: Schema.String },
	UpdatedTitle: { title: Schema.String },
	UpdatedDescription: { description: Schema.String },
	OpenedPicker: { key: ProjectPickerKey },
	ClosedPicker: {},
	TypedQuery: { query: Schema.String },
	PickedChoice: { value: Schema.String },
	PickedDay: { key: Schema.Literals(["start", "target"]), day: Schema.NullOr(Day) },
	SubmittedNewProject: {},
	CreatedProject: { id: ProjectId },
	FailedCreateProject: { reason: Schema.String },
	RequestedEdit: { request: Schema.String, item: Schema.String, key: Schema.String, value: Value },
	EditSettled: { request: Schema.String, reason: Schema.NullOr(Schema.String) },
})

const createProject = (draft: ProjectWriting) => {
	const projectId = ProjectId.make(Id.picked("project"))
	return Kira.ProjectCreate.make({
		input: {
			projectId,
			title: ProjectTitle.plain(projectId, draft.title.trim()),
			description: ProjectDescription.plain(projectId, draft.description),
			status: draft.status,
			priority: draft.priority,
			lead: draft.lead,
			start: draft.start,
			target: draft.target,
		},
	}).pipe(
		Command.match({
			onSuccess: () => ProjectsPageMessage.CreatedProject({ id: projectId }),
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
	{
		key: "progress",
		label: "Progress",
		kind: "number",
		format: { style: "percent" },
		readOnly: "Worked out from the project's tasks",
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
		target: dayLabel(project.target),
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
		return { lead: value === null || value === "" ? null : Email.make(value) }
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
	page: { display: "flex", flexDirection: "column", minHeight: 0, height: "100%" },
	tabs: {
		display: "flex",
		alignItems: "center",
		gap: 6,
		height: 44,
		paddingInline: 12,
		flexShrink: 0,
	},
	tab: {
		height: 28,
		paddingInline: 11,
		borderRadius: 999,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		backgroundColor: { default: "light-dark(#ffffff, #151517)", ":hover": color.hover },
		color: { default: color.muted, ":hover": color.fg },
		fontSize: text.base,
		fontWeight: 500,
		fontFamily: "inherit",
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	tabCurrent: { backgroundColor: color.hover, borderColor: "transparent", color: color.fg },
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
		projects: { query: Kira.Projects, args: () => ({ key: WORKSPACE }) },
		// Each project's progress, counted where the tasks are kept.
		// It comes a page at a time and the list shows every project, so it reads on to the end:
		// a project past the first page would otherwise say 0%.
		progress: {
			query: Kira.TaskProjectSearch,
			args: () => ({ input: {} }),
			onChange: (pages) =>
				Option.match(AsyncResult.value(pages), {
					onNone: () => undefined,
					onSome: ({ more }) =>
						more._tag === "Available" ? ProjectsPageMessage.ProgressHasMore() : undefined,
				}),
		},
		directory: { query: Kira.Directory, args: () => ({ key: WORKSPACE }) },
		texts: {
			query: Kira.OpenTexts,
			args: ({ queries }) =>
				textsToOpen([
					...projectCardsOf(queries.projects).map((card) => card.title),
					...namesOf(queries.directory),
				]),
		},
	},
}).make({
	init: () => ({ tab: "all", draft: closedProjectDraft, fresh: [], outcomes: [] }),
	update: ($, message) => {
		const draft = (change: (d: ProjectWriting) => ProjectWriting) =>
			$.evolve({ draft: (d) => (d._tag === "Writing" ? change(d) : d) })
		return ProjectsPageMessage.match(message, {
			ChoseTab: ({ tab }) => $.evolve({ tab }),
			ProgressHasMore: () => $.set($.model).loadMore("progress"),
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
				const shown = projectsOf($.queries.projects, textsOf($.queries.texts)).find(
					(project) => project.id === item,
				)
				if (shown === undefined) {
					return $.evolve({
						outcomes: (o) => [...o, refused(request, wordsFor("NotFound"))],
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
		const texts = textsOf(h.queries.texts)
		const people = peopleOf(h.queries.directory, texts)
		const progress = progressByProject(h.queries.progress)
		const projects = projectsOf(h.queries.projects, texts).filter(
			(project) =>
				!project.archived && (model.tab === "all" || projectGroup(project.status) === model.tab),
		)
		return h.div.attrs(sx(styles.page)).children(
			PageBar(h, {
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
			}),
			h.div.attrs({ role: "tablist", "aria-label": "Views", ...sx(styles.tabs) }).children(
				TABS.map(({ tab, label }) =>
					h.button
						.key(tab)
						.attrs({
							type: "button",
							role: "tab",
							"aria-selected": tab === model.tab ? "true" : "false",
							...sx(styles.tab, tab === model.tab && styles.tabCurrent),
						})
						.on("click", ProjectsPageMessage.ChoseTab({ tab }))
						.children(label),
				),
			),
			h.div.attrs(sx(styles.list)).children(
				RecordList(h, {
					props: {
						label: "Projects",
						records: projects.map((project) =>
							toProjectItem(project, progress.get(project.id) ?? { done: 0, total: 0 }),
						),
						loading: AsyncResult.isInitial(h.queries.projects),
						fields: projectListFields(people),
						view: { groupBy: "status", sort: [{ key: "priority", direction: "asc" }] },
						columns: [
							{ key: "priority", at: "start", iconOnly: true },
							{ key: "status", at: "start", iconOnly: true },
							{ key: "progress" },
							{ key: "target" },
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
									hint: "Start one to group tasks toward a goal.",
									art: "statuses",
								},
						fresh: model.fresh,
						outcomes: model.outcomes,
					},
					onEmit: only({
						RequestedEdit: (edit) => ProjectsPageMessage.RequestedEdit(edit),
						RequestedCreate: ({ group }) =>
							ProjectsPageMessage.ComposedInGroup({ group: group ?? "" }),
					}),
				}),
			),
		)
	},
})
