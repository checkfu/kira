import { wordsFor } from "@kira/domain/Refusals"
import { Component, Head, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import type * as DomainEffectUI from "@alchemy.run/domain/EffectUI"
import { keyOfTask, WORKSPACE } from "@kira/core/Workspace"
import type { TaskPrefix } from "@kira/core/Workspace"
import { FrameIcon, PageBar } from "./ui/uicontext/components/AppFrame.ts"
import { showToast, ToastProvider } from "./ui/uicontext/components/Toast.ts"
import { CopyText } from "./Clipboard.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"
import { text } from "./text.stylex.ts"
import type { ActivityLine, Actor, DetailedTask, TaskChange, Person } from "./Task.ts"
import type { ActivityEntry } from "@kira/tasks/TaskDetail.view"
import { TaskId } from "@kira/tasks/Task.id"
import type { TaskDetails } from "@kira/tasks/TaskCard"
import { taskKey } from "./Task.ts"
import {
	closedPicker,
	TaskPickers,
	openPicker,
	PickerKey,
	PickerState,
	pickedChange,
} from "./TaskPickers.ts"
import {
	loadedTasks,
	editTask,
	Kira,
	actorsOf,
	namesOf,
	peopleOf,
	archiveTask,
	restoreTask,
	shownActivity,
	detailedTask,
	describeTask,
	textsOf,
	textsToOpen,
	projectCardsOf,
	projectsOf,
	NOT_LOADED,
	readFailed,
	prefixShown,
} from "./Kira.ts"
import type { Project } from "./Project.ts"
import type { Texts } from "./Kira.ts"
import { ActivityFeed } from "./ActivityFeed.ts"
import { AppRoute, taskHref } from "./routes.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"

export const TaskPageMessage = UiSchema.TaggedEnum({
	TypedTitle: { id: Schema.String, title: Schema.String },
	TypedDescription: { id: Schema.String, description: Schema.String },
	ChangedTitle: { id: Schema.String, title: Schema.String },
	ChangedDescription: { id: Schema.String, description: Schema.String },
	OpenedPicker: { key: PickerKey },
	ClosedPicker: {},
	TypedQuery: { query: Schema.String },
	PickedChoice: { id: Schema.String, value: Schema.String },
	EditSettled: { request: Schema.String, reason: Schema.NullOr(Schema.String) },
	ClickedCopy: { text: Schema.String, title: Schema.String },
	ClickedArchive: { id: Schema.String, archived: Schema.Boolean },
	CopySettled: { title: Schema.String, copied: Schema.Boolean },
})
type TaskPageMessage = typeof TaskPageMessage.Type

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
	main: { paddingBlock: "76px 64px", paddingInline: 56 },
	column: { maxWidth: 720, display: "flex", flexDirection: "column", gap: 20 },
	side: { paddingBlockStart: 80, paddingInline: "8px 24px" },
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
	description: { fontSize: text.body, lineHeight: 1.6, minHeight: 120 },
	muted: { color: color.muted, padding: 48 },
	error: { margin: 0, fontSize: text.base, color: color.danger },
	archived: { margin: 0, fontSize: text.base, color: color.muted },
})

const iconButton = (
	h: Html.H<TaskPageMessage>,
	icon: "link" | "copy" | "archive",
	label: string,
	message: TaskPageMessage,
) =>
	h.button
		.attrs({ type: "button", "aria-label": label, title: label, ...sx(styles.iconButton) })
		.on("click", message)
		.children(FrameIcon(h, icon, 15))

const newRequest = () => `edit_${crypto.randomUUID()}`

export const TaskPage = Html.component({
	name: "TaskPage",
	// the pieces' words: Kira's, from the shell
	reads: { locale: localeSource },
	props: Schema.Struct({ number: Schema.NullOr(Schema.Int) }),
	model: Schema.Struct({
		picker: PickerState,
		typing: Schema.Record(
			Schema.String,
			Schema.Struct({
				title: Schema.optional(Schema.String),
				description: Schema.optional(Schema.String),
			}),
		),
		error: Schema.NullOr(Schema.String),
	}),
	message: TaskPageMessage,
	queries: {
		// The page is named by the task's number: find which task has it, archived or not.
		found: {
			query: Kira.TaskSearch,
			args: ({ props }) =>
				props.number === null ? undefined : { input: { number: props.number, archived: true } },
		},
		workspace: { query: Kira.WorkspaceProfile, args: () => ({ key: WORKSPACE }) },
		detail: {
			query: Kira.TaskDetail,
			args: ({ queries }) => {
				const card = loadedTasks(queries.found)[0]
				return card === undefined ? undefined : { key: card.id }
			},
		},
		projects: { query: Kira.Projects, args: () => ({ key: WORKSPACE }) },
		directory: { query: Kira.Directory, args: () => ({ key: WORKSPACE }) },
		agents: { query: Kira.Agents, args: () => ({ key: WORKSPACE }) },
		texts: {
			query: Kira.OpenTexts,
			args: ({ queries }) =>
				textsToOpen([
					...projectCardsOf(queries.projects).map((card) => card.title),
					...namesOf(queries.directory, queries.agents),
					...Option.match(detailOf(queries.detail), {
						onNone: () => [],
						onSome: ({ task, activity }) => [
							...(task === null ? [] : [task.title, task.description]),
							...activity.flatMap(({ from, to }) =>
								[from, to].filter((value) => value !== null && typeof value !== "string"),
							),
						],
					}),
				]),
		},
	},
})
	.make({
		init: () => ({ picker: closedPicker, typing: {}, error: null }),
		update: ($, message) => {
			const save = (_id: string, change: TaskChange) => {
				const shown = Option.getOrUndefined(taskOf($.queries.detail, textsOf($.queries.texts)))
				if (shown === undefined) {
					return $.evolve({ error: wordsFor("NotFound") })
				}
				const { description, ...rest } = change
				return $.evolve({ picker: closedPicker, error: null }).run(
					description === undefined
						? editTask(newRequest(), shown, rest)
						: describeTask(newRequest(), shown, description),
				)
			}
			const typed = (
				id: string,
				part: { readonly title?: string; readonly description?: string },
			) => $.evolve({ typing: (t) => ({ ...t, [id]: { ...t[id], ...part } }) })
			const doneTyping =
				(id: string, key: "title" | "description") => (t: typeof $.model.typing) => {
					const { [key]: _, ...rest } = t[id] ?? {}
					return { ...t, [id]: rest }
				}
			return TaskPageMessage.match(message, {
				TypedTitle: ({ id, title }) => typed(id, { title }),
				TypedDescription: ({ id, description }) => typed(id, { description }),
				ChangedTitle: ({ id, title }) => {
					const line = title.replaceAll(/\s+/gu, " ").trim()
					return line === ""
						? $.evolve({ typing: doneTyping(id, "title") })
						: save(id, { title: line }).evolve({ typing: doneTyping(id, "title") })
				},
				ChangedDescription: ({ id, description }) =>
					save(id, { description }).evolve({ typing: doneTyping(id, "description") }),
				OpenedPicker: ({ key }) => $.evolve({ picker: openPicker(key) }),
				ClosedPicker: () => $.evolve({ picker: closedPicker }),
				TypedQuery: ({ query }) =>
					$.evolve({ picker: (p) => (p === null ? null : { ...p, query }) }),
				PickedChoice: ({ id, value }) => {
					const change = pickedChange($.model.picker?.key ?? null, value)
					return change === undefined ? $.evolve({ picker: closedPicker }) : save(id, change)
				},
				ClickedCopy: ({ text, title }) => $.run(CopyText.make({ text, title })),
				ClickedArchive: ({ id, archived }) =>
					$.evolve({ error: null }).run(
						archived
							? restoreTask(newRequest(), TaskId.make(id))
							: archiveTask(newRequest(), TaskId.make(id)),
					),
				CopySettled: ({ title, copied }) =>
					$.send(
						ToastProvider,
						showToast({ id: `copy:${title}`, title, variant: copied ? "success" : "danger" }),
					),
				EditSettled: ({ reason }) => (reason === null ? $.model : $.evolve({ error: reason })),
			})
		},
		head: ({ props, queries }) => [
			Head.title(
				Option.getOrUndefined(taskOf(queries.detail, textsOf(queries.texts)))?.title ??
					(props.number === null
						? "Task"
						: keyOfTask(prefixShown(queries.workspace), props.number)),
			),
		],
		view: (h, model) => {
			const texts = textsOf(h.queries.texts)
			const task = taskOf(h.queries.detail, texts)
			const card = loadedTasks(h.queries.found)[0]
			const prefix = prefixShown(h.queries.workspace)
			return h.div.attrs(sx(styles.page)).children(
				PageBar(h, {
					trail: [
						{ label: "Tasks", href: AppRoute.print(AppRoute.Tasks()) },
						{
							label: Option.match(task, {
								onNone: () =>
									h.props.number === null ? "Task" : keyOfTask(prefix, h.props.number),
								onSome: (loaded) => `${taskKey(prefix, loaded)} ${loaded.title}`,
							}),
						},
					],
				}),
				Option.match(task, {
					onNone: () =>
						h.p
							.attrs(sx(styles.muted))
							.children(
								readFailed(h.queries.found) || readFailed(h.queries.detail)
									? NOT_LOADED
									: (h.props.number === null || AsyncResult.isSuccess(h.queries.found)) &&
										  card === undefined
										? "There's no such task."
										: "Loading…",
							),
					onSome: (loaded) =>
						taskView(
							h,
							prefix,
							loaded,
							model,
							peopleOf(h.queries.directory, texts),
							actorsOf(h.queries.directory, h.queries.agents, texts),
							shownActivity(texts, activityOf(h.queries.detail)),
							projectsOf(h.queries.projects, texts),
						),
				}),
			)
		},
	})
	.pipe(Component.provide(CopyText.layer))

type Detail = AsyncResult.AsyncResult<
	DomainEffectUI.Snapshot<{
		readonly task: TaskDetails | null
		readonly activity: ReadonlyArray<ActivityEntry>
	}>,
	unknown
>

const detailOf = (detail: Detail) => Option.flatMap(AsyncResult.value(detail), ({ state }) => state)

const taskOf = (detail: Detail, texts: Texts): Option.Option<DetailedTask> =>
	Option.flatMap(detailOf(detail), (d) =>
		Option.map(Option.fromNullishOr(d.task), (details) => detailedTask(texts, details)),
	)

const activityOf = (detail: Detail): ReadonlyArray<ActivityEntry> =>
	Option.match(detailOf(detail), { onNone: () => [], onSome: (d) => d.activity })

const taskView = (
	h: Html.H<TaskPageMessage>,
	prefix: TaskPrefix,
	task: DetailedTask,
	model: {
		readonly picker: PickerState
		readonly error: string | null
		readonly typing: Readonly<
			Record<
				string,
				{ readonly title?: string | undefined; readonly description?: string | undefined }
			>
		>
	},
	people: ReadonlyArray<Person>,
	actors: ReadonlyArray<Actor>,
	activity: ReadonlyArray<ActivityLine>,
	projects: ReadonlyArray<Project>,
) =>
	h.div
		.key(task.id)
		.attrs(sx(styles.layout))
		.children(
			h.div.attrs({ role: "toolbar", "aria-label": "Task", ...sx(styles.toolbar) }).children(
				iconButton(
					h,
					"link",
					"Copy task link",
					TaskPageMessage.ClickedCopy({
						text: `${location.origin}${taskHref(prefix, task)}`,
						title: `Copied the link to ${taskKey(prefix, task)}`,
					}),
				),
				iconButton(
					h,
					"copy",
					"Copy task ID",
					TaskPageMessage.ClickedCopy({
						text: taskKey(prefix, task),
						title: `Copied ${taskKey(prefix, task)}`,
					}),
				),
				iconButton(
					h,
					"archive",
					task.archived ? "Restore task" : "Archive task",
					TaskPageMessage.ClickedArchive({ id: task.id, archived: task.archived }),
				),
			),
			h.div.attrs(sx(styles.main)).children(
				h.div.attrs(sx(styles.column)).children(
					task.archived &&
						h.p
							.attrs({ role: "status", ...sx(styles.archived) })
							.children("This task is archived. Restore it to change it."),
					h.textarea
						.attrs({ "aria-label": "Title", rows: "1", ...sx(styles.field, styles.title) })
						.value(model.typing[task.id]?.title ?? task.title)
						.on("input", ({ value }) => TaskPageMessage.TypedTitle({ id: task.id, title: value }))
						.on("change", ({ value }) =>
							TaskPageMessage.ChangedTitle({ id: task.id, title: value }),
						),
					h.textarea
						.attrs({
							"aria-label": "Description",
							placeholder: "Add description…",
							...sx(styles.field, styles.description),
						})
						.value(model.typing[task.id]?.description ?? task.description)
						.on("input", ({ value }) =>
							TaskPageMessage.TypedDescription({ id: task.id, description: value }),
						)
						.on("change", ({ value }) =>
							TaskPageMessage.ChangedDescription({ id: task.id, description: value }),
						),
					model.error !== null &&
						h.p.attrs({ role: "alert", ...sx(styles.error) }).children(model.error),
					ActivityFeed(h, activity, actors, projects),
				),
			),
			h.aside.attrs({ "aria-label": "Properties", ...sx(styles.side) }).children(
				h.h2.attrs(sx(styles.sideLabel)).children("Properties"),
				TaskPickers(h, {
					status: task.status,
					priority: task.priority,
					assignee: task.assignee,
					project: task.project,
					people,
					projects: projects.filter((project) => !project.archived || project.id === task.project),
					state: model.picker,
					messages: {
						opened: (key) => TaskPageMessage.OpenedPicker({ key }),
						closed: TaskPageMessage.ClosedPicker(),
						typed: (query) => TaskPageMessage.TypedQuery({ query }),
						picked: (value) => TaskPageMessage.PickedChoice({ id: task.id, value }),
					},
					look: "rows",
				}),
			),
		)
