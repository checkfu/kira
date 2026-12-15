import { Html, HtmlCommand } from "effect/ui/html"
import { isMac, Kbd, KeyHint } from "./ui/uicontext/components/Kbd.ts"
import * as stylex from "@stylexjs/stylex"
import { Effect, Schema } from "effect"
import { Command, Router, UiSchema } from "effect/ui"
import { only } from "./ui/uicontext/components/Emit.ts"
import { uploaded, withoutUploading, withUploading } from "./PastedPictures.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import type { DialogOptions } from "./ui/uicontext/components/Dialog.ts"
import { Dialog } from "./ui/uicontext/components/Dialog.ts"
import { Switch } from "./ui/uicontext/components/Switch.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { text } from "./text.stylex.ts"
import { color, space } from "./ui/uicontext/components/tokens.stylex.ts"
import type { Person } from "./Issue.ts"
import { Priority, Status, Email, ProjectId } from "./Issue.ts"
import type { Label } from "./Kira.ts"
import { CreateLabel, failureText, SetIssueLabels, UploadPictures } from "./Kira.ts"
import type { Project } from "./Project.ts"
import { onToastAction, showToast } from "./ui/uicontext/components/Toast.ts"
import { AppRoute } from "./routes.ts"
import type { LabelToMake, PickerKey } from "./IssuePickers.ts"
import {
	closedPicker,
	IssuePickers,
	labelPick,
	labelSent,
	labelSettled,
	NewLabel,
	noNewLabel,
	PickerState,
	pickedChange,
} from "./IssuePickers.ts"

const Form = {
	title: Schema.String,
	description: Schema.String,
	status: Status,
	priority: Priority,
	assignee: Schema.NullOr(Email),
	project: Schema.NullOr(ProjectId),
	/** the labels it is filed with, by id */
	labels: Schema.Array(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
	/** Create more: filing keeps the dialog open for the next one */
	more: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
}

export const DraftSchema = Schema.Union([
	Schema.TaggedStruct("Closed", {}),
	Schema.TaggedStruct("Writing", {
		...Form,
		picker: PickerState,
		/** a label typed into its labels menu, on its way to the board; none in a draft from before */
		making: NewLabel.pipe(Schema.withDecodingDefaultKey(Effect.succeed(noNewLabel))),
		error: Schema.NullOr(Schema.String),
	}),
	Schema.TaggedStruct("Saving", Form),
	/** closed, holding what was written: the next open takes it up again, until filed or discarded */
	Schema.TaggedStruct("Kept", Form),
])
export type Draft = typeof DraftSchema.Type
export type Writing = Extract<Draft, { readonly _tag: "Writing" }>
export type Saving = Extract<Draft, { readonly _tag: "Saving" }>
type Kept = Extract<Draft, { readonly _tag: "Kept" }>

export const closedDraft: Draft = { _tag: "Closed" }

/** Said when a dialog comes back from history while its save was on its way. */
export const MAY_BE_FILED =
	"This may have been filed already. Look in the list before filing it again."

/** A draft being filed, open again to write in, saying why. */
export const writingAgain = (draft: Saving, error: string): Writing => ({
	...draft,
	_tag: "Writing",
	picker: closedPicker,
	making: noNewLabel,
	error,
})

/** What is filed from a draft: what it holds, without its open picker, label on its way or error. */
export const savingOf = (draft: Writing): Saving => {
	const { picker: _, making: __, error: ___, ...form } = draft
	return { ...form, _tag: "Saving" }
}

/**
 * The draft after Back, forward or a reload: one that was being filed is open again, saying it may
 * be filed; a label that was on its way has no answer coming, so none is.
 */
export const draftAtRest = (draft: Draft): Draft =>
	draft._tag === "Saving"
		? writingAgain(draft, MAY_BE_FILED)
		: draft._tag === "Writing"
			? { ...draft, making: noNewLabel }
			: draft

/** Whether a draft holds anything the person wrote or picked, beyond where it was opened from. */
export const written = (draft: Writing | Kept): boolean =>
	draft.title.trim() !== "" ||
	draft.description.trim() !== "" ||
	draft.labels.length > 0 ||
	draft.priority !== "none" ||
	draft.assignee !== null

/**
 * The draft as the dialog closes (Escape, a press outside, its trigger): what was written is kept
 * for the next open; an empty one is let go. One being filed stays as it is.
 */
export const closeDraft = (draft: Draft): Draft => {
	if (draft._tag !== "Writing") {
		return draft
	}
	const { picker: _, making: __, error: ___, ...form } = draft
	return written(draft) ? { ...form, _tag: "Kept" } : closedDraft
}

/** The draft as the dialog opens: what was kept is taken up again; with none, `fresh`. */
export const openDraft = (draft: Draft, fresh: Writing): Draft =>
	draft._tag === "Closed"
		? fresh
		: draft._tag === "Kept"
			? { ...draft, _tag: "Writing", picker: closedPicker, making: noNewLabel, error: null }
			: draft

/** Whether the dialog shows: its draft is being written or saved. */
export const draftShown = (draft: Draft): draft is Writing | Saving =>
	draft._tag === "Writing" || draft._tag === "Saving"

/** The draft once the dialog's Discard is pressed: let go, and the dialog closes. */
export const discardDraft = (draft: Draft): Draft => (draft._tag === "Saving" ? draft : closedDraft)

export const writing = (
	status: Status = "backlog",
	project: ProjectId | null = null,
	more = false,
): Writing => ({
	_tag: "Writing",
	title: "",
	description: "",
	status,
	priority: "none",
	assignee: null,
	project,
	labels: [],
	more,
	picker: closedPicker,
	making: noNewLabel,
	error: null,
})

/** What Open on a filed issue's notice sends, with the issue's key, to the page that takes C there. */
const OPEN_FILED = "issue:open-filed"

/**
 * The notice of an issue just filed, "Filed KIR-n", with Open to go to it: on a list sorted so the
 * issue is not at the top it is the way there, so it stays as long as any notice with an action.
 */
export const filedToast = (id: string, key: string, title: string) =>
	showToast({
		id: `filed:${id}`,
		title: `Filed ${key}`,
		description: title,
		variant: "success",
		action: { label: "Open", event: OPEN_FILED, detail: [key] },
	})

/**
 * Hears Open on a filed issue's notice: one listener a page, by whichever files issues there (the
 * list's own New issue, or the shell's C everywhere else), so a press goes there once.
 */
export const onOpenFiled = <M>(message: (key: string) => M) =>
	onToastAction(OPEN_FILED, ([key]) => (key === undefined ? undefined : message(key)))

/** Goes to an issue's page by its key, as Open on its notice does. */
export const openFiled = (key: string) =>
	Router.push(AppRoute, AppRoute.IssueByKey({ params: { key } })).pipe(Command.asNoop)

/**
 * What follows a filed issue: the dialog closes, or with Create more on it's there again, empty,
 * for the next one, keeping what was picked for this one (its status, priority, assignee, project
 * and labels).
 */
export const afterFiled = (draft: Draft): Draft =>
	draft._tag === "Saving" && draft.more
		? {
				...writing(draft.status, draft.project, true),
				priority: draft.priority,
				assignee: draft.assignee,
				labels: draft.labels,
			}
		: closedDraft

/** What the board files from the dialog: its labels go on in the same change that files it. */
/**
 * Whether labels picked for a new issue are missing from the issue the board answered with. A
 * board from before labels went on with the issue (a page meeting one mid-deploy) files the issue
 * and drops them, saying nothing.
 */
export const labelsMissed = (
	picked: ReadonlyArray<string>,
	answered: ReadonlyArray<string>,
): boolean =>
	picked.length > 0 &&
	(picked.length !== answered.length || picked.some((label) => !answered.includes(label)))

/** Puts the picked labels on an issue just filed without them; `done` hears why not, or null. */
export const putPickedLabels = <M>(
	issue: { readonly id: string; readonly number: number; readonly labels: ReadonlyArray<string> },
	picked: ReadonlyArray<string>,
	done: (reason: string | null) => M,
) =>
	SetIssueLabels.make({ id: issue.id, number: issue.number, was: issue.labels, to: picked }).pipe(
		Command.match({
			onSuccess: () => done(null),
			onFailure: (failure) => done(failureText(failure)),
		}),
	)

export const newIssueOf = (draft: Writing) => ({
	title: draft.title.trim(),
	description: draft.description,
	status: draft.status,
	priority: draft.priority,
	assignee: draft.assignee,
	project: draft.project,
	...(draft.labels.length === 0 ? {} : { labels: draft.labels }),
})

/** The title, which has focus as the dialog opens: its owner runs `focusOpened(NewIssueTitle)`. */
export const NewIssueTitle = Html.ref("NewIssue.title", "input")
const DescriptionField = Html.ref("NewIssue.description", "textarea")

const BoxMessage = UiSchema.TaggedEnum({
	Typed: { value: Schema.String, caret: Schema.NullOr(Schema.Int) },
	MovedCaret: { caret: Schema.NullOr(Schema.Int) },
	/** pictures pasted: named at the caret at once, and sent up */
	Pasted: { files: Schema.Array(Schema.instanceOf(globalThis.File)) },
	Uploaded: {
		request: Schema.String,
		files: Schema.Array(
			Schema.Struct({ id: Schema.String, name: Schema.String, type: Schema.String }),
		),
	},
	NotUploaded: { request: Schema.String, why: Schema.String },
})

/** What the description box tells the dialog: the words are now these. */
const BoxEvents = UiSchema.TaggedEnum({ Changed: { value: Schema.String } })

/** A pasted screenshot has no name of its own. */
const nameOf = (file: File) =>
	file.name === "" || file.name === "image.png" ? "Pasted image.png" : file.name

const boxStyles = stylex.create({
	problem: { margin: 0, fontSize: text.base, color: color.danger },
})

/**
 * The description's field. A picture pasted into it is named at the caret at once, as a line that
 * says it is uploading, and sent up; the line becomes the picture once it is stored (the board
 * attaches it to the issue when it is filed). One that cannot be sent goes, with why.
 */
const DescriptionBox = Html.component({
	name: "NewIssueDescription",
	props: Schema.Struct({ value: Schema.String, readOnly: Schema.Boolean }),
	model: Schema.Struct({
		caret: Schema.NullOr(Schema.Int),
		/** how many pastes there have been: each one's lines are named by it */
		pasted: Schema.Int,
		problem: Schema.NullOr(Schema.String),
	}),
	message: BoxMessage,
	events: BoxEvents,
}).make({
	init: () => ({ caret: null, pasted: 0, problem: null }),
	update: ($, message) =>
		BoxMessage.match(message, {
			Typed: ({ value, caret }) => $.evolve({ caret }).emit(BoxEvents.Changed({ value })),
			MovedCaret: ({ caret }) => $.evolve({ caret }),
			Pasted: ({ files }) => {
				if (files.length === 0 || $.props.readOnly) {
					return $.model
				}
				const request = `paste${$.model.pasted + 1}`
				const named = files.map((file) => ({ file, name: nameOf(file) }))
				const next = withUploading(
					$.props.value,
					$.model.caret ?? $.props.value.length,
					request,
					named.map(({ name }, index) => ({ index, name })),
				)
				return $.evolve({ pasted: $.model.pasted + 1, caret: next.caret, problem: null })
					.emit(BoxEvents.Changed({ value: next.text }))
					.run(
						UploadPictures.make({
							uploads: named.map(({ file, name }) =>
								name === file.name ? file : new File([file], name, { type: file.type }),
							),
						}).pipe(
							Command.match({
								onSuccess: (stored) => BoxMessage.Uploaded({ request, files: stored }),
								onFailure: (failure) =>
									BoxMessage.NotUploaded({ request, why: failureText(failure) }),
							}),
						),
					)
			},
			Uploaded: ({ request, files }) => {
				const next = files.reduce(
					(words, file, index) => uploaded(words, request, index, file),
					$.props.value,
				)
				return next === $.props.value ? $.model : $.emit(BoxEvents.Changed({ value: next }))
			},
			NotUploaded: ({ request, why }) => {
				const next = withoutUploading($.props.value, request)
				const told = $.evolve({ problem: why })
				return next === $.props.value ? told : told.emit(BoxEvents.Changed({ value: next }))
			},
		}),
	view: (h, model) =>
		h.div.children(
			h.textarea
				.ref(DescriptionField)
				.attrs({
					name: "description",
					placeholder: "Add description…",
					"aria-label": "Description",
					...sx(styles.description),
				})
				.attrs({ readonly: h.props.readOnly ? "" : undefined })
				.value(h.props.value)
				.on("input", ({ value, selectionStart }) =>
					BoxMessage.Typed({ value, caret: selectionStart }),
				)
				.on("selectionchange", ({ selectionStart }) =>
					BoxMessage.MovedCaret({ caret: selectionStart }),
				)
				// a picture on the clipboard is taken here; words on it are pasted as ever
				.on(
					"paste",
					({ files }) => {
						const pictures = files.filter((file) => file.type.startsWith("image/"))
						return pictures.length === 0 ? undefined : BoxMessage.Pasted({ files: pictures })
					},
					{ preventDefault: true },
				),
			model.problem !== null &&
				h.p.attrs({ role: "alert", ...sx(boxStyles.problem) }).children(model.problem),
		),
})

/**
 * Puts the caret in the form's description: what its owner runs when Enter is pressed in the
 * title. One rule with an issue's own page: Enter goes on from the title to the description,
 * and Cmd/Ctrl+Enter files from either field (the dialog's own key).
 */
export const toDescription = <M>(done: () => M) => HtmlCommand.focus(DescriptionField, done)

/**
 * The key that files from either field, shown on the button that does the same: Enter alone goes
 * on from the title, so the form says which key finishes. Named for the machine it runs on; not
 * read out with the button's name (the button carries `aria-keyshortcuts`), and gone on touch.
 */
const fileKey = <M>(h: Html.H<M>) =>
	KeyHint(h)
		.attrs({ "aria-hidden": "true" })
		.children(Kbd(h, "mod+enter", { size: "sm", tone: "inherit", mac: isMac() }))
const FILE_KEYS = () => (isMac() ? "Meta+Enter" : "Control+Enter")

export interface DraftMessages<M> {
	readonly opened: (open: boolean) => M
	readonly typedTitle: (title: string) => M
	readonly typedDescription: (description: string) => M
	/** Enter in the title: the description is next. The owner answers with `toDescription`. */
	readonly enteredTitle: M
	readonly openedPicker: (key: PickerKey) => M
	readonly closedPicker: M
	readonly typedQuery: (query: string) => M
	readonly picked: (value: string) => M
	readonly submitted: M
	readonly toggledMore: (on: boolean) => M
	/** Discard, shown while the draft holds something written: it is let go */
	readonly discarded: M
}

/**
 * Whether the draft is filed now, by the button, by Enter in a field or by Cmd/Ctrl+Enter: a draft
 * with a title, no picker open and no label on its way. Enter in an open picker's search is the
 * picker's, though the browser sends the form around it too (a field's Enter submits its form): it
 * never files.
 */
export const fileable = (draft: Draft): Writing | undefined =>
	draft._tag === "Writing" &&
	draft.title.trim() !== "" &&
	draft.picker === null &&
	draft.making._tag === "NoNewLabel"
		? draft
		: undefined

/** What a pick in the dialog's pickers leaves: the draft, and a new label to make for it first. */
export type Picked =
	| { readonly _tag: "Drafted"; readonly draft: Writing }
	| { readonly _tag: "Make"; readonly draft: Writing; readonly label: LabelToMake }

export const pick = (draft: Writing, value: string, labels: ReadonlyArray<Label>): Picked => {
	// the labels menu is an issue's page's: a label picked goes on, or comes off when it was there,
	// a name typed is made; the list stays open for more
	if (draft.picker?.key === "labels") {
		const picked = labelPick(draft.labels, value, draft.picker, labels, draft.making)
		return picked._tag === "Make"
			? {
					_tag: "Make",
					draft: { ...draft, ...labelSent(draft.picker, picked.label) },
					label: picked.label,
				}
			: {
					_tag: "Drafted",
					draft: picked._tag === "Toggled" ? { ...draft, labels: picked.to } : draft,
				}
	}
	const change = pickedChange(draft.picker?.key ?? null, value)
	return {
		_tag: "Drafted",
		draft: {
			...draft,
			status: change?.status ?? draft.status,
			priority: change?.priority ?? draft.priority,
			assignee: change?.assignee === undefined ? draft.assignee : change.assignee,
			project: change?.project === undefined ? draft.project : change.project,
			picker: closedPicker,
		},
	}
}

/** The board's answer to a label made for a draft: the label it kept, or why it did not. */
export const LabelAnswer = Schema.Union([
	Schema.TaggedStruct("Kept", { id: Schema.String }),
	Schema.TaggedStruct("Refused", { reason: Schema.String }),
])
export type LabelAnswer = typeof LabelAnswer.Type

/**
 * Makes a label typed into the dialog's labels menu: the issue is not filed yet, so the label is
 * made on its own and then picked. Its answer waits for the workspace's labels to be read again, so
 * the label is there by name when the draft picks it.
 */
export const makeLabel = <M>(label: LabelToMake, done: (answer: LabelAnswer) => M) =>
	CreateLabel.make(label).pipe(
		Command.match({
			onSuccess: (made) => done({ _tag: "Kept", id: made.id }),
			onFailure: (failure) => done({ _tag: "Refused", reason: failureText(failure) }),
		}),
		Command.afterRefetch("5 seconds"),
	)

/**
 * The draft once its new label is answered: kept, the board's label is picked in its place; refused,
 * the name goes back in the search, with why.
 */
export const labelAnswered = (draft: Draft, answer: LabelAnswer): Draft =>
	draft._tag !== "Writing"
		? draft
		: answer._tag === "Kept"
			? {
					...draft,
					...labelSettled(draft.picker, draft.making, true),
					labels: draft.labels.includes(answer.id) ? draft.labels : [...draft.labels, answer.id],
					error: null,
				}
			: { ...draft, ...labelSettled(draft.picker, draft.making, false), error: answer.reason }

const styles = stylex.create({
	body: {
		display: "flex",
		flexDirection: "column",
		gap: space.sm,
		paddingBlock: "18px 14px",
		paddingInline: 18,
	},
	dialog: { alignSelf: "start", marginBlockStart: "14vh" },
	error: { margin: 0, fontSize: text.base, color: color.danger },
	footer: {
		display: "flex",
		flexWrap: "wrap",
		alignItems: "center",
		gap: space.sm,
		paddingBlockStart: space.md,
	},
	// the pills take the room there is; on a phone, a line of their own above Create
	pills: {
		flexGrow: 1,
		flexBasis: { default: 0, "@media (max-width: 640px)": "100%" },
		minWidth: 0,
	},
	// its words stay on one line beside however many pills
	create: { marginInlineStart: "auto", flexShrink: 0, whiteSpace: "nowrap" },
	// Discard with nothing to let go: its place is kept, unseen, so the row never moves
	held: { visibility: "hidden" },
	title: {
		borderWidth: 0,
		borderStyle: "none",
		outline: "none",
		boxShadow: "none",
		backgroundColor: "transparent",
		color: color.fg,
		fontSize: text.headline,
		fontWeight: 500,
		padding: 0,
	},
	description: {
		borderWidth: 0,
		borderStyle: "none",
		outline: "none",
		boxShadow: "none",
		backgroundColor: "transparent",
		color: color.fg,
		font: "inherit",
		fontSize: text.body,
		minHeight: 96,
		resize: "none",
		padding: 0,
	},
})

export const NewIssueDialog = <M>(
	h: Html.H<M>,
	draft: Draft,
	people: ReadonlyArray<Person>,
	projects: ReadonlyArray<Project>,
	/** the workspace's labels, to file it with */
	labels: ReadonlyArray<Label>,
	messages: DraftMessages<M>,
	/** the button that opens it; none where a key opens it (C, from anywhere) */
	trigger?: DialogOptions<M, []>["trigger"],
) => {
	const form = draftShown(draft) ? draft : writing()
	const saving = draft._tag === "Saving"
	return Dialog(h, {
		key: "new-issue",
		open: draftShown(draft),
		onOpenChange: messages.opened,
		title: "New issue",
		hideTitle: true,
		size: "lg",
		style: styles.dialog,
		...(trigger === undefined ? {} : { trigger }),
		onSubmit: messages.submitted,
		children: h.div.attrs(sx(styles.body)).children(
			h.input
				.attrs({
					name: "title",
					placeholder: "Issue title",
					"aria-label": "Issue title",
					autofocus: "",
					...sx(styles.title),
				})
				.ref(NewIssueTitle)
				.attrs({ readonly: saving ? "" : undefined })
				.value(form.title)
				.on("input", ({ value }) => messages.typedTitle(value))
				// Enter goes on to the description; it does not file (Cmd/Ctrl+Enter does, anywhere)
				.on(
					"keydown",
					// this field's handler is the one that hears its keys, so Cmd/Ctrl+Enter is answered
					// here too: the form's own shortcut does not hear a key this handler was given
					({ key, shift, composing, meta, ctrl }) =>
						key !== "Enter" || shift || composing
							? undefined
							: meta || ctrl
								? messages.submitted
								: messages.enteredTitle,
					{ preventDefault: true },
				),
			DescriptionBox(h, {
				key: "description",
				props: { value: form.description, readOnly: saving },
				onEmit: only({ Changed: ({ value }) => messages.typedDescription(value) }),
			}),
			h.div.attrs(sx(styles.footer)).children(
				h.div.attrs(sx(styles.pills)).children(
					IssuePickers(h, {
						status: form.status,
						priority: form.priority,
						assignee: form.assignee,
						project: form.project,
						labelling: {
							held: form.labels,
							labels,
							making: form._tag === "Writing" ? form.making : noNewLabel,
						},
						people,
						projects,
						state: form._tag === "Writing" ? form.picker : closedPicker,
						messages: {
							opened: messages.openedPicker,
							closed: messages.closedPicker,
							typed: messages.typedQuery,
							picked: messages.picked,
						},
						look: "chips",
					}),
				),
				h.span.attrs(sx(styles.create)).children(
					Switch(h, {
						key: "create-more",
						checked: form.more,
						disabled: saving,
						size: "sm",
						label: "Create more",
						onToggle: messages.toggledMore,
					}),
				),
				// what was written is kept when the dialog closes: Discard lets it go. With nothing
				// to let go it keeps its place, unseen and out of reach, so the chips and Create never
				// move under the pointer as the first letter is typed
				form._tag === "Writing" && written(form)
					? Button(h, { emphasis: "ghost", type: "button" })
							.key("discard")
							.on("click", messages.discarded)
							.children("Discard")
					: Button(h, { emphasis: "ghost", type: "button", style: styles.held })
							.key("discard")
							.attrs({ "aria-hidden": "true", inert: "", tabindex: "-1" })
							.children("Discard"),
				Button(h, { tone: "primary", type: "submit" })
					.attrs({ "aria-keyshortcuts": FILE_KEYS() })
					// a label on its way is waited for: the issue is filed with it
					.disabled(
						saving ||
							form.title.trim() === "" ||
							(form._tag === "Writing" && form.making._tag === "LabelOnItsWay"),
					)
					.children(saving ? "Creating…" : "Create issue", !saving && fileKey(h)),
			),
			form._tag === "Writing" &&
				form.error !== null &&
				h.p.attrs({ role: "alert", ...sx(styles.error) }).children(form.error),
		),
	})
}
