import { REFUSALS } from "@kira/board/Refused"
import { Command, Component, Head, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import type { Change } from "@kira/board/Values"
import { Day } from "@kira/board/Values"
import { FrameIcon, PageBar } from "./ui/uicontext/components/AppFrame.ts"
import { showToast, ToastProvider } from "./ui/uicontext/components/Toast.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"
import { text } from "./text.stylex.ts"
import { CopyText } from "./Clipboard.ts"
import type { Actor, Person } from "./Task.ts"
import { Priority, priorityLabel } from "./Task.ts"
import type { DetailedProject, ProjectChange } from "./Project.ts"
import {
	dayLabel,
	percentOf,
	progressOf,
	projectRing,
	projectStatusLabel,
	ProjectStatus,
} from "./Project.ts"
import {
	closedProjectPicker,
	openProjectPicker,
	pickedProjectChange,
	ProjectPickerKey,
	ProjectPickers,
	ProjectPickerState,
} from "./ProjectPickers.ts"
import type { Happened } from "./ActivityFeed.ts"
import { Feed, linkSaid, nameOf } from "./ActivityFeed.ts"
import type { LinkShown } from "@kira/board/Links"
import { ProjectTabs } from "./ProjectTabs.ts"
import { AppRoute, projectHref, projectTasksHref } from "./routes.ts"
import {
	actorsOf,
	archiveProject,
	undoChange,
	undoToast,
	countsOf,
	totalOf,
	describeProject,
	editProject,
	peopleOf,
	restoreProject,
	NOT_LOADED,
	readFailed,
	Agents,
	People,
	ProjectGet,
	Projects,
	refusedAs,
	TaskCounts,
	GetMe,
	prefixShown,
} from "./Kira.ts"
import { ThreadPanel } from "./ThreadPanel.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"

export const ProjectPageMessage = UiSchema.TaggedEnum({
	TypedTitle: { title: Schema.String },
	TypedDescription: { description: Schema.String },
	ChangedTitle: { title: Schema.String },
	ChangedDescription: { description: Schema.String },
	OpenedPicker: { key: ProjectPickerKey },
	ClosedPicker: {},
	TypedQuery: { query: Schema.String },
	PickedChoice: { value: Schema.String },
	PickedDay: { key: Schema.Literals(["start", "target"]), day: Schema.NullOr(Day) },
	ClickedCopy: { text: Schema.String, title: Schema.String },
	ClickedArchive: { archived: Schema.Boolean },
	CopySettled: { title: Schema.String, copied: Schema.Boolean },
	EditSettled: { request: Schema.String, reason: Schema.NullOr(Schema.String) },
	ClickedUndo: { seq: Schema.Int },
	UndoSettled: { reason: Schema.NullOr(Schema.String) },
})
type ProjectPageMessage = typeof ProjectPageMessage.Type

const styles = stylex.create({
	page: { display: "flex", flexDirection: "column", minHeight: 0, height: "100%" },
	layout: {
		position: "relative",
		display: "grid",
		gridTemplateColumns: "minmax(0, 1fr) 300px",
		flexGrow: 1,
		minHeight: 0,
		overflow: "auto",
	},
	toolbar: {
		position: "absolute",
		insetBlockStart: 12,
		insetInlineEnd: 16,
		display: "flex",
		gap: 6,
	},
	iconButton: {
		display: "grid",
		placeItems: "center",
		width: 28,
		height: 28,
		padding: 0,
		borderRadius: 999,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		backgroundColor: { default: "transparent", ":hover": color.hover },
		color: { default: color.muted, ":hover": color.fg },
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	main: { paddingBlock: "56px 64px", paddingInline: 56 },
	column: { maxWidth: 720, display: "flex", flexDirection: "column", gap: 20 },
	side: { paddingBlockStart: 56, paddingInline: "8px 24px" },
	sideLabel: {
		margin: 0,
		marginBlockEnd: 8,
		paddingInline: 8,
		fontSize: text.base,
		fontWeight: 500,
		color: color.muted,
	},
	field: {
		width: "100%",
		borderWidth: 0,
		outline: "none",
		backgroundColor: "transparent",
		color: color.fg,
		fontFamily: "inherit",
		padding: 0,
		resize: "none",
		fieldSizing: "content",
	},
	title: { fontSize: text.title, fontWeight: 600, lineHeight: 1.25, letterSpacing: "-0.01em" },
	description: { fontSize: text.body, lineHeight: 1.6, minHeight: 96 },
	muted: { color: color.muted, padding: 48 },
	error: { margin: 0, fontSize: text.base, color: color.danger },
	archived: { margin: 0, fontSize: text.base, color: color.muted },
	summary: {
		display: "flex",
		alignItems: "center",
		flexWrap: "wrap",
		gap: 8,
		fontSize: text.base,
		color: color.muted,
	},
	summaryItem: { display: "inline-flex", alignItems: "center", gap: 6 },
	dot: { color: color.line },
	progress: {
		display: "flex",
		flexDirection: "column",
		gap: 10,
		padding: 16,
		borderRadius: 10,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
	},
	progressHead: {
		display: "flex",
		alignItems: "baseline",
		justifyContent: "space-between",
		fontSize: text.base,
	},
	progressTitle: { margin: 0, fontSize: text.base, fontWeight: 600, color: color.fg },
	progressLink: {
		color: { default: color.muted, ":hover": color.fg },
		textDecoration: "none",
		fontSize: text.base,
	},
	bar: {
		height: 6,
		borderRadius: 999,
		backgroundColor: color.hover,
		overflow: "hidden",
	},
	fill: { height: "100%", borderRadius: 999, backgroundColor: color.accent },
	counts: { display: "flex", gap: 20, fontSize: text.base, color: color.muted },
	count: { display: "flex", flexDirection: "column", gap: 2 },
	countValue: { color: color.fg, fontWeight: 600, fontVariantNumeric: "tabular-nums" },
})

const fillWidth = stylex.create({
	at: (percent: number) => ({ width: `${percent}%` }),
})

const newRequest = () => `edit_${crypto.randomUUID()}`

type Detail = AsyncResult.AsyncResult<
	{
		readonly project: DetailedProject
		readonly history: ReadonlyArray<Change>
		readonly links: ReadonlyArray<LinkShown>
	},
	unknown
>

const projectOf = (detail: Detail): Option.Option<DetailedProject> =>
	Option.map(AsyncResult.value(detail), ({ project }) => project)

const activityOf = (detail: Detail): ReadonlyArray<Change> =>
	Option.match(AsyncResult.value(detail), { onNone: () => [], onSome: (d) => d.history })

const decodeStatus = Schema.decodeUnknownOption(ProjectStatus)

const plain = (value: Change["now"]) =>
	value === null ||
	typeof value === "string" ||
	typeof value === "number" ||
	typeof value === "boolean"
		? value
		: JSON.stringify(value)

const decodePriority = Schema.decodeUnknownOption(Priority)

/** What happened to the project, in words. */
const happened = (
	people: ReadonlyArray<Actor>,
	activity: ReadonlyArray<Change>,
	linked: { readonly links: ReadonlyArray<LinkShown>; readonly prefix: string },
): ReadonlyArray<Happened> =>
	activity.map((entry) => {
		const to = plain(entry.now)
		const said = (() => {
			if (entry.type === "link") {
				return linkSaid(entry, linked.links, linked.prefix)
			}
			switch (entry.field) {
				case "created":
					return "created the project"
				case "title":
					return `renamed the project to “${String(to ?? "")}”`
				case "status": {
					const status = decodeStatus(to)
					return `set the status to ${status._tag === "Some" ? projectStatusLabel[status.value] : String(to)}`
				}
				case "priority": {
					const priority = decodePriority(to)
					return priority._tag === "None"
						? `set the priority to ${String(to)}`
						: priority.value === "none"
							? "removed the priority"
							: `set the priority to ${priorityLabel[priority.value]}`
				}
				case "description":
					return "changed the description"
				case "purged":
					return "erased the project"
				case "lead":
					return to === null
						? "removed the lead"
						: to === entry.for
							? "made themselves the lead"
							: `made ${nameOf(people, String(to))} the lead`
				case "start":
					return to === null
						? "removed the start date"
						: `set the start date to ${dayLabel(Number(to))}`
				case "target":
					return to === null
						? "removed the target date"
						: `set the target date to ${dayLabel(Number(to))}`
				case "archived":
					return to === true ? "archived the project" : "restored the project"
				default:
					return `changed the ${entry.field}`
			}
		})()
		const status = entry.field === "status" ? decodeStatus(to) : Option.none()
		return {
			seq: entry.seq,
			undoable: entry.field !== "purged",
			by: people.some((p) => p.email === entry.by) ? entry.by : (entry.for ?? entry.by),
			at: entry.at,
			said: entry.undoes === null ? said : `${said}, undoing an earlier change`,
			glyph: status._tag === "Some" ? projectRing(status.value) : undefined,
		}
	})

export const ProjectPage = Html.component({
	name: "ProjectPage",
	// the pieces' words: Kira's, from the shell
	reads: { locale: localeSource },
	props: Schema.Struct({ id: Schema.String }),
	model: Schema.Struct({
		picker: ProjectPickerState,
		typing: Schema.Struct({
			title: Schema.optional(Schema.String),
			description: Schema.optional(Schema.String),
		}),
		error: Schema.NullOr(Schema.String),
	}),
	message: ProjectPageMessage,
	queries: {
		projects: { query: Projects, args: () => ({}) },
		me: { query: GetMe, args: () => ({}) },
		detail: { query: ProjectGet, args: ({ props }) => ({ id: props.id }) },
		// How many of the project's tasks have each status: its progress, without its tasks.
		counts: { query: TaskCounts, args: ({ props }) => ({ filter: { project: props.id } }) },
		people: { query: People, args: () => ({}) },
		agents: { query: Agents, args: () => ({}) },
	},
})
	.make({
		init: () => ({ picker: closedProjectPicker, typing: {}, error: null }),
		update: ($, message) => {
			const shown = () => Option.getOrUndefined(projectOf($.queries.detail))
			const save = (change: ProjectChange) => {
				const project = shown()
				if (project === undefined) {
					return $.evolve({ error: REFUSALS.NotFound })
				}
				const { description, ...rest } = change
				return $.evolve({ picker: closedProjectPicker, error: null }).run(
					description === undefined
						? editProject(newRequest(), project, rest)
						: describeProject(newRequest(), project, description),
				)
			}
			return ProjectPageMessage.match(message, {
				TypedTitle: ({ title }) => $.evolve({ typing: (t) => ({ ...t, title }) }),
				TypedDescription: ({ description }) => $.evolve({ typing: (t) => ({ ...t, description }) }),
				ChangedTitle: ({ title }) => {
					const line = title.replaceAll(/\s+/gu, " ").trim()
					const done = $.evolve({ typing: ({ title: _, ...t }) => t })
					return line === ""
						? done
						: save({ title: line }).evolve({ typing: ({ title: _, ...t }) => t })
				},
				ChangedDescription: ({ description }) =>
					save({ description }).evolve({ typing: ({ description: _, ...t }) => t }),
				OpenedPicker: ({ key }) => $.evolve({ picker: openProjectPicker(key) }),
				ClosedPicker: () => $.evolve({ picker: closedProjectPicker }),
				TypedQuery: ({ query }) =>
					$.evolve({ picker: (p) => (p === null ? null : { ...p, query }) }),
				PickedChoice: ({ value }) => {
					const change = pickedProjectChange($.model.picker?.key ?? null, value)
					return change === undefined ? $.evolve({ picker: closedProjectPicker }) : save(change)
				},
				PickedDay: ({ key, day }) => save(key === "start" ? { start: day } : { target: day }),
				ClickedCopy: ({ text, title }) => $.run(CopyText.make({ text, title })),
				ClickedArchive: ({ archived }) => {
					const projectId = $.props.id
					return $.evolve({ error: null }).run(
						archived
							? restoreProject(newRequest(), projectId)
							: archiveProject(newRequest(), projectId),
					)
				},
				CopySettled: ({ title, copied }) =>
					$.send(
						ToastProvider,
						showToast({ id: `copy:${title}`, title, variant: copied ? "success" : "danger" }),
					),
				EditSettled: ({ reason }) => (reason === null ? $.model : $.evolve({ error: reason })),
				ClickedUndo: ({ seq }) =>
					$.evolve({ error: null }).run(
						undoChange(seq).pipe(
							Command.map(({ reason }) => ProjectPageMessage.UndoSettled({ reason })),
						),
					),
				UndoSettled: ({ reason }) => $.send(ToastProvider, showToast(undoToast(reason))),
			})
		},
		head: ({ queries }) => [
			Head.title(Option.getOrUndefined(projectOf(queries.detail))?.title ?? "Project"),
		],
		view: (h, model) => {
			const project = projectOf(h.queries.detail)
			const byStatus = countsOf(h.queries.counts) ?? {}
			return h.div.attrs(sx(styles.page)).children(
				PageBar(h, {
					trail: [
						{ label: "Projects", href: AppRoute.print(AppRoute.Projects()) },
						{
							label: Option.match(project, {
								onNone: () => "Project",
								onSome: (loaded) => loaded.title,
							}),
						},
					],
				}),
				ProjectTabs(h, h.props.id, "overview", totalOf(h.queries.counts) ?? 0),
				Option.match(project, {
					onNone: () =>
						h.p
							.attrs(sx(styles.muted))
							.children(
								refusedAs(h.queries.detail, "NotFound")
									? "There's no such project."
									: readFailed(h.queries.detail)
										? NOT_LOADED
										: "Loading…",
							),
					onSome: (loaded) =>
						projectView(
							h,
							loaded,
							model,
							peopleOf(h.queries.people),
							actorsOf(h.queries.people, h.queries.agents),
							happened(actorsOf(h.queries.people, h.queries.agents), activityOf(h.queries.detail), {
								links: Option.match(AsyncResult.value(h.queries.detail), {
									onNone: () => [],
									onSome: (detail) => detail.links,
								}),
								prefix: prefixShown(h.queries.me),
							}),
							byStatus,
						),
				}),
			)
		},
	})
	.pipe(Component.provide(CopyText.layer))

const iconButton = (
	h: Html.H<ProjectPageMessage>,
	icon: "link" | "archive",
	label: string,
	message: ProjectPageMessage,
) =>
	h.button
		.attrs({ type: "button", "aria-label": label, title: label, ...sx(styles.iconButton) })
		.on("click", message)
		.children(FrameIcon(h, icon, 15))

const progressView = (
	h: Html.H<ProjectPageMessage>,
	project: DetailedProject,
	byStatus: Readonly<Record<string, number>>,
) => {
	const progress = progressOf(byStatus)
	const percent = percentOf(progress)
	const started = (byStatus["in_progress"] ?? 0) + (byStatus["in_review"] ?? 0)
	return h.section
		.attrs({ "aria-labelledby": "progress-heading", ...sx(styles.progress) })
		.children(
			h.div
				.attrs(sx(styles.progressHead))
				.children(
					h.h2.attrs({ id: "progress-heading", ...sx(styles.progressTitle) }).children("Progress"),
					h.a
						.attrs({ href: projectTasksHref(project.id), ...sx(styles.progressLink) })
						.children(`View tasks →`),
				),
			h.div
				.attrs({
					role: "progressbar",
					"aria-valuemin": "0",
					"aria-valuemax": "100",
					"aria-valuenow": String(percent),
					"aria-label": `${percent}% done`,
					...sx(styles.bar),
				})
				.children(h.div.attrs(sx(styles.fill, fillWidth.at(percent)))),
			h.div
				.attrs(sx(styles.counts))
				.children(
					count(h, "Scope", String(progress.total)),
					count(h, "Started", String(started)),
					count(h, "Completed", `${progress.done} · ${percent}%`),
				),
		)
}

const count = (h: Html.H<ProjectPageMessage>, label: string, value: string) =>
	h.div
		.attrs(sx(styles.count))
		.children(h.span.children(label), h.span.attrs(sx(styles.countValue)).children(value))

const projectView = (
	h: Html.H<ProjectPageMessage>,
	project: DetailedProject,
	model: {
		readonly picker: ProjectPickerState
		readonly error: string | null
		readonly typing: {
			readonly title?: string | undefined
			readonly description?: string | undefined
		}
	},
	people: ReadonlyArray<Person>,
	actors: ReadonlyArray<Actor>,
	activity: ReadonlyArray<Happened>,
	byStatus: Readonly<Record<string, number>>,
) =>
	h.div
		.key(project.id)
		.attrs(sx(styles.layout))
		.children(
			h.div.attrs({ role: "toolbar", "aria-label": "Project", ...sx(styles.toolbar) }).children(
				iconButton(
					h,
					"link",
					"Copy project link",
					ProjectPageMessage.ClickedCopy({
						text: `${location.origin}${projectHref(project.id)}`,
						title: `Copied the link to ${project.title}`,
					}),
				),
				iconButton(
					h,
					"archive",
					project.archived ? "Restore project" : "Archive project",
					ProjectPageMessage.ClickedArchive({ archived: project.archived }),
				),
			),
			h.div.attrs(sx(styles.main)).children(
				h.div.attrs(sx(styles.column)).children(
					project.archived &&
						h.p
							.attrs({ role: "status", ...sx(styles.archived) })
							.children("This project is archived. Restore it to change it."),
					h.textarea
						.attrs({ "aria-label": "Project name", rows: "1", ...sx(styles.field, styles.title) })
						.value(model.typing.title ?? project.title)
						.on("input", ({ value }) => ProjectPageMessage.TypedTitle({ title: value }))
						.on("change", ({ value }) => ProjectPageMessage.ChangedTitle({ title: value })),
					summary(h, project, people),
					h.textarea
						.attrs({
							"aria-label": "Description",
							placeholder: "Write a description, a project brief, or collect ideas…",
							...sx(styles.field, styles.description),
						})
						.value(model.typing.description ?? project.description)
						.on("input", ({ value }) => ProjectPageMessage.TypedDescription({ description: value }))
						.on("change", ({ value }) =>
							ProjectPageMessage.ChangedDescription({ description: value }),
						),
					model.error !== null &&
						h.p.attrs({ role: "alert", ...sx(styles.error) }).children(model.error),
					progressView(h, project, byStatus),
					ThreadPanel(h, {
						key: `thread:${project.id}`,
						props: { homeType: "project", home: project.id, archived: project.archived },
					}),
					Feed(h, activity, actors, (seq) => ProjectPageMessage.ClickedUndo({ seq })),
				),
			),
			h.aside.attrs({ "aria-label": "Properties", ...sx(styles.side) }).children(
				h.h2.attrs(sx(styles.sideLabel)).children("Properties"),
				ProjectPickers(h, {
					status: project.status,
					priority: project.priority,
					lead: project.lead,
					start: project.start,
					target: project.target,
					people,
					state: model.picker,
					messages: {
						opened: (key) => ProjectPageMessage.OpenedPicker({ key }),
						closed: ProjectPageMessage.ClosedPicker(),
						typed: (query) => ProjectPageMessage.TypedQuery({ query }),
						picked: (value) => ProjectPageMessage.PickedChoice({ value }),
						dated: (key, day) => ProjectPageMessage.PickedDay({ key, day }),
					},
					look: "rows",
				}),
			),
		)

/** One line under the name: status, lead and dates, as a quick read. */
const summary = (
	h: Html.H<ProjectPageMessage>,
	project: DetailedProject,
	people: ReadonlyArray<Person>,
) => {
	const parts = [
		projectStatusLabel[project.status],
		project.lead === null
			? null
			: `Led by ${people.find((person) => person.email === project.lead)?.name ?? project.lead}`,
		project.start === null && project.target === null
			? null
			: `${dayLabel(project.start) ?? "…"} → ${dayLabel(project.target) ?? "…"}`,
	].filter((part) => part !== null)
	return h.p
		.attrs(sx(styles.summary))
		.children(
			parts.flatMap((part, index) => [
				index > 0 && h.span.attrs({ "aria-hidden": "true", ...sx(styles.dot) }).children("·"),
				h.span.attrs(sx(styles.summaryItem)).children(part),
			]),
		)
}
