import { moreReposRefused, reposOf } from "@kira/board/ProjectRepos"
import { repoName } from "@kira/board/Projects"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import { EditProject, ProjectGet, settledAs } from "./Kira.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { Textarea } from "./ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font } from "./ui/uicontext/components/tokens.stylex.ts"
import { stillOpen } from "./StillOpen.ts"

// The repositories a project's sessions work on beside its first, on the project's page: one text, a
// line each, so they are added, put in order and taken away in one place. It is a field of the
// project, so a change of it is a line of its history and is undone like any. Nothing is here for a
// project with no first repository.

const Writing = Schema.Union([
	Schema.TaggedStruct("Nothing", {}),
	Schema.TaggedStruct("Writing", {
		was: Schema.NullOr(Schema.String),
		text: Schema.String,
		saving: Schema.Boolean,
	}),
])
const NOTHING: typeof Writing.Type = { _tag: "Nothing" }

const ProjectReposMessage = UiSchema.TaggedEnum({
	ClickedEdit: {},
	ClickedCancel: {},
	Typed: { text: Schema.String },
	Submitted: {},
	Saved: { reason: Schema.NullOr(Schema.String) },
})

const styles = stylex.create({
	box: { display: "flex", flexDirection: "column", gap: 8, minWidth: 0 },
	head: { display: "flex", alignItems: "center", gap: 8, minHeight: 32 },
	label: { flexGrow: 1, fontSize: font.base, color: color.fg },
	note: { margin: 0, fontSize: font.base, color: color.muted, overflowWrap: "anywhere" },
	ends: { display: "flex", gap: 8 },
})

// the form takes the row's place and the row the form's: focus goes along
const Field = Html.ref("ProjectRepos.field", "textarea")
const Opener = Html.ref("ProjectRepos.opener", "button")

export const ProjectRepos = Html.component({
	name: "ProjectRepos",
	props: Schema.Struct({ project: Schema.String, archived: Schema.Boolean }),
	model: Schema.Struct({ writing: Writing, error: Schema.NullOr(Schema.String) }),
	message: ProjectReposMessage,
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
		const held = project?.more_repos ?? null
		const { writing } = $.model
		const closed = () =>
			$.evolve({ writing: NOTHING, error: null }).run(
				HtmlCommand.Focus.make({ ref: Opener }).pipe(Command.asNoop),
			)
		return ProjectReposMessage.match(message, {
			ClickedEdit: () =>
				$.evolve({
					writing: { _tag: "Writing", was: held, text: held ?? "", saving: false },
					error: null,
				}).run(HtmlCommand.Focus.make({ ref: Field }).pipe(Command.asNoop)),
			ClickedCancel: closed,
			Typed: ({ text }) =>
				writing._tag === "Nothing" ? $.model : $.evolve({ writing: { ...writing, text } }),
			Submitted: () => {
				if (writing._tag === "Nothing" || writing.saving) {
					return $.model
				}
				const refused = moreReposRefused(writing.text, project?.repo)
				return refused === null
					? $.evolve({ writing: { ...writing, saving: true }, error: null }).run(
							EditProject.make({
								id: $.props.project,
								field: "more_repos",
								was: writing.was,
								to: writing.text.trim() === "" ? null : writing.text.trim(),
							}).pipe(settledAs((reason) => ProjectReposMessage.Saved({ reason }))),
						)
					: $.evolve({ error: refused })
			},
			// refused, what was written stays to send again
			Saved: ({ reason }) =>
				reason === null || writing._tag === "Nothing"
					? closed()
					: $.evolve({ writing: { ...writing, saving: false }, error: reason }),
		})
	},
	view: (h, model) => {
		const project = Option.getOrNull(stillOpen(h.queries.detail))?.project ?? null
		if (project === null || project.repo === null) {
			return h.div
		}
		const { archived } = h.props
		const { writing } = model
		if (!archived && writing._tag === "Writing") {
			return h.form
				.key("form")
				.attrs(sx(styles.box))
				.on("submit", ProjectReposMessage.Submitted(), { preventDefault: true })
				.children(
					h.span.attrs(sx(styles.label)).children("Other repositories"),
					h.p
						.attrs(sx(styles.note))
						.children(
							"One address on each line, with the branch to start from after it if that isn't the default. New sessions get a copy of each, beside the project's own. In the cloud a private one needs a token for it saved on the agent service. On a machine each needs a folder there.",
						),
					Textarea(h)
						.ref(Field)
						.attrs({
							disabled: writing.saving ? "" : undefined,
							"aria-label": "Other repositories",
							placeholder: "https://github.com/owner/api\nhttps://github.com/owner/docs next",
							rows: "4",
							spellcheck: "false",
						})
						.value(writing.text)
						.on("input", ({ value }) => ProjectReposMessage.Typed({ text: value })),
					h.div
						.attrs(sx(styles.ends))
						.children(
							Button(h, { size: "sm", tone: "accent", type: "submit" })
								.disabled(writing.saving)
								.children("Save"),
							Button(h, { size: "sm", emphasis: "ghost" })
								.disabled(writing.saving)
								.on("click", ProjectReposMessage.ClickedCancel())
								.children("Cancel"),
						),
					model.error !== null && InlineNotice(h, { tone: "danger", text: model.error }),
				)
		}
		const others = reposOf(project).slice(1)
		return h.div
			.key("row")
			.attrs(sx(styles.box))
			.children(
				h.div.attrs(sx(styles.head)).children(
					h.span
						.attrs(sx(styles.label))
						.children(`Other repositories: ${others.length === 0 ? "none" : others.length}`),
					!archived &&
						Button(h, { size: "sm", emphasis: "ghost" })
							.ref(Opener)
							.attr("aria-label", `${others.length === 0 ? "Add" : "Edit"} other repositories`)
							.on("click", ProjectReposMessage.ClickedEdit())
							.children(others.length === 0 ? "Add" : "Edit"),
				),
				others.length > 0 &&
					h.p
						.attrs(sx(styles.note))
						.children(
							others
								.map(({ repo, base }) => repoName(repo) + (base === null ? "" : ` from ${base}`))
								.join(", "),
						),
			)
	},
})
