import type { File } from "@kira/board/Files"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import { AsyncResult } from "effect/reactivity"
import { descriptionChange, pictureMarkdown, withPictures } from "./DescriptionBlocks.ts"
import { FilesOn } from "./FilesOn.ts"
import { FilesOf } from "./Kira.ts"
import { ReadMarkdown } from "./ReadMarkdown.ts"
import { record } from "./RecordPage.ts"
import { text } from "./text.stylex.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { quiet } from "./QuietRow.ts"
import { editor } from "./ui/uicontext/components/editor.stylex.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"

// a description reads at the size it is typed at, not a document's
const readType = stylex.createTheme(editor, { body: "15px" })

const styles = stylex.create({
	field: { fontSize: text.body, lineHeight: 1.6, minHeight: 120 },
	read: { minHeight: 120, cursor: "text", outline: "none" },
	// the description and the files are two parts of the page: its own spacing sets them apart
	parts: { display: "contents" },
})

const Stored = Schema.Struct({ id: Schema.String, name: Schema.String, type: Schema.String })

const DescriptionMessage = UiSchema.TaggedEnum({
	Began: {},
	Typed: { text: Schema.String, caret: Schema.NullOr(Schema.Int) },
	MovedCaret: { caret: Schema.NullOr(Schema.Int) },
	Left: {},
	Attached: { files: Schema.Array(Stored) },
	Noop: {},
})

/** What the page hears: the description to keep, exactly as typed. */
export const DescriptionEvents = UiSchema.TaggedEnum({
	Changed: { description: Schema.String },
})

/**
 * The description is being read, or edited. While edited it holds what was typed, if anything
 * was (until then the field shows the stored text), and where the caret is, for a picture to go.
 */
const Mode = Schema.Union([
	Schema.TaggedStruct("Viewing", {}),
	Schema.TaggedStruct("Editing", {
		typed: Schema.NullOr(Schema.String),
		caret: Schema.NullOr(Schema.Int),
	}),
])
type Mode = typeof Mode.Type

const VIEWING: Mode = { _tag: "Viewing" }

/** What was typed, if the description is being edited and anything was. */
const typedIn = (mode: Mode): string | null => {
	switch (mode._tag) {
		case "Viewing": {
			return null
		}
		case "Editing": {
			return mode.typed
		}
	}
}

const Field = Html.ref("DescriptionOn.field", "textarea")

/**
 * A record's description and its files. The description is the text its writer typed and is
 * kept that way: it is edited as plain text, and drawn as markdown only while nobody is editing
 * it. Leaving the field writes what was typed, or nothing when nothing was. A picture pasted or
 * dropped while editing is stored with the record's files and named in the text at the caret.
 */
export const DescriptionOn = Html.component({
	name: "DescriptionOn",
	props: Schema.Struct({
		homeType: Schema.Literals(["issue", "project"]),
		home: Schema.String,
		text: Schema.String,
		/** in a row of small controls: the text is a line of its own, the files one control until there are some */
		quiet: Schema.optional(Schema.Boolean),
	}),
	model: Schema.Struct({ mode: Mode }),
	message: DescriptionMessage,
	events: DescriptionEvents,
	queries: {
		files: {
			query: FilesOf,
			args: ({ props }) => ({ homeType: props.homeType, home: props.home }),
		},
	},
}).make({
	init: () => ({ mode: VIEWING }),
	update: ($, message) =>
		DescriptionMessage.match(message, {
			Began: () =>
				$.model.mode._tag === "Editing"
					? $.evolve({})
					: $.evolve({ mode: { _tag: "Editing", typed: null, caret: null } }).run(
							HtmlCommand.focus(Field, () => DescriptionMessage.Noop()),
						),
			Typed: ({ text: typed, caret }) => $.evolve({ mode: { _tag: "Editing", typed, caret } }),
			// the caret is kept for where a picture goes, and one only goes in while editing
			MovedCaret: ({ caret }) =>
				$.model.mode._tag === "Editing"
					? $.evolve({ mode: { ...$.model.mode, caret } })
					: $.evolve({}),
			Left: () => {
				const change = descriptionChange($.props.text, typedIn($.model.mode) ?? undefined)
				const left = $.evolve({ mode: VIEWING })
				return change === undefined
					? left
					: left.emit(DescriptionEvents.Changed({ description: change }))
			},
			Attached: ({ files }) => {
				const pictures = files.filter((file) => file.type.startsWith("image/"))
				const mode = $.model.mode
				if (mode._tag !== "Editing" || pictures.length === 0) {
					return $.evolve({})
				}
				const now = mode.typed ?? $.props.text
				const next = withPictures(now, mode.caret ?? now.length, pictures.map(pictureMarkdown))
				return $.evolve({ mode: { _tag: "Editing", typed: next.text, caret: next.caret } })
			},
			Noop: () => $.evolve({}),
		}),
	view: (h, model) => {
		const shown = typedIn(model.mode) ?? h.props.text
		const files = Option.getOrElse(
			AsyncResult.value(h.queries.files),
			(): ReadonlyArray<File> => [],
		)
		const pictures = new Set(
			files
				.filter((file) => !file.archived && file.kind.startsWith("image/"))
				.map((file) => file.id),
		)
		return h.div.attrs(sx(styles.parts)).children(
			model.mode._tag === "Editing" || shown === ""
				? h.textarea
						.key("field")
						.ref(Field)
						.attrs({
							"aria-label": "Description",
							placeholder: "Add description…",
							...sx(
								record.field,
								styles.field,
								h.props.quiet === true && quiet.full,
								h.props.quiet === true && quiet.text,
							),
						})
						.value(shown)
						.on("focus", DescriptionMessage.Began())
						.on("input", ({ value, selectionStart }) =>
							DescriptionMessage.Typed({ text: value, caret: selectionStart }),
						)
						.on("selectionchange", ({ selectionStart }) =>
							DescriptionMessage.MovedCaret({ caret: selectionStart }),
						)
						.on("blur", DescriptionMessage.Left())
				: h.div
						.key("read")
						.attrs({
							tabindex: "0",
							title: "Edit description",
							...sx(
								readType,
								styles.read,
								h.props.quiet === true && quiet.full,
								h.props.quiet === true && quiet.text,
							),
						})
						.on("focus", DescriptionMessage.Began())
						.on("click", DescriptionMessage.Began())
						.children(
							ReadMarkdown(h, {
								id: h.props.home,
								label: "Description",
								text: shown,
								pictures,
							}),
						),
			FilesOn(h, {
				key: `files:${h.props.home}`,
				props: {
					homeType: h.props.homeType,
					home: h.props.home,
					...(h.props.quiet === true ? { quiet: true } : {}),
				},
				onEmit: only({
					Attached: ({ files: stored }) => DescriptionMessage.Attached({ files: stored }),
				}),
			}),
		)
	},
})
