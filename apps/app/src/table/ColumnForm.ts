import type { Choice, NewField } from "@kira/board/DataTables"
import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import type { Renderer } from "effect/ui"
import { HtmlKeyboard } from "effect/ui/html"
import type { Html } from "effect/ui/html"
import { Button } from "../ui/uicontext/components/Button.ts"
import { Dialog, DialogBody } from "../ui/uicontext/components/Dialog.ts"
import { Input, Select } from "../ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { font, space } from "../ui/uicontext/components/tokens.stylex.ts"

// The form a column is added or renamed in: on a table's page, and where the table stands in a doc.

const styles = stylex.create({
	form: { display: "flex", flexDirection: "column", gap: space.md },
	label: { display: "flex", flexDirection: "column", gap: space.xs, fontSize: font.sm },
})

/** A column menu's last two: both open on every column. */
export const COLUMN_ACTIONS = [
	{ id: "rename", label: "Rename column" },
	{ id: "retire", label: "Retire column" },
]

/** The kinds a field can be added as here. */
const KINDS = [
	{ kind: "text", label: "Text" },
	{ kind: "number", label: "Number" },
	{ kind: "date", label: "Date" },
	{ kind: "choice", label: "Choice" },
	{ kind: "status", label: "Status" },
	{ kind: "person", label: "Person" },
	{ kind: "checkbox", label: "Checkbox" },
	{ kind: "multi", label: "Multi-select" },
	{ kind: "url", label: "URL" },
	{ kind: "email", label: "Email" },
	{ kind: "phone", label: "Phone" },
	{ kind: "link", label: "Link" },
] as const
export const AddedKind = Schema.Literals(KINDS.map((each) => each.kind))
type AddedKind = typeof AddedKind.Type

/** A new status field's choices, one in each group but dropped. */
const STATUS_CHOICES: ReadonlyArray<Choice> = [
	{ name: "Not started", group: "todo" },
	{ name: "In progress", group: "doing" },
	{ name: "Done", group: "done" },
]

/** The longest name a field may have, as the board holds it. */
const FIELD_NAME_MAX = 100

/** Adding a column: its name, its kind, and a choice column's choices, separated by commas. */
export const AddingField = Schema.TaggedStruct("Adding", {
	name: Schema.String,
	kind: AddedKind,
	choices: Schema.String,
})
/** Renaming one: a name and nothing else to choose. */
export const RenamingField = Schema.TaggedStruct("Renaming", {
	field: Schema.String,
	was: Schema.String,
	name: Schema.String,
})
/** An open field form, as a dropped one's Undo carries it back: one string in the toast's detail. */
export const OpenForm = Schema.Union([AddingField, RenamingField])
export type OpenForm = typeof OpenForm.Type
const writeForm = Schema.encodeSync(Schema.fromJsonString(OpenForm))
export const readForm = Schema.decodeUnknownOption(Schema.fromJsonString(OpenForm))

/** A form as it is drawn: shut, or open. */
type ShownForm = OpenForm | { readonly _tag: "Shut" }

/** Whether letting the form go would lose something: a name, a kind or choices, or a new name. */
export const formChanged = (form: ShownForm) =>
	form._tag === "Adding"
		? form.name.trim() !== "" || form.kind !== "text" || form.choices.trim() !== ""
		: form._tag === "Renaming" && form.name !== form.was

export const renameField = (table: string, form: typeof RenamingField.Type) => ({
	table,
	field: form.field,
	change: { rename: form.name.trim(), was: form.was },
})

/** What a press of Undo on the toast of a dropped field form sends, by table. */
export const formUndoEvent = (table: string) => `table-field-form-dropped:${table}`

/** The toast of a dropped field form, by its id: the form opened again takes it away. */
export const FORM_DROPPED = "field-form:dropped"

/** The toast once a field form with something in it is let go, with Undo to open it again. */
export const formDroppedToast = (table: string, form: OpenForm) => ({
	id: FORM_DROPPED,
	title: form._tag === "Adding" ? "Dropped the new column." : "Dropped the column's new name.",
	action: { label: "Undo", event: formUndoEvent(table), detail: [writeForm(form)] },
})

const choicesOf = (text: string): ReadonlyArray<Choice> => [
	...new Map(
		text
			.split(",")
			.map((name) => name.trim())
			.filter((name) => name !== "")
			.map((name) => [name.toLowerCase(), { name }]),
	).values(),
]

/** The column an adding form asks for, as the board takes it. */
export const newFieldOf = (form: typeof AddingField.Type): Omit<NewField, "id"> => {
	const choices =
		form.kind === "status"
			? STATUS_CHOICES
			: form.kind === "choice" || form.kind === "multi"
				? choicesOf(form.choices)
				: []
	return {
		name: form.name.trim(),
		kind: form.kind,
		...(choices.length === 0 ? {} : { choices }),
	}
}

export const columnForm = <M>(
	h: Html.H<M>,
	{
		form,
		error,
		name,
		closed,
		submitted,
		typedName,
		pickedKind,
		pressedEnterOnKind,
		typedChoices,
	}: {
		readonly form: ShownForm
		/** why the board refused it: said in the form, which covers the line under it */
		readonly error: string | null
		/** its name field, for the caret as it opens */
		readonly name: Renderer.Ref<HTMLInputElement>
		readonly closed: M
		readonly submitted: M
		readonly typedName: (value: string) => M
		readonly pickedKind: (value: string) => M
		/** Enter on the kind: it sends nothing */
		readonly pressedEnterOnKind: M
		readonly typedChoices: (value: string) => M
	},
) =>
	Dialog(h, {
		key: "field",
		open: form._tag !== "Shut",
		onOpenChange: () => closed,
		title: form._tag === "Adding" ? "Add a column" : "Rename column",
		size: "sm",
		onSubmit: submitted,
		children: DialogBody(
			h,
			h.div.attrs(sx(styles.form)).children(
				h.label.attrs(sx(styles.label)).children(
					"Name",
					Input(h)
						.attrs({
							name: "field-name",
							"aria-label": "Column name",
							autocomplete: "off",
							required: "",
							// the longest name a field may have: the board refuses a longer one
							maxlength: String(FIELD_NAME_MAX),
						})
						.ref(name)
						// the field's own value, not its attribute: a browser stops reading the
						// attribute once the field has been typed in, and the form opened again
						// would show what was typed the last time
						.value(form._tag === "Shut" ? "" : form.name)
						.on("input", ({ value }) => typedName(value)),
				),
				form._tag === "Adding" &&
					h.label.attrs(sx(styles.label)).children(
						"Type",
						Select(h)
							.attrs({ name: "field-kind", "aria-label": "Type" })
							// the select's own value: a form opened again by Undo shows the kind it had
							.value(form.kind)
							.on("change", ({ value }) => pickedKind(value))
							// a browser may send the form on Enter in a select: here it sends nothing
							.on(
								"keydown",
								HtmlKeyboard.shortcuts([
									{
										key: "Enter",
										whileTyping: true,
										message: pressedEnterOnKind,
									},
									// the form's own, which this handler would otherwise keep from it
									{ key: "Enter", mod: true, whileTyping: true, message: submitted },
								]),
								{ preventDefault: true },
							)
							.children(
								KINDS.map((each) =>
									h.option
										.key(each.kind)
										.attrs({
											value: each.kind,
											selected: form.kind === each.kind ? "" : undefined,
										})
										.children(each.label),
								),
							),
					),
				form._tag === "Adding" &&
					(form.kind === "choice" || form.kind === "multi") &&
					h.label.attrs(sx(styles.label)).children(
						"Choices, separated by commas",
						Input(h)
							.attrs({
								name: "field-choices",
								"aria-label": "Choices",
								autocomplete: "off",
							})
							.value(form.choices)
							.on("input", ({ value }) => typedChoices(value)),
					),
				// a refusal of this form is said in it: the page's own line is behind the dialog
				error !== null && InlineNotice(h, { tone: "danger", text: error }),
			),
		),
		footer: [
			Button(h, { emphasis: "ghost" }).on("click", closed).children("Cancel"),
			Button(h, { tone: "primary", type: "submit" })
				// a column needs a name: the board refuses an empty one, and Enter in a form whose
				// submit is disabled sends nothing
				.attrs({ disabled: form._tag === "Shut" || form.name.trim() === "" ? "" : undefined })
				.children(form._tag === "Adding" ? "Add column" : "Rename"),
		],
	})
