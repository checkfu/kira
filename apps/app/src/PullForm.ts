import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { PullWords } from "@kira/wire/Machine"
import { Button } from "./ui/uicontext/components/Button.ts"
import { Checkbox } from "./ui/uicontext/components/Checkbox.ts"
import { ConfirmDialog } from "./ui/uicontext/components/Dialog.ts"
import { FormField, Input, Textarea } from "./ui/uicontext/components/FormControls.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { space } from "./ui/uicontext/components/tokens.stylex.ts"

const styles = stylex.create({
	fields: { display: "flex", flexDirection: "column", gap: space.md, paddingBlockEnd: space.md },
})

// What a person says of a pull request before it is opened: by their machine (BranchReviewDialog)
// or by their agent, who is asked for it in these words.

/** The fields as they are typed. */
export const PullDraft = Schema.Struct({
	title: Schema.String,
	body: Schema.String,
	draft: Schema.Boolean,
})
export type PullDraft = typeof PullDraft.Type

export const NO_DRAFT: PullDraft = { title: "", body: "", draft: false }

/** What was typed, as it is sent; nothing where all of it is as it would be anyway. `usual` is the title it gets by itself. */
export const pullWords = ({ title, body, draft }: PullDraft, usual = ""): PullWords | undefined => {
	const named = title.trim()
	const as: PullWords = {
		...(named === "" || named === usual ? {} : { title: named }),
		...(body.trim() === "" ? {} : { body: body.trim() }),
		...(draft ? { draft } : {}),
	}
	return Object.keys(as).length === 0 ? undefined : as
}

export const pullFields = <M>(
	h: Html.H<M>,
	options: {
		readonly value: PullDraft
		/** who writes what is left empty */
		readonly otherwise: string
		readonly onChange: (value: PullDraft) => M
	},
) => {
	const { value, otherwise, onChange } = options
	return h.div.attrs(sx(styles.fields)).children(
		FormField(h, { id: "pull-title", label: "Title" }, (attrs) =>
			Input(h)
				.attrs({ ...attrs, maxlength: "256", placeholder: otherwise })
				.value(value.title)
				.on("input", (typed) => onChange({ ...value, title: typed.value })),
		),
		FormField(h, { id: "pull-body", label: "Description" }, (attrs) =>
			Textarea(h)
				.attrs({ ...attrs, rows: "4", maxlength: "20000", placeholder: otherwise })
				.value(value.body)
				.on("input", (typed) => onChange({ ...value, body: typed.value })),
		),
		Checkbox(h, {
			key: "draft",
			checked: value.draft,
			label: "Open it as a draft",
			onToggle: (draft) => onChange({ ...value, draft }),
		}),
	)
}

const Message = UiSchema.TaggedEnum({
	Open: {},
	Close: {},
	Changed: { value: PullDraft },
	Confirm: {},
})

const CLOSED = { open: false, value: NO_DRAFT }

/** Asks an agent for the pull request, in its person's words where they give any. */
export const AskForPullDialog = Html.component({
	name: "AskForPullDialog",
	model: Schema.Struct({ open: Schema.Boolean, value: PullDraft }),
	message: Message,
	events: UiSchema.TaggedEnum({ Asked: { as: Schema.UndefinedOr(PullWords) } }),
	restore: ({ value }) => ({ open: false, value }),
}).make({
	init: () => CLOSED,
	update: ($, message) =>
		Message.match(message, {
			Open: () => $.evolve({ open: true }),
			// what was typed is kept for the next time it is opened: once asked too, as that may not arrive
			Close: () => $.evolve({ open: false }),
			Changed: ({ value }) => $.evolve({ value }),
			Confirm: () =>
				$.evolve({ open: false }).emit({ _tag: "Asked", as: pullWords($.model.value) }),
		}),
	view: (h, { open, value }) =>
		h.div.children(
			Button(h, { size: "sm", emphasis: "solid" })
				.disabled(open)
				.on("click", Message.Open())
				.children("Open a pull request"),
			ConfirmDialog(h, {
				key: "ask",
				open,
				title: "Open a pull request",
				description: "Its agent commits and pushes what is left, then opens it.",
				confirmLabel: "Ask its agent",
				confirmTone: "accent",
				onCancel: Message.Close(),
				onConfirm: Message.Confirm(),
				body: pullFields(h, {
					value,
					otherwise: "Its agent writes one if this is empty",
					onChange: (next) => Message.Changed({ value: next }),
				}),
			}),
		),
})
