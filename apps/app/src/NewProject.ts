import { Html, HtmlCommand } from "effect/ui/html"
import { isMac, Kbd, KeyHint } from "./ui/uicontext/components/Kbd.ts"
import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import { Email, Priority } from "./Issue.ts"
import { Day } from "@kira/board/Values"
import { ProjectStatus } from "@kira/board/Projects"
import { Button } from "./ui/uicontext/components/Button.ts"
import type { DialogOptions } from "./ui/uicontext/components/Dialog.ts"
import { Dialog } from "./ui/uicontext/components/Dialog.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { text } from "./text.stylex.ts"
import { color, space } from "./ui/uicontext/components/tokens.stylex.ts"
import type { Person } from "./Issue.ts"
import type { ProjectPickerKey } from "./ProjectPickers.ts"
import {
	closedProjectPicker,
	pickedProjectChange,
	ProjectPickers,
	ProjectPickerState,
} from "./ProjectPickers.ts"

const Form = {
	title: Schema.String,
	description: Schema.String,
	status: ProjectStatus,
	priority: Priority,
	lead: Schema.NullOr(Email),
	start: Schema.NullOr(Day),
	target: Schema.NullOr(Day),
}

export const ProjectDraftSchema = Schema.Union([
	Schema.TaggedStruct("Closed", {}),
	Schema.TaggedStruct("Writing", {
		...Form,
		picker: ProjectPickerState,
		error: Schema.NullOr(Schema.String),
	}),
	Schema.TaggedStruct("Saving", Form),
	/** closed, holding what was written: the next open takes it up again, until made or discarded */
	Schema.TaggedStruct("Kept", Form),
])
export type ProjectDraft = typeof ProjectDraftSchema.Type
export type ProjectWriting = Extract<ProjectDraft, { readonly _tag: "Writing" }>

export const closedProjectDraft: ProjectDraft = { _tag: "Closed" }

/** Said when a dialog comes back from history while its save was on its way. */
export const MAY_BE_CREATED =
	"This may have been created already. Look in the list before creating it again."

/** The draft after Back, forward or a reload: one that was being created is open again, saying it may be. */
export const projectDraftAtRest = (draft: ProjectDraft): ProjectDraft =>
	draft._tag === "Saving"
		? { ...draft, _tag: "Writing", picker: closedProjectPicker, error: MAY_BE_CREATED }
		: draft

/** Whether a draft holds anything the person wrote or picked, beyond where it was opened from. */
const projectWritten = (draft: Omit<ProjectWriting, "_tag" | "picker" | "error">): boolean =>
	draft.title.trim() !== "" ||
	draft.description.trim() !== "" ||
	draft.priority !== "none" ||
	draft.lead !== null ||
	draft.start !== null ||
	draft.target !== null

/**
 * The draft as the dialog closes (Escape, a press outside, its trigger): what was written is kept
 * for the next open; an empty one is let go. One being made stays as it is. The rule a new issue's
 * draft keeps (NewIssue.ts).
 */
export const closeProjectDraft = (draft: ProjectDraft): ProjectDraft => {
	if (draft._tag !== "Writing") {
		return draft
	}
	const { picker: _, error: __, ...form } = draft
	return projectWritten(form) ? { ...form, _tag: "Kept" } : closedProjectDraft
}

/** The draft as the dialog opens: what was kept is taken up again; with none, `fresh`. */
export const openProjectDraft = (draft: ProjectDraft, fresh: ProjectWriting): ProjectDraft =>
	draft._tag === "Closed"
		? fresh
		: draft._tag === "Kept"
			? { ...draft, _tag: "Writing", picker: closedProjectPicker, error: null }
			: draft

/** The draft once the dialog's Discard is pressed: let go, and the dialog closes. */
export const discardProjectDraft = (draft: ProjectDraft): ProjectDraft =>
	draft._tag === "Saving" ? draft : closedProjectDraft

export const writingProject = (status: ProjectStatus = "backlog"): ProjectWriting => ({
	_tag: "Writing",
	title: "",
	description: "",
	status,
	priority: "none",
	lead: null,
	start: null,
	target: null,
	picker: closedProjectPicker,
	error: null,
})

export const pickProject = (draft: ProjectWriting, value: string): ProjectWriting => {
	const change = pickedProjectChange(draft.picker?.key ?? null, value)
	return {
		...draft,
		status: change?.status ?? draft.status,
		priority: change?.priority ?? draft.priority,
		lead: change?.lead === undefined ? draft.lead : change.lead,
		picker: closedProjectPicker,
	}
}

/** A start after the target moves the target with it, as the project itself does. */
export const dateProject = (
	draft: ProjectWriting,
	key: "start" | "target",
	day: Day | null,
): ProjectWriting =>
	key === "start"
		? {
				...draft,
				start: day,
				target: day !== null && draft.target !== null && day > draft.target ? day : draft.target,
			}
		: {
				...draft,
				target: day,
				start: day !== null && draft.start !== null && day < draft.start ? day : draft.start,
			}

const DescriptionField = Html.ref("NewProject.description", "textarea")

/**
 * Puts the caret in the form's description: what its owner runs when Enter is pressed in the
 * name. The rule a new issue and every record's page keep: Enter goes on from the name to the
 * description, and Cmd/Ctrl+Enter makes it from either field (the dialog's own key).
 */
export const toProjectDescription = <M>(done: () => M) => HtmlCommand.focus(DescriptionField, done)

/**
 * The key that makes it from either field, shown on the button that does the same: Enter alone goes
 * on from the name, so the form says which key finishes. Named for the machine it runs on; not
 * read out with the button's name (the button carries `aria-keyshortcuts`), and gone on touch.
 */
const fileKey = <M>(h: Html.H<M>) =>
	KeyHint(h)
		.attrs({ "aria-hidden": "true" })
		.children(Kbd(h, "mod+enter", { size: "sm", tone: "inherit", mac: isMac() }))
const FILE_KEYS = () => (isMac() ? "Meta+Enter" : "Control+Enter")

export interface ProjectDraftMessages<M> {
	readonly opened: (open: boolean) => M
	readonly typedTitle: (title: string) => M
	readonly typedDescription: (description: string) => M
	/** Enter in the name: the description is next. The owner answers with `toProjectDescription`. */
	readonly enteredTitle: M
	readonly openedPicker: (key: ProjectPickerKey) => M
	readonly closedPicker: M
	readonly typedQuery: (query: string) => M
	readonly picked: (value: string) => M
	readonly dated: (key: "start" | "target", day: Day | null) => M
	readonly submitted: M
	/** Discard, shown while the draft holds something written: it is let go */
	readonly discarded: M
}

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
	footer: { display: "flex", alignItems: "flex-end", gap: space.sm, paddingBlockStart: space.md },
	create: { marginInlineStart: "auto", flexShrink: 0 },
	// before Create project, at the row's end with it
	discard: { marginInlineStart: "auto", flexShrink: 0 },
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

export const NewProjectDialog = <M>(
	h: Html.H<M>,
	draft: ProjectDraft,
	people: ReadonlyArray<Person>,
	messages: ProjectDraftMessages<M>,
	trigger: NonNullable<DialogOptions<M, []>["trigger"]>,
) => {
	const form = draft._tag === "Closed" || draft._tag === "Kept" ? writingProject() : draft
	const saving = draft._tag === "Saving"
	return Dialog(h, {
		key: "new-project",
		open: draft._tag === "Writing" || draft._tag === "Saving",
		onOpenChange: messages.opened,
		title: "New project",
		hideTitle: true,
		size: "lg",
		style: styles.dialog,
		trigger,
		onSubmit: messages.submitted,
		children: h.div.attrs(sx(styles.body)).children(
			h.input
				.attrs({
					name: "title",
					placeholder: "Project name",
					"aria-label": "Project name",
					autofocus: "",
					...sx(styles.title),
				})
				.attrs({ readonly: saving ? "" : undefined })
				.value(form.title)
				.on("input", ({ value }) => messages.typedTitle(value))
				// Enter goes on to the description; it does not make the project (Cmd/Ctrl+Enter does)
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
			h.textarea
				.ref(DescriptionField)
				.attrs({
					name: "description",
					placeholder: "Write a description, a project brief, or collect ideas…",
					"aria-label": "Description",
					...sx(styles.description),
				})
				.attrs({ readonly: saving ? "" : undefined })
				.value(form.description)
				.on("input", ({ value }) => messages.typedDescription(value)),
			h.div.attrs(sx(styles.footer)).children(
				ProjectPickers(h, {
					status: form.status,
					priority: form.priority,
					lead: form.lead,
					start: form.start,
					target: form.target,
					people,
					state: form._tag === "Writing" ? form.picker : closedProjectPicker,
					messages: {
						opened: messages.openedPicker,
						closed: messages.closedPicker,
						typed: messages.typedQuery,
						picked: messages.picked,
						dated: messages.dated,
					},
					look: "chips",
				}),
				// what was written is kept when the dialog closes: Discard lets it go
				form._tag === "Writing" &&
					projectWritten(form) &&
					Button(h, { emphasis: "ghost", type: "button", style: styles.discard })
						.on("click", messages.discarded)
						.children("Discard"),
				Button(h, { tone: "primary", type: "submit", style: styles.create })
					.attrs({ "aria-keyshortcuts": FILE_KEYS() })
					.disabled(saving || form.title.trim() === "")
					.children(saving ? "Creating…" : "Create project", !saving && fileKey(h)),
			),
			form._tag === "Writing" &&
				form.error !== null &&
				h.p.attrs({ role: "alert", ...sx(styles.error) }).children(form.error),
		),
	})
}
