import {
	COPIES_MOST,
	copiesIn,
	copyRefused,
	CheckoutPaths,
	CopyFiles,
	folderRefused,
	FOLDERS_MOST,
	foldersOf,
	SCRIPT_MOST,
	SetupScript,
} from "@kira/board/SetupWords"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { ScriptReview, ScriptSource } from "@kira/board/MachineArranging"
import { ArrangeMachine } from "./MachineSetup.ts"
import { mineOf } from "./CodeStart.ts"
import { Command, UiSchema } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import { EditProject, GetMe, Machines, ProjectGet, settledAs } from "./Kira.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { Checkbox } from "./ui/uicontext/components/Checkbox.ts"
import { Textarea } from "./ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, family, font } from "./ui/uicontext/components/tokens.stylex.ts"
import { stillOpen } from "./StillOpen.ts"

// What a project runs on a person's machine, on the project's page: what makes a new worktree of its
// repository ready and puts it away, and what starts its app there. Each is a field
// of the project, so a change of one is a line of its history and is undone like any. Where nothing is
// set it is a small button.

const Field = Schema.Literals([
	"setup_script",
	"copy_files",
	"checkout_paths",
	"archive_script",
	"run_script",
])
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
	checkout_paths: {
		label: "Folders to check out",
		hint: "apps/web\npackages/ui",
		about:
			"For a large repository: one folder on each line. A new session has these, and the files directly in the folders above them. With none set it has everything. Sessions in the cloud always check out everything.",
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
	Schema.TaggedStruct("Writing", {
		field: Field,
		was: Schema.NullOr(Schema.String),
		text: Schema.String,
		saving: Schema.Boolean,
	}),
])
type Writing = typeof Writing.Type
const NOTHING: Writing = { _tag: "Nothing" }

const Preview = Schema.Struct({ machine: Schema.String, review: ScriptReview })
const ProjectSetupMessage = UiSchema.TaggedEnum({
	Inspect: { machine: Schema.String },
	Apply: {},
	Dismiss: {},
	Imported: { error: Schema.NullOr(Schema.String) },
	Inspected: { machine: Schema.String, source: ScriptSource },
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
	start: { alignSelf: "flex-start" },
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
const isFolders = Schema.is(CheckoutPaths)

/** Why what is written can't be kept, if it can't. Nothing written is none, which can. */
const wrongWith = (field: Field, text: string): string | null => {
	if (text.trim() === "") {
		return null
	}
	if (field === "checkout_paths") {
		const refused = foldersOf(text).flatMap((folder) => folderRefused(folder) ?? [])
		return refused[0] ?? (isFolders(text) ? null : `Name ${FOLDERS_MOST} folders at most.`)
	}
	if (field !== "copy_files") {
		return isScript(text) ? null : `A script has ${SCRIPT_MOST} characters at most.`
	}
	const refused = copiesIn(text).flatMap((name) => copyRefused(name) ?? [])
	return refused[0] ?? (isCopies(text) ? null : `Name ${COPIES_MOST} files or patterns at most.`)
}

// a form takes its button's place and the button the form's: focus goes along
const Script = Html.ref("ProjectSetup.script", "textarea")
const OPENERS = {
	setup_script: Html.ref("ProjectSetup.setup_script", "button"),
	copy_files: Html.ref("ProjectSetup.copy_files", "button"),
	checkout_paths: Html.ref("ProjectSetup.checkout_paths", "button"),
	archive_script: Html.ref("ProjectSetup.archive_script", "button"),
	run_script: Html.ref("ProjectSetup.run_script", "button"),
}

export const ProjectSetup = Html.component({
	name: "ProjectSetup",
	props: Schema.Struct({ project: Schema.String, archived: Schema.Boolean }),
	model: Schema.Struct({
		preview: Schema.NullOr(Preview),
		busy: Schema.Boolean,
		writing: Writing,
		error: Schema.NullOr(Schema.String),
	}),
	message: ProjectSetupMessage,
	queries: {
		me: { query: GetMe, args: () => ({}) },
		machines: { query: Machines, args: () => ({}) },
		detail: { query: ProjectGet, args: ({ props }) => ({ id: props.project }) },
	},
	// a request that was out is not asked again by Back or a reload: nothing is on its way
	restore: (model) => ({
		...model,
		preview: null,
		busy: false,
		writing: model.writing._tag === "Writing" ? { ...model.writing, saving: false } : model.writing,
	}),
}).make({
	init: () => ({ preview: null, busy: false, writing: NOTHING, error: null }),
	update: ($, message) => {
		const project = Option.getOrNull(stillOpen($.queries.detail))?.project
		const { writing } = $.model
		const set = (field: Field, to: string | null) =>
			EditProject.make({
				id: $.props.project,
				field,
				was: writing._tag === "Writing" ? writing.was : (project?.[field] ?? null),
				to,
			}).pipe(settledAs((reason) => ProjectSetupMessage.Saved({ reason })))
		const send = (machine: string, confirm?: ScriptReview) =>
			$.evolve({ busy: true, error: null }).run(
				ArrangeMachine.make({
					id: machine,
					change: { _tag: "Defaults", project: $.props.project, ...(confirm ? { confirm } : {}) },
				}).pipe(
					Command.match({
						onFailure: (error) => ProjectSetupMessage.Imported({ error }),
						onSuccess: (reply) =>
							reply._tag !== "Defaults" || !reply.source
								? ProjectSetupMessage.Imported({ error: "Could not read the repository scripts." })
								: confirm
									? ProjectSetupMessage.Imported({ error: null })
									: ProjectSetupMessage.Inspected({ machine, source: reply.source }),
					}),
				),
			)
		const closed = (error: string | null) => {
			const done = $.evolve({ writing: NOTHING, error })
			return writing._tag === "Nothing"
				? done
				: done.run(HtmlCommand.Focus.make({ ref: OPENERS[writing.field] }).pipe(Command.asNoop))
		}
		return ProjectSetupMessage.match(message, {
			Inspect: ({ machine }) => send(machine),
			Apply: () =>
				$.model.preview ? send($.model.preview.machine, $.model.preview.review) : $.model,
			Dismiss: () => $.evolve({ preview: null, error: null }),
			Imported: ({ error }) => $.evolve({ preview: null, busy: false, error }),
			Inspected: ({ machine, source }) =>
				$.evolve({
					busy: false,
					preview: {
						machine,
						review: {
							source,
							before: {
								setup_script: project?.setup_script ?? null,
								archive_script: project?.archive_script ?? null,
								run_script: project?.run_script ?? null,
							},
						},
					},
				}),
			ClickedEdit: ({ field }) =>
				$.evolve({
					writing: {
						_tag: "Writing",
						field,
						was: project?.[field] ?? null,
						text: project?.[field] ?? "",
						saving: false,
					},
					error: null,
				}).run(HtmlCommand.Focus.make({ ref: Script }).pipe(Command.asNoop)),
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
			ClickedCancel: () => closed(null),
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
		const held = (field: Field) => detail.project[field] ?? null
		const wrong =
			model.error === null ? null : InlineNotice(h, { tone: "danger", text: model.error })
		const isShown = (...fields: ReadonlyArray<Field>) =>
			fields.some(
				(field) => held(field) !== null || (writing._tag === "Writing" && writing.field === field),
			)
		const isSetUp =
			isShown("setup_script", "copy_files", "checkout_paths", "archive_script") ||
			detail.project.delete_branch === true
		const isRun = isShown("run_script")
		const adds = (field: Field, words: string) =>
			Button(h, { size: "sm", emphasis: "ghost" })
				.key(`add:${field}`)
				.ref(OPENERS[field])
				.disabled(writing._tag === "Writing")
				.on("click", ProjectSetupMessage.ClickedEdit({ field }))
				.children(words)
		const row = (field: Field) => {
			const { label, hint, about } = FIELDS[field]
			const stored = held(field)
			if (!archived && writing._tag === "Writing" && writing.field === field) {
				return h.form
					.key(`form:${field}`)
					.attrs(sx(styles.form))
					.on("submit", ProjectSetupMessage.Submitted(), { preventDefault: true })
					.children(
						h.span.attrs(sx(styles.label)).children(label),
						h.p.attrs(sx(styles.note)).children(about),
						Textarea(h)
							.ref(Script)
							.attrs({
								disabled: writing.saving ? "" : undefined,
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
									.disabled(writing.saving)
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
								.ref(OPENERS[field])
								.disabled(writing._tag === "Writing")
								.attr("aria-label", `${stored === null ? "Add" : "Edit"} ${label.toLowerCase()}`)
								.on("click", ProjectSetupMessage.ClickedEdit({ field }))
								.children(stored === null ? "Add" : "Edit"),
						!archived &&
							stored !== null &&
							Button(h, { size: "sm", emphasis: "ghost" })
								.disabled(writing._tag === "Writing")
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
		const review = model.preview?.review
		const changes = (["setup_script", "archive_script", "run_script"] as const).filter(
			(field) =>
				review &&
				review.source.scripts[field] !== undefined &&
				review.source.scripts[field] !== review.before[field],
		)
		return h.div.attrs(sx(styles.root)).children(
			!archived &&
				(review
					? h.section.attrs(sx(styles.box)).children(
							h.h2.attrs(sx(styles.title)).children("Review repository scripts"),
							h.pre
								.attrs(sx(styles.text))
								.children(review.source.folder + "/.kira/worktree.json\n" + review.source.revision),
							changes.map((field) =>
								h.div
									.key(field)
									.attrs(sx(styles.row))
									.children(
										h.h3.attrs(sx(styles.title)).children(FIELDS[field].label),
										h.span.children("Current"),
										h.pre.attrs(sx(styles.text)).children(review.before[field] ?? "None"),
										h.span.children("Proposed"),
										h.pre.attrs(sx(styles.text)).children(review.source.scripts[field] ?? ""),
									),
							),
							h.p
								.attrs(sx(styles.note))
								.children(
									changes.length === 0
										? "These scripts already match."
										: "Nothing runs during import. Each machine owner must approve changed scripts before use.",
								),
							h.div
								.attrs(sx(styles.ends))
								.children(
									changes.length > 0 &&
										Button(h, { size: "sm", tone: "accent" })
											.disabled(model.busy)
											.on("click", ProjectSetupMessage.Apply())
											.children("Apply scripts"),
									Button(h, { size: "sm", emphasis: "ghost" })
										.disabled(model.busy)
										.on("click", ProjectSetupMessage.Dismiss())
										.children("Cancel import"),
								),
						)
					: writing._tag === "Nothing" &&
						mineOf(h.queries)
							.filter((machine) => machine.online)
							.map((machine) =>
								Button(h, { size: "sm", emphasis: "ghost", style: styles.start })
									.key(machine.id)
									.disabled(model.busy)
									.on("click", ProjectSetupMessage.Inspect({ machine: machine.id }))
									.children("Review repository scripts on " + machine.name),
							)),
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
						row("checkout_paths"),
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
								"Run, in a coding session on a person's own machine, starts it there and shows what it writes. The machine's owner reads the script and says yes there first, and again when it changes.",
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
				!(isSetUp && isRun) &&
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
