import { isRefName } from "@kira/board/SessionBase"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import { EditProject, ProjectGet, settledAs } from "./Kira.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { Input } from "./ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font } from "./ui/uicontext/components/tokens.stylex.ts"
import { stillOpen } from "./StillOpen.ts"

// The branch a project's new sessions start from, on the project's page. None is the repository's
// default branch. A session started from another branch or a pull request says so itself. It is a
// field of the project, so a change of it is a line of its history and is undone like any.

const Writing = Schema.Union([
	Schema.TaggedStruct("Nothing", {}),
	Schema.TaggedStruct("Writing", {
		was: Schema.NullOr(Schema.String),
		text: Schema.String,
		saving: Schema.Boolean,
	}),
])
const NOTHING: typeof Writing.Type = { _tag: "Nothing" }

const ProjectBaseMessage = UiSchema.TaggedEnum({
	ClickedEdit: {},
	ClickedRemove: {},
	ClickedCancel: {},
	Typed: { text: Schema.String },
	Submitted: {},
	Saved: { reason: Schema.NullOr(Schema.String) },
})

const styles = stylex.create({
	box: { display: "flex", flexDirection: "column", gap: 8, minWidth: 0 },
	head: { display: "flex", alignItems: "center", gap: 8, minHeight: 32 },
	label: { flexGrow: 1, fontSize: font.base, color: color.fg },
	note: { margin: 0, fontSize: font.base, color: color.muted },
	form: { display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" },
})

// the form takes the row's place and the row the form's: focus goes along
const Field = Html.ref("ProjectBase.field", "input")
const Opener = Html.ref("ProjectBase.opener", "button")

export const ProjectBase = Html.component({
	name: "ProjectBase",
	props: Schema.Struct({ project: Schema.String, archived: Schema.Boolean }),
	model: Schema.Struct({ writing: Writing, error: Schema.NullOr(Schema.String) }),
	message: ProjectBaseMessage,
	queries: { detail: { query: ProjectGet, args: ({ props }) => ({ id: props.project }) } },
	// a request that was out is not asked again by Back or a reload: nothing is on its way
	restore: (model) => ({
		...model,
		writing: model.writing._tag === "Writing" ? { ...model.writing, saving: false } : model.writing,
	}),
}).make({
	init: () => ({ writing: NOTHING, error: null }),
	update: ($, message) => {
		const project = Option.getOrNull(stillOpen($.queries.detail))?.project
		const { writing } = $.model
		const set = (to: string | null) =>
			EditProject.make({
				id: $.props.project,
				field: "base_branch",
				was: writing._tag === "Writing" ? writing.was : (project?.base_branch ?? null),
				to,
			}).pipe(settledAs((reason) => ProjectBaseMessage.Saved({ reason })))
		const closed = (error: string | null) =>
			$.evolve({ writing: NOTHING, error }).run(
				HtmlCommand.Focus.make({ ref: Opener }).pipe(Command.asNoop),
			)
		return ProjectBaseMessage.match(message, {
			ClickedEdit: () =>
				$.evolve({
					writing: {
						_tag: "Writing",
						was: project?.base_branch ?? null,
						text: project?.base_branch ?? "",
						saving: false,
					},
					error: null,
				}).run(HtmlCommand.Focus.make({ ref: Field }).pipe(Command.asNoop)),
			ClickedRemove: () => $.evolve({ error: null }).run(set(null)),
			ClickedCancel: () => closed(null),
			Typed: ({ text }) =>
				writing._tag === "Nothing" ? $.model : $.evolve({ writing: { ...writing, text } }),
			Submitted: () => {
				if (writing._tag === "Nothing" || writing.saving) {
					return $.model
				}
				const name = writing.text.trim()
				return name === "" || isRefName(name)
					? $.evolve({ writing: { ...writing, saving: true }, error: null }).run(
							set(name === "" ? null : name),
						)
					: $.evolve({ error: `"${name}" is not a branch name.` })
			},
			// refused, what was written stays to send again
			Saved: ({ reason }) =>
				reason === null || writing._tag === "Nothing"
					? closed(reason)
					: $.evolve({ writing: { ...writing, saving: false }, error: reason }),
		})
	},
	view: (h, model) => {
		const detail = Option.getOrNull(stillOpen(h.queries.detail))
		if (detail === null) {
			return h.div
		}
		const { archived } = h.props
		const { writing } = model
		const held = detail.project.base_branch ?? null
		const wrong =
			model.error === null ? null : InlineNotice(h, { tone: "danger", text: model.error })
		if (!archived && writing._tag === "Writing") {
			return h.form
				.key("form")
				.attrs(sx(styles.box))
				.on("submit", ProjectBaseMessage.Submitted(), { preventDefault: true })
				.children(
					h.span.attrs(sx(styles.label)).children("Base branch"),
					h.p
						.attrs(sx(styles.note))
						.children(
							"New sessions start from it. Leave it empty for the repository's default branch.",
						),
					h.div.attrs(sx(styles.form)).children(
						Input(h)
							.ref(Field)
							.attrs({
								disabled: writing.saving ? "" : undefined,
								"aria-label": "Base branch",
								placeholder: "main",
								autocomplete: "off",
								spellcheck: "false",
							})
							.value(writing.text)
							.on("input", ({ value }) => ProjectBaseMessage.Typed({ text: value })),
						Button(h, { size: "sm", tone: "accent", type: "submit" })
							.disabled(writing.saving)
							.children("Save"),
						Button(h, { size: "sm", emphasis: "ghost" })
							.disabled(writing.saving)
							.on("click", ProjectBaseMessage.ClickedCancel())
							.children("Cancel"),
					),
					wrong,
				)
		}
		return h.div
			.key("row")
			.attrs(sx(styles.box))
			.children(
				h.div.attrs(sx(styles.head)).children(
					h.span
						.attrs(sx(styles.label))
						.children(`Base branch: ${held ?? "the repository's default"}`),
					!archived &&
						Button(h, { size: "sm", emphasis: "ghost" })
							.ref(Opener)
							.attr("aria-label", held === null ? "Set base branch" : "Edit base branch")
							.on("click", ProjectBaseMessage.ClickedEdit())
							.children(held === null ? "Set" : "Edit"),
					!archived &&
						held !== null &&
						Button(h, { size: "sm", emphasis: "ghost" })
							.attr("aria-label", "Remove base branch")
							.on("click", ProjectBaseMessage.ClickedRemove())
							.children("Remove"),
				),
				wrong,
			)
	},
})
