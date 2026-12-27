import {
	PROMPT_NAME_MOST,
	PROMPT_TEXT_MOST,
	PROMPTS_MOST,
	promptsHeld,
	promptsText,
	SavedPrompt,
} from "@kira/board/SavedPrompts"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { EditProject, ProjectGet, settledAs } from "./Kira.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { Input, Textarea } from "./ui/uicontext/components/FormControls.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, font } from "./ui/uicontext/components/tokens.stylex.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { stillOpen } from "./StillOpen.ts"

// A project's saved prompts, on its page: each a name and the words it puts in a coding session's
// message when "/" finds it there. With none it is one small button. They are all one field of the
// project, so adding, changing or removing one is a line of its history, and is undone like any.

/** What is being written: nothing, a new prompt, or one as it was when opened. */
const Writing = Schema.Union([
	Schema.TaggedStruct("Nothing", {}),
	Schema.TaggedStruct("Writing", {
		/** the one being changed; null for a new one */
		over: Schema.NullOr(SavedPrompt),
		name: Schema.String,
		text: Schema.String,
		saving: Schema.Boolean,
	}),
])
type Writing = typeof Writing.Type
const NOTHING: Writing = { _tag: "Nothing" }

const PromptsMessage = UiSchema.TaggedEnum({
	ClickedNew: {},
	ClickedEdit: { name: Schema.String },
	ClickedRemove: { name: Schema.String },
	ClickedCancel: {},
	TypedName: { name: Schema.String },
	TypedText: { text: Schema.String },
	Submitted: {},
	Saved: { reason: Schema.NullOr(Schema.String) },
	Removed: { reason: Schema.NullOr(Schema.String) },
})

const isPrompt = Schema.is(SavedPrompt)

const styles = stylex.create({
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
	list: {
		display: "flex",
		flexDirection: "column",
		gap: 6,
		margin: 0,
		padding: 0,
		listStyle: "none",
	},
	row: { display: "flex", alignItems: "center", gap: 8, minHeight: 32 },
	name: { flexShrink: 0, maxWidth: "40%", overflowWrap: "anywhere", fontSize: font.base },
	text: {
		flexGrow: 1,
		minWidth: 0,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
		fontSize: font.base,
		color: color.muted,
	},
	form: { display: "flex", flexDirection: "column", gap: 8 },
	ends: { display: "flex", gap: 8 },
	note: { margin: 0, fontSize: font.base, color: color.muted },
})

/** Why what is written can't be kept, if it can't. */
const wrongWith = (
	writing: { readonly name: string; readonly text: string },
	others: ReadonlyArray<SavedPrompt>,
): string | null => {
	const name = writing.name.trim()
	if (!isPrompt({ name, text: writing.text }) || writing.text.trim() === "") {
		return `A saved prompt needs a name of 1 to ${PROMPT_NAME_MOST} characters and 1 to ${PROMPT_TEXT_MOST} characters of text.`
	}
	if (others.some((other) => other.name.toLowerCase() === name.toLowerCase())) {
		return "There's already a saved prompt of that name."
	}
	return others.length >= PROMPTS_MOST ? `A project keeps ${PROMPTS_MOST} prompts at most.` : null
}

export const ProjectPrompts = Html.component({
	name: "ProjectPrompts",
	props: Schema.Struct({ project: Schema.String, archived: Schema.Boolean }),
	model: Schema.Struct({ writing: Writing, error: Schema.NullOr(Schema.String) }),
	message: PromptsMessage,
	// a request that was out is not asked again by Back or a reload: nothing is on its way
	restore: (model) => ({
		...model,
		writing: model.writing._tag === "Writing" ? { ...model.writing, saving: false } : model.writing,
	}),
	queries: { detail: { query: ProjectGet, args: ({ props }) => ({ id: props.project }) } },
}).make({
	init: () => ({ writing: NOTHING, error: null }),
	update: ($, message) => {
		const was = Option.getOrNull(stillOpen($.queries.detail))?.project.prompts ?? null
		const held = promptsHeld(was)
		const prompts = held._tag === "Held" ? held.prompts : []
		const { writing } = $.model
		const set = (to: ReadonlyArray<SavedPrompt>) =>
			EditProject.make({ id: $.props.project, field: "prompts", was, to: promptsText(to) })
		return PromptsMessage.match(message, {
			ClickedNew: () =>
				$.evolve({
					writing: { _tag: "Writing", over: null, name: "", text: "", saving: false },
					error: null,
				}),
			ClickedEdit: ({ name }) => {
				const prompt = prompts.find((each) => each.name === name)
				return prompt === undefined
					? $.model
					: $.evolve({
							writing: { _tag: "Writing", over: prompt, ...prompt, saving: false },
							error: null,
						})
			},
			ClickedRemove: ({ name }) =>
				held._tag === "Unreadable"
					? $.model
					: $.evolve({ error: null }).run(
							set(prompts.filter((each) => each.name !== name)).pipe(
								settledAs((reason) => PromptsMessage.Removed({ reason })),
							),
						),
			ClickedCancel: () => $.evolve({ writing: NOTHING, error: null }),
			TypedName: ({ name }) =>
				writing._tag === "Nothing" ? $.model : $.evolve({ writing: { ...writing, name } }),
			TypedText: ({ text }) =>
				writing._tag === "Nothing" ? $.model : $.evolve({ writing: { ...writing, text } }),
			Submitted: () => {
				if (writing._tag === "Nothing" || writing.saving || held._tag === "Unreadable") {
					return $.model
				}
				const { over } = writing
				if (
					over !== null &&
					!prompts.some((each) => each.name === over.name && each.text === over.text)
				) {
					return $.evolve({
						error:
							"This saved prompt changed or was removed. Copy your edits before canceling and reopening the form.",
					})
				}
				const others = prompts.filter((each) => each.name !== over?.name)
				const wrong = wrongWith(writing, others)
				return wrong === null
					? $.evolve({ writing: { ...writing, saving: true }, error: null }).run(
							set([...others, { name: writing.name.trim(), text: writing.text }]).pipe(
								settledAs((reason) => PromptsMessage.Saved({ reason })),
							),
						)
					: $.evolve({ error: wrong })
			},
			// refused, what was written stays to send again
			Saved: ({ reason }) =>
				reason === null || writing._tag === "Nothing"
					? $.evolve({ writing: NOTHING, error: reason })
					: $.evolve({ writing: { ...writing, saving: false }, error: reason }),
			Removed: ({ reason }) => $.evolve({ error: reason }),
		})
	},
	view: (h, model) => {
		const detail = Option.getOrNull(stillOpen(h.queries.detail))
		if (detail === null) {
			return h.div
		}
		const { archived } = h.props
		const held = promptsHeld(detail.project.prompts)
		const prompts = held._tag === "Held" ? held.prompts : []
		const { writing } = model
		const add =
			!archived && held._tag === "Held" && writing._tag === "Nothing"
				? Button(h, { size: "sm", emphasis: "ghost" })
						.on("click", PromptsMessage.ClickedNew())
						.children("New saved prompt")
				: null
		const wrong =
			model.error === null ? null : InlineNotice(h, { tone: "danger", text: model.error })
		// nothing on it yet: a small control, as its docs and links have
		if (held._tag === "Held" && prompts.length === 0 && writing._tag === "Nothing") {
			return h.div.children(add, wrong)
		}
		return h.section.attrs({ "aria-labelledby": "prompts-heading", ...sx(styles.box) }).children(
			h.h2.attrs({ id: "prompts-heading", ...sx(styles.title) }).children("Saved prompts"),
			h.p
				.attrs(sx(styles.note))
				.children(
					held._tag === "Unreadable"
						? "The saved prompts couldn't be read, so they are kept as they are and can't be changed here."
						: "Type / at the start of a message to a coding session of this project to use one.",
				),
			prompts.length > 0 &&
				h.ul.attrs({ "aria-label": "Saved prompts", ...sx(styles.list) }).children(
					prompts.map((prompt) =>
						h.li
							.key(prompt.name)
							.attrs({ "aria-label": prompt.name, ...sx(styles.row) })
							.children(
								h.span.attrs(sx(styles.name)).children(prompt.name),
								h.span.attrs({ title: prompt.text, ...sx(styles.text) }).children(prompt.text),
								!archived &&
									Button(h, { size: "sm", emphasis: "ghost" })
										.disabled(writing._tag === "Writing")
										.attr("aria-label", `Edit ${prompt.name}`)
										.on("click", PromptsMessage.ClickedEdit({ name: prompt.name }))
										.children("Edit"),
								!archived &&
									Button(h, { size: "sm", emphasis: "ghost" })
										.disabled(writing._tag === "Writing")
										.attr("aria-label", `Remove ${prompt.name}`)
										.on("click", PromptsMessage.ClickedRemove({ name: prompt.name }))
										.children("Remove"),
							),
					),
				),
			!archived &&
				writing._tag === "Writing" &&
				h.form
					.attrs(sx(styles.form))
					.on("submit", PromptsMessage.Submitted(), { preventDefault: true })
					.children(
						Input(h, { size: "sm" })
							.attrs({
								disabled: writing.saving ? "" : undefined,
								"aria-label": "Prompt's name",
								placeholder: "Name",
								maxlength: String(PROMPT_NAME_MOST),
							})
							.value(writing.name)
							.on("input", ({ value }) => PromptsMessage.TypedName({ name: value })),
						Textarea(h)
							.attrs({
								disabled: writing.saving ? "" : undefined,
								"aria-label": "Prompt's text",
								placeholder: "What to tell the agent",
								rows: "4",
								maxlength: String(PROMPT_TEXT_MOST),
							})
							.value(writing.text)
							.on("input", ({ value }) => PromptsMessage.TypedText({ text: value })),
						h.div
							.attrs(sx(styles.ends))
							.children(
								Button(h, { size: "sm", tone: "accent", type: "submit" })
									.disabled(writing.saving)
									.children("Save"),
								Button(h, { size: "sm", emphasis: "ghost" })
									.disabled(writing.saving)
									.on("click", PromptsMessage.ClickedCancel())
									.children("Cancel"),
							),
					),
			add !== null && h.div.children(add),
			wrong,
		)
	},
})
