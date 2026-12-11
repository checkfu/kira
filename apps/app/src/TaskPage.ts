import { AttachmentsOn } from "./AttachmentsOn.ts"
import { FilesOn } from "./FilesOn.ts"
import { GoBackDialog } from "./GoBackDialog.ts"
import { REFUSALS } from "@kira/board/Refused"
import { Command, Component, Head, Router, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { FrameIcon, PageBar } from "./ui/uicontext/components/AppFrame.ts"
import { showToast, ToastProvider } from "./ui/uicontext/components/Toast.ts"
import { pageKeys } from "./ui/uicontext/components/PageKeys.ts"
import { listFields, originalField, parentField, TASK_KEYS, taskFields } from "./fields.ts"
import { CopyText } from "./Clipboard.ts"
import { StarButton } from "./Stars.ts"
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
	pickingTask,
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
	FileTask,
	failureText,
	loadedTasks,
	readFailed,
	prefixShown,
	refusedAs,
	Thread,
	PurgeTask,
	SetLink,
	agentsOf,
} from "./Kira.ts"
import type { AgentChoice } from "./Kira.ts"
import type { LinkShown, NewLink } from "@kira/board/Links"
import { LinksPanel, linkFrom, linkOf } from "./LinksPanel.ts"
import { ConfirmDialog } from "./ui/uicontext/components/Dialog.ts"
import type { Message } from "@kira/board/Messages"
import type { Project } from "./Project.ts"
import type { Subtask, TaskRef } from "@kira/board/Tasks"
import { Input } from "./ui/uicontext/components/FormControls.ts"
import { GlyphView } from "./ui/uicontext/components/Glyph.ts"
import { ActivityFeed } from "./ActivityFeed.ts"
import { AppRoute, taskHref } from "./routes.ts"
import { ThreadPanel } from "./ThreadPanel.ts"
import { localeSource } from "./ui/uicontext/components/Locale.ts"
import { NotLoaded } from "./NotLoaded.ts"
import { FollowButton } from "./Follow.ts"

export const TaskPageMessage = UiSchema.TaggedEnum({
	TypedTitle: { id: Schema.String, title: Schema.String },
	TypedDescription: { id: Schema.String, description: Schema.String },
	ChangedTitle: { id: Schema.String, title: Schema.String },
	ChangedDescription: { id: Schema.String, description: Schema.String },
	OpenedPicker: { key: PickerKey },
	TypedSubtask: { title: Schema.String },
	AddedSubtask: { parent: Schema.String },
	SubtaskSettled: { reason: Schema.NullOr(Schema.String) },
	ClosedPicker: {},
	TypedQuery: { query: Schema.String },
	PickedChoice: { id: Schema.String, value: Schema.String },
	EditSettled: { request: Schema.String, reason: Schema.NullOr(Schema.String) },
	ClickedCopy: { text: Schema.String, title: Schema.String },
	ClickedArchive: { id: Schema.String, archived: Schema.Boolean },
	ClickedPurge: {},
	CanceledPurge: {},
	ConfirmedPurge: {},
	Purged: { reason: Schema.NullOr(Schema.String) },
	Left: {},
	CopySettled: { title: Schema.String, copied: Schema.Boolean },
	ClickedUndo: { seq: Schema.Int },
	ClickedGoBack: { seq: Schema.Int },
	ClosedGoBack: {},
	UndoSettled: { reason: Schema.NullOr(Schema.String) },
	ClickedUnlink: { id: Schema.String },
	LinkSettled: { reason: Schema.NullOr(Schema.String) },
})
type TaskPageMessage = typeof TaskPageMessage.Type

/** A page too narrow for its properties beside it. */
const NARROW_PAGE = "@container page (max-width: 759px)"

const styles = stylex.create({
	// the page is the container its narrow layout answers to, whatever the frame around it
	page: {
		display: "flex",
		flexDirection: "column",
		minHeight: 0,
		height: "100%",
		containerType: "inline-size",
		containerName: "page",
	},
	layout: {
		position: "relative",
		display: "grid",
		// narrow, the properties go under the page's content
		gridTemplateColumns: { default: "minmax(0, 1fr) 300px", [NARROW_PAGE]: "minmax(0, 1fr)" },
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
	main: {
		paddingBlock: { default: "76px 64px", [NARROW_PAGE]: "64px 24px" },
		paddingInline: { default: 56, [NARROW_PAGE]: 16 },
	},
	column: { maxWidth: 720, display: "flex", flexDirection: "column", gap: 20 },
	side: {
		paddingBlock: { default: "80px 0", [NARROW_PAGE]: "0 32px" },
		paddingInline: { default: "8px 24px", [NARROW_PAGE]: 8 },
	},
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
	purge: {
		padding: 0,
		borderWidth: 0,
		backgroundColor: "transparent",
		color: color.danger,
		font: "inherit",
		textDecoration: { default: "none", ":hover": "underline" },
		cursor: "pointer",
	},
	link: { color: color.fg, textDecoration: { default: "none", ":hover": "underline" } },
	inset: { paddingInline: 8 },
	subtasks: { display: "flex", flexDirection: "column", gap: 6, fontSize: text.base },
	subtasksHead: {
		display: "flex",
		gap: 8,
		alignItems: "baseline",
		margin: 0,
		fontSize: text.base,
		fontWeight: 500,
	},
	progress: { color: color.muted, fontWeight: 400 },
	subtask: { display: "flex", alignItems: "center", gap: 8 },
	grow: { flexGrow: 1 },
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

/** A task's subtasks, how many are done, and a field to add one. */
const Subtasks = (
	h: Html.H<TaskPageMessage>,
	prefix: string,
	task: DetailedTask,
	subtasks: ReadonlyArray<Subtask>,
	typing: string,
) => {
	const done = subtasks.filter((sub) => sub.status === "done").length
	return h.section.attrs({ "aria-label": "Subtasks", ...sx(styles.subtasks) }).children(
		h.h2
			.attrs(sx(styles.subtasksHead))
			.children(
				"Subtasks",
				subtasks.length > 0 &&
					h.span.attrs(sx(styles.progress)).children(`${done} of ${subtasks.length} done`),
			),
		...subtasks.map((sub) => {
			const glyph = statusGlyph(sub.status)
			return h.div
				.attrs(sx(styles.subtask))
				.children(glyph === undefined ? null : GlyphView(h, glyph, 14), refLink(h, prefix, sub))
		}),
		!task.archived &&
			h.form
				.attrs(sx(styles.subtask))
				.on("submit", () => TaskPageMessage.AddedSubtask({ parent: task.id }), {
					preventDefault: true,
				})
				.children(
					Input(h, { style: styles.grow })
						.attrs({ name: "subtask", "aria-label": "New subtask", placeholder: "Add subtask…" })
						.value(typing)
						.on("input", ({ value }) => TaskPageMessage.TypedSubtask({ title: value })),
				),
	)
}

const choiceOf = (prefix: string, task: TaskRef) => ({
	id: task.id,
	label: `${taskKey(prefix, task)} ${task.title}`,
})

/** How many messages the thread holds, leaving out retracted ones. */
const liveMessages = (thread: AsyncResult.AsyncResult<ReadonlyArray<Message>, unknown>) =>
	AsyncResult.isSuccess(thread) ? thread.value.filter((m) => !m.archived).length : 0

const refLink = (h: Html.H<TaskPageMessage>, prefix: string, task: TaskRef, inset = false) =>
	h.a
		.attrs({ href: taskHref(prefix, task), ...sx(styles.link, inset && styles.inset) })
		.children(`${taskKey(prefix, task)} ${task.title}`)

const fileSubtask = (parent: string, title: string) =>
	FileTask.make({
		task: { id: `task_${crypto.randomUUID().replaceAll("-", "")}`, title, parent },
	}).pipe(
		Command.match({
			onSuccess: () => TaskPageMessage.SubtaskSettled({ reason: null }),
			onFailure: (failure) => TaskPageMessage.SubtaskSettled({ reason: failureText(failure) }),
		}),
	)

const setLink = (link: NewLink, on: boolean) =>
	SetLink.make({ link, on }).pipe(
		Command.match({
			onSuccess: () => TaskPageMessage.LinkSettled({ reason: null }),
			onFailure: (failure) => TaskPageMessage.LinkSettled({ reason: failureText(failure) }),
		}),
	)

const statusGlyph = (status: string) =>
	taskFields.find((f) => f.key === "status")?.options?.find((o) => o.value === status)?.glyph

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
		/** asking whether to erase the archived task for good */
		purging: Schema.Boolean,
		/** the change GoBack is being asked about, while its dialog is open */
		goingBack: Schema.NullOr(Schema.Int),
		/** the title being typed for a new subtask */
		subtask: Schema.String,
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
		// the thread's count, in the side panel (the thread itself reads the same)
		thread: {
			query: Thread,
			args: ({ queries }) =>
				AsyncResult.isSuccess(queries.detail)
					? { homeType: "task" as const, home: queries.detail.value.task.id }
					: undefined,
		},
		// what "Parent" and "Duplicate of" offer: tasks whose title or key holds what was typed
		candidates: {
			query: Tasks,
			args: ({ model }) =>
				model.picker !== null && pickingTask(model.picker.key)
					? { filter: { text: model.picker.query }, order: "newest" as const }
					: undefined,
		},
	},
})
	.make({
		init: () => ({
			picker: closedPicker,
			typing: {},
			error: null,
			subtask: "",
			purging: false,
			goingBack: null,
		}),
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
					const key = $.model.picker?.key
					if (key === "blocks" || key === "blocked_by" || key === "relates") {
						const link = linkFrom(id, key, value)
						return link === undefined
							? $.evolve({ picker: closedPicker })
							: $.evolve({ picker: closedPicker, error: null }).run(setLink(link, true))
					}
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
				ClickedPurge: () => $.evolve({ purging: true, error: null }),
				CanceledPurge: () => $.evolve({ purging: false }),
				ConfirmedPurge: () => {
					const shown = Option.getOrUndefined(taskOf($.queries.detail))
					return shown === undefined
						? $.evolve({ purging: false, error: REFUSALS.NotFound })
						: $.evolve({ purging: false }).run(
								PurgeTask.make({ id: shown.id, number: shown.number }).pipe(
									Command.match({
										onSuccess: () => TaskPageMessage.Purged({ reason: null }),
										onFailure: (failure) =>
											TaskPageMessage.Purged({ reason: failureText(failure) }),
									}),
								),
							)
				},
				// the task is gone: say so, and go back to the list
				Purged: ({ reason }) =>
					reason === null
						? $.send(
								ToastProvider,
								showToast({ id: "purged", title: "Deleted for good", variant: "success" }),
							).run(
								Router.push(AppRoute, AppRoute.Tasks()).pipe(Command.as(TaskPageMessage.Left())),
							)
						: $.evolve({ error: reason }),
				Left: () => $.model,
				CopySettled: ({ title, copied }) =>
					$.send(
						ToastProvider,
						showToast({ id: `copy:${title}`, title, variant: copied ? "success" : "danger" }),
					),
				EditSettled: ({ reason }) => (reason === null ? $.model : $.evolve({ error: reason })),
				ClickedGoBack: ({ seq }) => $.evolve({ goingBack: seq }),
				ClosedGoBack: () => $.evolve({ goingBack: null }),
				ClickedUndo: ({ seq }) =>
					$.evolve({ error: null }).run(
						undoChange(seq).pipe(
							Command.map(({ reason }) => TaskPageMessage.UndoSettled({ reason })),
						),
					),
				UndoSettled: ({ reason }) => $.send(ToastProvider, showToast(undoToast(reason))),
				ClickedUnlink: ({ id }) => {
					const shown = Option.getOrUndefined(taskOf($.queries.detail))
					const link = linksOf($.queries.detail).links.find((each) => each.id === id)
					return shown === undefined || link === undefined
						? $.model
						: $.evolve({ error: null }).run(setLink(linkOf(shown.id, link), false))
				},
				LinkSettled: ({ reason }) => $.evolve({ error: reason }),
				TypedSubtask: ({ title }) => $.evolve({ subtask: title }),
				AddedSubtask: ({ parent }) =>
					$.model.subtask.trim() === ""
						? $.model
						: $.evolve({ subtask: "", error: null }).run(
								fileSubtask(parent, $.model.subtask.trim()),
							),
				SubtaskSettled: ({ reason }) => $.evolve({ error: reason }),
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
						readFailed(h.queries.detail) &&
						!(h.props.number === null || refusedAs(h.queries.detail, "NotFound"))
							? NotLoaded(h, { key: "not-loaded", props: { what: "this task", page: true } })
							: h.p
									.attrs(sx(styles.muted))
									.children(
										h.props.number === null || refusedAs(h.queries.detail, "NotFound")
											? "There's no such task."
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
							liveMessages(h.queries.thread),
							agentsOf(h.queries.agents),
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
		readonly parent: TaskRef | null
		readonly subtasks: ReadonlyArray<Subtask>
		readonly links: ReadonlyArray<LinkShown>
	},
	{ readonly _tag: string }
>

interface Links {
	readonly original: TaskRef | null
	readonly duplicates: ReadonlyArray<TaskRef>
	readonly parent: TaskRef | null
	readonly subtasks: ReadonlyArray<Subtask>
	/** what it blocks, is blocked by, and relates to, on and off */
	readonly links: ReadonlyArray<LinkShown>
}
const NO_LINKS: Links = { original: null, duplicates: [], parent: null, subtasks: [], links: [] }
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
		readonly subtask: string
		readonly purging: boolean
		readonly goingBack: number | null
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
	links: Links,
	candidates: ReadonlyArray<TaskRef>,
	messages: number,
	agents: ReadonlyArray<AgentChoice>,
) =>
	h.div
		.key(task.id)
		.attrs(sx(styles.layout))
		.children(
			h.div.attrs({ role: "toolbar", "aria-label": "Task", ...sx(styles.toolbar) }).children(
				StarButton(h, { key: `star:${task.id}`, props: { type: "task", id: task.id } }),
				FollowButton(h, { key: `follow:${task.id}`, props: { type: "task", id: task.id } }),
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
						h.p.attrs({ role: "status", ...sx(styles.archived) }).children(
							"This task is archived. Restore it to change it, or ",
							h.button
								.attrs({ type: "button", ...sx(styles.purge) })
								.on("click", TaskPageMessage.ClickedPurge())
								.children("delete it for good"),
							".",
						),
					ConfirmDialog(h, {
						key: "purge",
						open: model.purging,
						title: `Delete ${taskKey(prefix, task)} for good?`,
						description:
							"Its title, description and thread are erased, and its history keeps only who changed what and when. This can't be undone.",
						confirmLabel: "Delete for good",
						onCancel: TaskPageMessage.CanceledPurge(),
						onConfirm: TaskPageMessage.ConfirmedPurge(),
					}),
					links.parent !== null &&
						h.p
							.attrs(sx(styles.archived))
							.children("Subtask of ", refLink(h, prefix, links.parent)),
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
					FilesOn(h, { key: `files:${task.id}`, props: { homeType: "task", home: task.id } }),
					Subtasks(h, prefix, task, links.subtasks, model.subtask),
					AttachmentsOn(h, {
						key: `attachments:${task.id}`,
						props: { homeType: "task", home: task.id },
					}),
					LinksPanel(h, {
						prefix,
						task,
						links: links.links,
						candidates,
						projects,
						state: model.picker,
						messages: {
							opened: (key) => TaskPageMessage.OpenedPicker({ key }),
							closed: TaskPageMessage.ClosedPicker(),
							typed: (query) => TaskPageMessage.TypedQuery({ query }),
							picked: (value) => TaskPageMessage.PickedChoice({ id: task.id, value }),
						},
						unlink: (link) => TaskPageMessage.ClickedUnlink({ id: link.id }),
					}),
					model.error !== null &&
						h.p.attrs({ role: "alert", ...sx(styles.error) }).children(model.error),
					ThreadPanel(h, {
						key: `thread:${task.id}`,
						props: { homeType: "task", home: task.id, archived: task.archived },
					}),
					ActivityFeed(h, {
						activity,
						actors,
						record: {
							what: "task",
							fields: [
								...listFields(people, projects, agents),
								parentField(links.parent === null ? [] : [choiceOf(prefix, links.parent)]),
								originalField(links.original === null ? [] : [choiceOf(prefix, links.original)]),
							],
						},
						links: links.links,
						prefix,
						undo: (seq) => TaskPageMessage.ClickedUndo({ seq }),
						goBack: (seq) => TaskPageMessage.ClickedGoBack({ seq }),
					}),
					model.goingBack !== null &&
						GoBackDialog(h, {
							key: `go-back:${task.id}:${model.goingBack}`,
							props: { type: "task", id: task.id, seq: model.goingBack },
							onEmit: () => TaskPageMessage.ClosedGoBack(),
						}),
				),
			),
			h.aside.attrs({ "aria-label": "Properties", ...sx(styles.side) }).children(
				h.h2.attrs(sx(styles.sideLabel)).children("Properties"),
				TaskPickers(h, {
					status: task.status,
					priority: task.priority,
					assignee: task.assignee,
					project: task.project,
					delegation: { delegate: task.delegate, agents },
					related: {
						parent: links.parent === null ? null : choiceOf(prefix, links.parent),
						original: links.original === null ? null : choiceOf(prefix, links.original),
						candidates: candidates.map((other) => choiceOf(prefix, other)),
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
				messages > 0 &&
					h.a
						.attrs({ href: "#thread", ...sx(styles.link, styles.inset) })
						.children(`${messages} ${messages === 1 ? "message" : "messages"}`),
				links.duplicates.length > 0 &&
					h.div
						.attrs(sx(styles.related))
						.children(
							h.h2.attrs(sx(styles.sideLabel)).children("Duplicates"),
							...links.duplicates.map((other) => refLink(h, prefix, other, true)),
						),
			),
		)
