import { Command, Head, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { IssueId } from "@kira/issues/Issue.id"
import { IssueDescription, IssueTitle } from "@kira/issues/Issue.values"
import { WORKSPACE } from "@kira/core/Workspace"
import { FrameIcon, PageBar } from "./ui/uicontext/components/AppFrame.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { Value } from "./ui/uicontext/components/domain/Record.ts"
import { accepted, Outcome, pending, refused } from "./ui/uicontext/components/domain/Outcome.ts"
import { RecordList } from "./ui/uicontext/components/RecordList.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { text } from "./text.stylex.ts"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"
import { changeOf, listFields, toItem } from "./fields.ts"
import type { Status as StatusType } from "./Issue.ts"
import { Status } from "./Issue.ts"
import type { Writing } from "./NewIssue.ts"
import { closedDraft, DraftSchema, NewIssueDialog, pick, writing } from "./NewIssue.ts"
import { closedPicker, openPicker, PickerKey } from "./IssuePickers.ts"
import type { PaletteState as PaletteStateType } from "./ActionsPalette.ts"
import { ActionsPalette, openPalette, paletteEntries, PaletteState } from "./ActionsPalette.ts"
import { ProjectId } from "@kira/issues/Project.id"
import { AppRoute, projectHref } from "./routes.ts"
import { ProjectTabs } from "./ProjectTabs.ts"
import {
	countsOf,
	editIssue,
	hasMoreIssues,
	loadedIssues,
	totalOf,
	liveProjectsOf,
	projectCardsOf,
	projectsOf,
	failureText,
	GetMe,
	Kira,
	namesOf,
	peopleOf,
	textsOf,
	textsToOpen,
} from "./Kira.ts"

export const IssuesPageMessage = UiSchema.TaggedEnum({
	ChoseTab: { tab: Schema.Literals(["all", "active", "backlog"]) },
	ChangedComposer: { open: Schema.Boolean },
	ComposedInGroup: { group: Schema.String },
	UpdatedTitle: { title: Schema.String },
	UpdatedDescription: { description: Schema.String },
	OpenedPicker: { key: PickerKey },
	ClosedPicker: {},
	TypedQuery: { query: Schema.String },
	PickedChoice: { value: Schema.String },
	SubmittedNewIssue: {},
	CreatedIssue: { id: IssueId },
	FailedCreateIssue: { reason: Schema.String },
	RequestedEdit: { request: Schema.String, item: Schema.String, key: Schema.String, value: Value },
	RequestedAction: { action: Schema.String, items: Schema.Array(Schema.String) },
	ClosedPalette: {},
	TypedPalette: { query: Schema.String },
	MovedPalette: { highlight: Schema.Int },
	ChosePalette: { id: Schema.String },
	EditSettled: { request: Schema.String, reason: Schema.NullOr(Schema.String) },
	RequestedMore: {},
})

const fileIssue = (draft: Writing) => {
	const issueId = IssueId.make(`issue_${crypto.randomUUID().replaceAll("-", "")}`)
	return Kira.IssueFile.make({
		input: {
			issueId,
			title: IssueTitle.plain(issueId, draft.title.trim()),
			description: IssueDescription.plain(issueId, draft.description),
			status: draft.status,
			priority: draft.priority,
			assignee: draft.assignee,
			project: draft.project,
		},
	}).pipe(
		Command.match({
			onSuccess: () => IssuesPageMessage.CreatedIssue({ id: issueId }),
			onFailure: (failure) => IssuesPageMessage.FailedCreateIssue({ reason: failureText(failure) }),
		}),
	)
}

type Tab = "all" | "active" | "backlog"

const TABS: ReadonlyArray<{ readonly tab: Tab; readonly label: string }> = [
	{ tab: "all", label: "All issues" },
	{ tab: "active", label: "Active" },
	{ tab: "backlog", label: "Backlog" },
]

/** The statuses a tab lists, or undefined for every status. */
const statusesOf = (tab: Tab): ReadonlyArray<StatusType> | undefined =>
	tab === "all" ? undefined : tab === "backlog" ? ["backlog"] : ["todo", "in_progress", "in_review"]

/** Which issues the page lists: a project's, or every one. */
const within = (project: string | null) =>
	project === null ? {} : { project: ProjectId.make(project) }

const styles = stylex.create({
	newIssue: {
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
	list: {
		flexGrow: 1,
		minHeight: 0,
		display: "flex",
		flexDirection: "column",
	},
})

const projectOf = (id: string | null) => (id === null ? null : ProjectId.make(id))

export const IssuesPage = Html.component({
	name: "IssuesPage",
	/** The project whose issues to list, or null for every issue. */
	props: Schema.Struct({ project: Schema.NullOr(Schema.String) }),
	model: Schema.Struct({
		tab: Schema.Literals(["all", "active", "backlog"]),
		draft: DraftSchema,
		fresh: Schema.Array(Schema.String),
		outcomes: Schema.Array(Outcome),
		palette: Schema.NullOr(PaletteState),
	}),
	message: IssuesPageMessage,
	queries: {
		// A page at a time, in the order the list shows them: more as the reader scrolls.
		issues: {
			query: Kira.IssueSearch,
			args: ({ props, model }) => {
				const statuses = statusesOf(model.tab)
				return {
					input: {
						order: "board" as const,
						...within(props.project),
						...(statuses === undefined ? {} : { statuses }),
					},
				}
			},
		},
		// What each group's header says: the list holds only its first pages.
		counts: { query: Kira.IssueCounts, args: ({ props }) => ({ input: within(props.project) }) },
		projects: { query: Kira.IssueProjects, args: () => ({ key: WORKSPACE }) },
		directory: { query: Kira.Directory, args: () => ({ key: WORKSPACE }) },
		me: { query: GetMe, args: () => ({}) },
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
	init: () => ({
		tab: "all",
		draft: closedDraft,
		fresh: [],
		outcomes: [],
		palette: null,
	}),
	update: ($, message) => {
		const inProject = projectOf($.props.project)
		const loaded = () => loadedIssues($.queries.issues)
		const people = () => peopleOf($.queries.directory, textsOf($.queries.texts))
		const me = () => (AsyncResult.isSuccess($.queries.me) ? $.queries.me.value : undefined)
		const selectedIssues = (items: ReadonlyArray<string>) =>
			loaded().filter((issue) => items.includes(issue.id))
		const palette = (part: Partial<PaletteStateType>) =>
			$.evolve({ palette: (p) => (p === null ? null : { ...p, ...part }) })
		const draft = (change: (d: Writing) => Writing) =>
			$.evolve({ draft: (d) => (d._tag === "Writing" ? change(d) : d) })
		return IssuesPageMessage.match(message, {
			ChoseTab: ({ tab }) => $.evolve({ tab }),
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
			SubmittedNewIssue: () => {
				const d = $.model.draft
				if (d._tag !== "Writing" || d.title.trim() === "") {
					return $.model
				}
				const { picker: _, error: __, ...form } = d
				return $.evolve({ draft: { ...form, _tag: "Saving" } }).run(fileIssue(d))
			},
			CreatedIssue: ({ id }) => $.evolve({ draft: closedDraft, fresh: (fresh) => [...fresh, id] }),
			FailedCreateIssue: ({ reason }) =>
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
					selectedIssues(open.items),
					people(),
					me(),
					liveProjectsOf($.queries.projects, textsOf($.queries.texts)),
				).find((e) => e.id === id)
				if (entry === undefined) {
					return $.model
				}
				if ("step" in entry.does) {
					return palette({ step: entry.does.step, query: "", highlight: 0 })
				}
				const change = entry.does.change
				const requests = loaded()
					.filter((issue) => open.items.includes(issue.id))
					.map((shown) => ({ shown, request: `bulk:${shown.id}:${crypto.randomUUID()}` }))
				return $.evolve({
					palette: null,
					outcomes: (o) => [...o, ...requests.map(({ request }) => pending(request))],
				}).run(...requests.map(({ shown, request }) => editIssue(request, shown, change)))
			},
			RequestedEdit: ({ request, item, key, value }) => {
				const change = changeOf(key, value)
				if (change === undefined) {
					return $.evolve({
						outcomes: (o) => [...o, refused(request, "That value can't be set here.")],
					})
				}
				const shown = loaded().find((issue) => issue.id === item)
				if (shown === undefined) {
					return $.evolve({
						outcomes: (o) => [...o, refused(request, "This issue doesn't exist.")],
					})
				}
				return $.evolve({ outcomes: (o) => [...o, pending(request)] }).run(
					editIssue(request, shown, change),
				)
			},
			RequestedMore: () =>
				hasMoreIssues($.queries.issues) ? $.set($.model).loadMore("issues") : $.model,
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
				? "Issues"
				: `${projectsOf(queries.projects, textsOf(queries.texts)).find((p) => p.id === props.project)?.title ?? "Project"} · Issues`,
		),
	],
	view: (h, model) => {
		const texts = textsOf(h.queries.texts)
		const inProject = projectOf(h.props.project)
		const project =
			inProject === null
				? undefined
				: projectsOf(h.queries.projects, texts).find((p) => p.id === inProject)
		const projects = liveProjectsOf(h.queries.projects, texts)
		const issues = loadedIssues(h.queries.issues)
		return h.div.attrs(sx(styles.page)).children(
			PageBar(h, {
				trail:
					inProject === null
						? [{ label: "Issues" }]
						: [
								{ label: "Projects", href: AppRoute.print(AppRoute.Projects()) },
								{ label: project?.title ?? "Project", href: projectHref(inProject) },
								{ label: "Issues" },
							],
				actions: NewIssueDialog(
					h,
					model.draft,
					peopleOf(h.queries.directory, texts),
					projects,
					{
						opened: (open) => IssuesPageMessage.ChangedComposer({ open }),
						typedTitle: (title) => IssuesPageMessage.UpdatedTitle({ title }),
						typedDescription: (description) =>
							IssuesPageMessage.UpdatedDescription({ description }),
						openedPicker: (key) => IssuesPageMessage.OpenedPicker({ key }),
						closedPicker: IssuesPageMessage.ClosedPicker(),
						typedQuery: (query) => IssuesPageMessage.TypedQuery({ query }),
						picked: (value) => IssuesPageMessage.PickedChoice({ value }),
						submitted: IssuesPageMessage.SubmittedNewIssue(),
					},
					(dialog) =>
						dialog
							.trigger(Button(h, { size: "sm", emphasis: "ghost", style: styles.newIssue }))
							.children(FrameIcon(h, "plus"), "New issue"),
				),
			}),
			inProject !== null &&
				ProjectTabs(h, inProject, "issues", totalOf(h.queries.counts) ?? issues.length),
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
						.on("click", IssuesPageMessage.ChoseTab({ tab }))
						.children(label),
				),
			),
			h.div.attrs(sx(styles.list)).children(
				RecordList(h, {
					props: {
						label: "Issues",
						records: issues.map(toItem),
						more: hasMoreIssues(h.queries.issues),
						...(countsOf(h.queries.counts) === undefined
							? {}
							: { totals: countsOf(h.queries.counts) }),
						loading: AsyncResult.isInitial(h.queries.issues),
						fields: listFields(
							peopleOf(h.queries.directory, texts),
							projectsOf(h.queries.projects, texts),
						),
						view: { groupBy: "status", sort: [{ key: "priority", direction: "asc" }] },
						columns: [
							{ key: "priority", at: "start", iconOnly: true },
							{ key: "status", at: "start", iconOnly: true },
							...(inProject === null ? [{ key: "project" }] : []),
							{ key: "created" },
							{ key: "assignee", iconOnly: true },
						],
						shortcuts: [
							{ key: "s", field: "status" },
							{ key: "p", field: "priority" },
							{ key: "a", field: "assignee" },
						],
						actions: [{ id: "actions", label: "Actions" }],
						barFields: false,
						prefixAt: 1,
						noPeekButton: true,
						create: "New issue",
						noun: { one: "issue", other: "issues" },
						empty: {
							title: inProject === null ? "No issues yet" : "No issues in this project yet",
							hint: "File the first one above.",
							art: "statuses",
						},
						fresh: model.fresh,
						outcomes: model.outcomes,
					},
					onEmit: only({
						RequestedEdit: (edit) => IssuesPageMessage.RequestedEdit(edit),
						RequestedAction: ({ action, items }) =>
							IssuesPageMessage.RequestedAction({ action, items }),
						RequestedMore: () => IssuesPageMessage.RequestedMore(),
						RequestedCreate: ({ group }) =>
							IssuesPageMessage.ComposedInGroup({ group: group ?? "" }),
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
							issues.filter((issue) => model.palette?.items.includes(issue.id)),
							peopleOf(h.queries.directory, texts),
							AsyncResult.isSuccess(h.queries.me) ? h.queries.me.value : undefined,
							projects,
						),
						{
							closed: IssuesPageMessage.ClosedPalette(),
							typed: (query) => IssuesPageMessage.TypedPalette({ query }),
							moved: (highlight) => IssuesPageMessage.MovedPalette({ highlight }),
							chose: (id) => IssuesPageMessage.ChosePalette({ id }),
						},
					),
		)
	},
})
