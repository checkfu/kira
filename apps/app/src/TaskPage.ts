import { REFUSALS } from "@kira/board/Refused"
import { Command, Component, Head, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { FrameIcon, PageBar } from "./ui/uicontext/components/AppFrame.ts"
import { showToast, ToastProvider } from "./ui/uicontext/components/Toast.ts"
import { pageKeys } from "./ui/uicontext/components/PageKeys.ts"
import { TASK_KEYS } from "./fields.ts"
import { CopyText } from "./Clipboard.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color } from "./ui/uicontext/components/tokens.stylex.ts"
import { text } from "./text.stylex.ts"
import type { ActivityLine, Actor, DetailedTask, TaskChange, Person } from "./Task.ts"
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
	editTask,
	actorsOf,
	Agents,
	peopleOf,
	People,
	archiveTask,
	undoChange,
	undoToast,
	restoreTask,
	describeTask,
	GetMe,
	Projects,
	projectsOf,
	TaskGet,
	Tasks,
	loadedTasks,
	NOT_LOADED,
	readFailed,
	prefixShown,
	refusedAs,
} from "./Kira.ts"
import type { Project } from "./Project.ts"
import type { TaskRef } from "@kira/board/Tasks"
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
	ClickedUndo: { seq: Schema.Int },
	UndoSettled: { reason: Schema.NullOr(Schema.String) },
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
	link: { color: color.fg, textDecoration: { default: "none", ":hover": "underline" } },
	inset: { paddingInline: 8 },
	related: {
		display: "flex",
		flexDirection: "column",
		gap: 4,
		marginBlockStart: 16,
		fontSize: text.base,
	},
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

const refLink = (h: Html.H<TaskPageMessage>, prefix: string, task: TaskRef, inset = false) =>
	h.a
		.attrs({ href: taskHref(prefix, task), ...sx(styles.link, inset && styles.inset) })
		.children(`${taskKey(prefix, task)} ${task.title}`)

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
		me: { query: GetMe, args: () => ({}) },
		// The page is named by the task's number, archived or not.
		detail: {
			query: TaskGet,
			args: ({ props }) => (props.number === null ? undefined : { number: props.number }),
		},
		projects: { query: Projects, args: () => ({}) },
		people: { query: People, args: () => ({}) },
		agents: { query: Agents, args: () => ({}) },
		// what "Duplicate of" offers: tasks whose title or key holds what was typed
		candidates: {
			query: Tasks,
			args: ({ model }) =>
				model.picker?.key === "original"
					? { filter: { text: model.picker.query }, order: "newest" as const }
					: undefined,
		},
	},
})
	.make({
		init: () => ({ picker: closedPicker, typing: {}, error: null }),
		// the task's field keys, as in the list; not while a picker is open
		subscriptions: ($) => [
			$.model.picker === null &&
				pageKeys(
					TASK_KEYS.map(({ key, field }) => ({
						key,
						message: TaskPageMessage.OpenedPicker({ key: field }),
					})),
				),
		],
		update: ($, message) => {
			const save = (_id: string, change: TaskChange) => {
				const shown = Option.getOrUndefined(taskOf($.queries.detail))
				if (shown === undefined) {
					return $.evolve({ error: REFUSALS.NotFound })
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
				ClickedArchive: ({ archived }) => {
					const shown = Option.getOrUndefined(taskOf($.queries.detail))
					return shown === undefined
						? $.evolve({ error: REFUSALS.NotFound })
						: $.evolve({ error: null }).run(
								archived ? restoreTask(newRequest(), shown) : archiveTask(newRequest(), shown),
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
							Command.map(({ reason }) => TaskPageMessage.UndoSettled({ reason })),
						),
					),
				UndoSettled: ({ reason }) => $.send(ToastProvider, showToast(undoToast(reason))),
			})
		},
		head: ({ props, queries }) => [
			Head.title(
				Option.getOrUndefined(taskOf(queries.detail))?.title ??
					(props.number === null
						? "Task"
						: taskKey(prefixShown(queries.me), { number: props.number })),
			),
		],
		view: (h, model) => {
			const task = taskOf(h.queries.detail)
			const prefix = prefixShown(h.queries.me)
			return h.div.attrs(sx(styles.page)).children(
				PageBar(h, {
					trail: [
						{ label: "Tasks", href: AppRoute.print(AppRoute.Tasks()) },
						{
							label: Option.match(task, {
								onNone: () =>
									h.props.number === null ? "Task" : taskKey(prefix, { number: h.props.number }),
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
								h.props.number === null || refusedAs(h.queries.detail, "NotFound")
									? "There's no such task."
									: readFailed(h.queries.detail)
										? NOT_LOADED
										: "Loading…",
							),
					onSome: (loaded) =>
						taskView(
							h,
							prefix,
							loaded,
							model,
							peopleOf(h.queries.people),
							actorsOf(h.queries.people, h.queries.agents),
							activityOf(h.queries.detail),
							projectsOf(h.queries.projects),
							linksOf(h.queries.detail),
							loadedTasks(h.queries.candidates).filter((other) => other.id !== loaded.id),
						),
				}),
			)
		},
	})
	.pipe(Component.provide(CopyText.layer))

type Detail = AsyncResult.AsyncResult<
	{
		readonly task: DetailedTask
		readonly history: ReadonlyArray<ActivityLine>
		readonly original: TaskRef | null
		readonly duplicates: ReadonlyArray<TaskRef>
	},
	{ readonly _tag: string }
>

const NO_LINKS = { original: null, duplicates: [] }
const linksOf = (detail: Detail) =>
	Option.match(AsyncResult.value(detail), { onNone: () => NO_LINKS, onSome: (d) => d })

const taskOf = (detail: Detail): Option.Option<DetailedTask> =>
	Option.map(AsyncResult.value(detail), ({ task }) => task)

const activityOf = (detail: Detail): ReadonlyArray<ActivityLine> =>
	Option.match(AsyncResult.value(detail), { onNone: () => [], onSome: (d) => d.history })

const taskView = (
	h: Html.H<TaskPageMessage>,
	prefix: string,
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
	links: { readonly original: TaskRef | null; readonly duplicates: ReadonlyArray<TaskRef> },
	candidates: ReadonlyArray<TaskRef>,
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
					links.original !== null &&
						h.p
							.attrs(sx(styles.archived))
							.children("Duplicate of ", refLink(h, prefix, links.original)),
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
					ActivityFeed(h, activity, actors, projects, "task", (seq) =>
						TaskPageMessage.ClickedUndo({ seq }),
					),
				),
			),
			h.aside.attrs({ "aria-label": "Properties", ...sx(styles.side) }).children(
				h.h2.attrs(sx(styles.sideLabel)).children("Properties"),
				TaskPickers(h, {
					status: task.status,
					priority: task.priority,
					assignee: task.assignee,
					project: task.project,
					duplicate: {
						original: task.original,
						originalLabel:
							links.original === null
								? null
								: `${taskKey(prefix, links.original)} ${links.original.title}`,
						candidates: candidates.map((other) => ({
							id: other.id,
							label: `${taskKey(prefix, other)} ${other.title}`,
						})),
					},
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
				links.duplicates.length > 0 &&
					h.div
						.attrs(sx(styles.related))
						.children(
							h.h2.attrs(sx(styles.sideLabel)).children("Duplicates"),
							...links.duplicates.map((other) => refLink(h, prefix, other, true)),
						),
			),
		)
