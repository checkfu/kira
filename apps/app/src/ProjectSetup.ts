import {
	COPIES_MOST,
	copiesIn,
	copyRefused,
	CopyFiles,
	SCRIPT_MOST,
	SetupScript,
} from "@kira/board/SetupWords"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { EditProject, ProjectGet, settledAs } from "./Kira.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { Checkbox } from "./ui/uicontext/components/Checkbox.ts"
import { Textarea } from "./ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, family, font } from "./ui/uicontext/components/tokens.stylex.ts"

// What a project runs on a person's machine, on the project's page: what makes a new worktree of its
// repository ready and puts it away, and what starts its app there. Each is a field
// of the project, so a change of one is a line of its history and is undone like any. Where nothing is
// set it is a small button.

const Field = Schema.Literals(["setup_script", "copy_files", "archive_script", "run_script"])
type Field = typeof Field.Type

const FIELDS = {
	setup_script: {
		label: "Setup script",
		hint: "bun install",
		about: "Shell commands, run in a new folder before the agent starts.",
	},
	copy_files: {
		label: "Files to copy",
		hint: ".env\nconfig/*.json",
		about:
			"Files git ignores, one name or pattern on each line. With none set, the .env files are copied. A .worktreeinclude file in the repository goes before these.",
	},
	archive_script: {
		label: "Archive script",
		hint: "docker compose down",
		about:
			"Shell commands, run in a session's folder when the session is archived, before its work is saved and the folder is removed. It has two minutes.",
	},
	run_script: {
		label: "Run script",
		hint: "bun dev --port $KIRA_PORT",
		about:
			"Shell commands that start the app from where a session works. Each session gets ten free ports, the first as KIRA_PORT. Use it, and several sessions can run at once.",
	},
} as const satisfies Readonly<
	Record<Field, { readonly label: string; readonly hint: string; readonly about: string }>
>

const Writing = Schema.Union([
	Schema.TaggedStruct("Nothing", {}),
	Schema.TaggedStruct("Writing", { field: Field, text: Schema.String, saving: Schema.Boolean }),
])
type Writing = typeof Writing.Type
const NOTHING: Writing = { _tag: "Nothing" }

const ProjectSetupMessage = UiSchema.TaggedEnum({
	ClickedEdit: { field: Field },
	ClickedRemove: { field: Field },
	ToggledBranch: { on: Schema.Boolean },
	ClickedCancel: {},
	ToggledAlone: { on: Schema.Boolean },
	Typed: { text: Schema.String },
	Submitted: {},
	Saved: { reason: Schema.NullOr(Schema.String) },
	SavedChoice: { reason: Schema.NullOr(Schema.String) },
})

const styles = stylex.create({
	root: { display: "flex", flexDirection: "column", gap: 10, minWidth: 0 },
	adds: { display: "flex", flexWrap: "wrap", gap: 8 },
	box: {
		display: "flex",
		flexDirection: "column",
		gap: 10,
		padding: 16,
		borderRadius: 10,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
	},
	title: { margin: 0, fontSize: font.base, fontWeight: 500, color: color.fg },
	note: { margin: 0, fontSize: font.base, color: color.muted },
	row: { display: "flex", flexDirection: "column", gap: 6, minWidth: 0 },
	head: { display: "flex", alignItems: "center", gap: 8, minHeight: 32 },
	label: { flexGrow: 1, fontSize: font.base, color: color.fg },
	text: {
		margin: 0,
		maxBlockSize: 200,
		overflow: "auto",
		fontFamily: family.mono,
		fontSize: font.sm,
		color: color.muted,
		whiteSpace: "pre-wrap",
		overflowWrap: "anywhere",
	},
	form: { display: "flex", flexDirection: "column", gap: 8 },
	ends: { display: "flex", gap: 8 },
})

const isScript = Schema.is(SetupScript)
const isCopies = Schema.is(CopyFiles)

/** Why what is written can't be kept, if it can't. Nothing written is none, which can. */
const wrongWith = (field: Field, text: string): string | null => {
	if (text.trim() === "") {
		return null
	}
	if (field !== "copy_files") {
		return isScript(text) ? null : `A script has ${SCRIPT_MOST} characters at most.`
	}
	const refused = copiesIn(text).flatMap((name) => copyRefused(name) ?? [])
	return refused[0] ?? (isCopies(text) ? null : `Name ${COPIES_MOST} files or patterns at most.`)
}

export const ProjectSetup = Html.component({
	name: "ProjectSetup",
	props: Schema.Struct({ project: Schema.String, archived: Schema.Boolean }),
	model: Schema.Struct({ writing: Writing, error: Schema.NullOr(Schema.String) }),
	message: ProjectSetupMessage,
	queries: { detail: { query: ProjectGet, args: ({ props }) => ({ id: props.project }) } },
	// a request that was out is not asked again by Back or a reload: nothing is on its way
	restore: (model) => ({
		...model,
		writing: model.writing._tag === "Writing" ? { ...model.writing, saving: false } : model.writing,
	}),
}).make({
	init: () => ({ writing: NOTHING, error: null }),
	update: ($, message) => {
		const project = Option.getOrNull(AsyncResult.value($.queries.detail))?.project
		const { writing } = $.model
		const set = (field: Field, to: string | null) =>
			EditProject.make({ id: $.props.project, field, was: project?.[field] ?? null, to }).pipe(
				settledAs((reason) => ProjectSetupMessage.Saved({ reason })),
			)
		return ProjectSetupMessage.match(message, {
			ClickedEdit: ({ field }) =>
				$.evolve({
					writing: { _tag: "Writing", field, text: project?.[field] ?? "", saving: false },
					error: null,
				}),
			ClickedRemove: ({ field }) => $.evolve({ error: null }).run(set(field, null)),
			ToggledBranch: ({ on }) =>
				$.evolve({ error: null }).run(
					EditProject.make({
						id: $.props.project,
						field: "delete_branch",
						was: project?.delete_branch === true,
						to: on,
					}).pipe(settledAs((reason) => ProjectSetupMessage.SavedChoice({ reason }))),
				),
			ClickedCancel: () => $.evolve({ writing: NOTHING, error: null }),
			// what is being written beside it stays
			ToggledAlone: ({ on }) =>
				$.evolve({ error: null }).run(
					EditProject.make({
						id: $.props.project,
						field: "run_alone",
						was: project?.run_alone ?? null,
						to: on ? "yes" : null,
					}).pipe(settledAs((reason) => ProjectSetupMessage.SavedChoice({ reason }))),
				),
			SavedChoice: ({ reason }) => $.evolve({ error: reason }),
			Typed: ({ text }) =>
				writing._tag === "Nothing" ? $.model : $.evolve({ writing: { ...writing, text } }),
			Submitted: () => {
				if (writing._tag === "Nothing" || writing.saving) {
					return $.model
				}
				const wrong = wrongWith(writing.field, writing.text)
				return wrong === null
					? $.evolve({ writing: { ...writing, saving: true }, error: null }).run(
							set(writing.field, writing.text.trim() === "" ? null : writing.text),
						)
					: $.evolve({ error: wrong })
			},
			// refused, what was written stays to send again
			Saved: ({ reason }) =>
				reason === null || writing._tag === "Nothing"
					? $.evolve({ writing: NOTHING, error: reason })
					: $.evolve({ writing: { ...writing, saving: false }, error: reason }),
		})
	},
	view: (h, model) => {
		const detail = Option.getOrNull(AsyncResult.value(h.queries.detail))
		if (detail === null) {
			return h.div
		}
		const { archived } = h.props
		const { writing } = model
		const held = (field: Field) => detail.project[field] ?? null
		const wrong =
			model.error === null ? null : InlineNotice(h, { tone: "danger", text: model.error })
		const isShown = (...fields: ReadonlyArray<Field>) =>
			fields.some(
				(field) => held(field) !== null || (writing._tag === "Writing" && writing.field === field),
			)
		const isSetUp =
			isShown("setup_script", "copy_files", "archive_script") ||
			detail.project.delete_branch === true
		const isRun = isShown("run_script")
		const adds = (field: Field, words: string) =>
			Button(h, { size: "sm", emphasis: "ghost" })
				.key(`add:${field}`)
				.on("click", ProjectSetupMessage.ClickedEdit({ field }))
				.children(words)
		const row = (field: Field) => {
			const { label, hint, about } = FIELDS[field]
			const stored = held(field)
			if (writing._tag === "Writing" && writing.field === field) {
				return h.form
					.key(`form:${field}`)
					.attrs(sx(styles.form))
					.on("submit", ProjectSetupMessage.Submitted(), { preventDefault: true })
					.children(
						h.span.attrs(sx(styles.label)).children(label),
						h.p.attrs(sx(styles.note)).children(about),
						Textarea(h)
							.attrs({
								"aria-label": label,
								placeholder: hint,
								rows: "6",
								spellcheck: "false",
							})
							.value(writing.text)
							.on("input", ({ value }) => ProjectSetupMessage.Typed({ text: value })),
						h.div
							.attrs(sx(styles.ends))
							.children(
								Button(h, { size: "sm", tone: "accent", type: "submit" })
									.disabled(writing.saving)
									.children("Save"),
								Button(h, { size: "sm", emphasis: "ghost" })
									.on("click", ProjectSetupMessage.ClickedCancel())
									.children("Cancel"),
							),
					)
			}
			return h.div
				.key(field)
				.attrs(sx(styles.row))
				.children(
					h.div.attrs(sx(styles.head)).children(
						h.span.attrs(sx(styles.label)).children(stored === null ? `${label}: none` : label),
						!archived &&
							Button(h, { size: "sm", emphasis: "ghost" })
								.attr("aria-label", `${stored === null ? "Add" : "Edit"} ${label.toLowerCase()}`)
								.on("click", ProjectSetupMessage.ClickedEdit({ field }))
								.children(stored === null ? "Add" : "Edit"),
						!archived &&
							stored !== null &&
							Button(h, { size: "sm", emphasis: "ghost" })
								.attr("aria-label", `Remove ${label.toLowerCase()}`)
								.on("click", ProjectSetupMessage.ClickedRemove({ field }))
								.children("Remove"),
					),
					stored !== null &&
						h.pre
							.attrs({ "aria-label": label, tabindex: "0", ...sx(styles.text) })
							.children(stored),
				)
		}
		return h.div.attrs(sx(styles.root)).children(
			isSetUp &&
				h.section
					.key("setup")
					.attrs({ "aria-labelledby": "setup-heading", ...sx(styles.box) })
					.children(
						h.h2.attrs({ id: "setup-heading", ...sx(styles.title) }).children("Session folders"),
						h.p
							.attrs(sx(styles.note))
							.children(
								"For coding sessions on a person's own machine. Its owner reads a script and the files to copy, and says yes there before any of it is used, and again when it changes.",
							),
						row("setup_script"),
						row("copy_files"),
						row("archive_script"),
						Checkbox(h, {
							key: "delete-branch",
							checked: detail.project.delete_branch === true,
							disabled: archived,
							label: "Delete a session's branch when it is archived, if all of it is on the remote",
							onToggle: (on) => ProjectSetupMessage.ToggledBranch({ on }),
						}),
					),
			isRun &&
				h.section
					.key("run")
					.attrs({ "aria-labelledby": "run-heading", ...sx(styles.box) })
					.children(
						h.h2.attrs({ id: "run-heading", ...sx(styles.title) }).children("Run the app"),
						h.p
							.attrs(sx(styles.note))
							.children(
								"For the Run button of coding sessions on a person's own machine. Its owner reads the script and says yes there first, and again when it changes.",
							),
						row("run_script"),
						held("run_script") !== null &&
							Checkbox(h, {
								key: "alone",
								label: "Only one run at a time",
								checked: detail.project.run_alone === "yes",
								disabled: archived,
								onToggle: (on) => ProjectSetupMessage.ToggledAlone({ on }),
							}),
					),
			!archived &&
				(!isSetUp || !isRun) &&
				h.div
					.key("adds")
					.attrs(sx(styles.adds))
					.children(
						!isSetUp && adds("setup_script", "Set up session folders"),
						!isRun && adds("run_script", "Add a run script"),
					),
			wrong,
		)
	},
})
