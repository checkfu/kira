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
import { Button } from "./ui/uicontext/components/Button.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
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
	met: { display: "flex", flexDirection: "column", gap: 8 },
	metChoices: { display: "flex", gap: 8 },
})

const Stored = Schema.Struct({ id: Schema.String, name: Schema.String, type: Schema.String })

const DescriptionMessage = UiSchema.TaggedEnum({
	Began: {},
	/** the page sent the reader here from its title: the field opens with the caret at its start */
	Started: {},
	Typed: { text: Schema.String, caret: Schema.NullOr(Schema.Int) },
	MovedCaret: { caret: Schema.NullOr(Schema.Int) },
	Left: {},
	/** the words kept changed under what was typed: the reader's go in their place, or are let go */
	KeptMine: {},
	TookTheirs: {},
	/** the page's write of what was sent has its answer: kept, or not */
	Settled: { kept: Schema.Boolean },
	Attached: { files: Schema.Array(Stored) },
	Noop: {},
})

/** What the page hears: the description to keep, exactly as typed. */
export const DescriptionEvents = UiSchema.TaggedEnum({
	Changed: { description: Schema.String },
})

/**
 * The description is being read, or edited, or sent. While edited it holds what was typed, if
 * anything was (until then the field shows the stored text), and where the caret is, for a
 * picture to go. Once sent it still holds the words, until the page says they were kept: a write
 * that failed puts them back in the field.
 */
const Mode = Schema.Union([
	Schema.TaggedStruct("Viewing", {}),
	Schema.TaggedStruct("Sent", {
		typed: Schema.String,
		/** the words kept when the editing began: what was sent was typed over these */
		from: Schema.String,
	}),
	Schema.TaggedStruct("Editing", {
		typed: Schema.NullOr(Schema.String),
		caret: Schema.NullOr(Schema.Int),
		/** the words kept when the editing began: what is typed was typed over these */
		from: Schema.String,
	}),
])
type Mode = typeof Mode.Type

const VIEWING: Mode = { _tag: "Viewing" }

/** What was typed, if the description is being edited and anything was, or was sent. */
const typedIn = (mode: Mode): string | null => {
	switch (mode._tag) {
		case "Viewing": {
			return null
		}
		case "Sent":
		case "Editing": {
			return mode.typed
		}
	}
}

/** How the page's writes of a description have gone: how many were kept, and how many failed. */
export const DescriptionSaves = Schema.Struct({ kept: Schema.Int, failed: Schema.Int })
export const NO_SAVES: typeof DescriptionSaves.Type = { kept: 0, failed: 0 }

/** The page's count after one more of its writes has its answer. */
export const settledSave = (
	saves: typeof DescriptionSaves.Type,
	kept: boolean,
): typeof DescriptionSaves.Type =>
	kept ? { ...saves, kept: saves.kept + 1 } : { ...saves, failed: saves.failed + 1 }

/**
 * Someone else changed the description while this reader was typing in it: what they typed was
 * typed over words that are no longer the ones kept. Writing it would replace the other's whole.
 */
export const metOthers = (mode: Mode, kept: string): boolean =>
	mode._tag === "Editing" && mode.typed !== null && mode.from !== kept && mode.typed !== kept

/** Said while the reader's words and someone else's newer ones are both there. */
export const DESCRIPTION_MET =
	"This description changed while you were typing. Your words are here and not saved: saving them replaces the other change."

const Field = Html.ref("DescriptionOn.field", "textarea")

/**
 * A record's description and its files. The description is the text its writer typed and is
 * kept that way: it is edited as plain text, and drawn as markdown only while nobody is editing
 * it. Leaving the field writes what was typed, or nothing when nothing was; a write that fails
 * leaves the words in the field, to send again or copy. A picture pasted or dropped while
 * editing is stored with the record's files and named in the text at the caret.
 */
export const DescriptionOn = Html.component({
	name: "DescriptionOn",
	props: Schema.Struct({
		homeType: Schema.Literals(["issue", "project"]),
		home: Schema.String,
		text: Schema.String,
		/** in a row of small controls: the text is a line of its own, the files one control until there are some */
		quiet: Schema.optional(Schema.Boolean),
		/**
		 * How many times the page has sent the reader here from its title (Enter there). Each one
		 * opens the description with the caret at its start.
		 */
		starts: Schema.optional(Schema.Int),
		/** How the page's writes of what this told it to keep have gone: each one settles what was sent. */
		saves: DescriptionSaves,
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
	onPropsChange: (props, previous) => {
		if (props.saves.failed !== previous.saves.failed) {
			return DescriptionMessage.Settled({ kept: false })
		}
		if (props.saves.kept !== previous.saves.kept) {
			return DescriptionMessage.Settled({ kept: true })
		}
		return (props.starts ?? 0) !== (previous.starts ?? 0) ? DescriptionMessage.Started() : undefined
	},
	update: ($, message) => {
		/** What was typed goes to the page and is held as sent; nothing typed, nothing goes. */
		const send = () => {
			const mode = $.model.mode
			const change = descriptionChange($.props.text, typedIn(mode) ?? undefined)
			return mode._tag !== "Editing" || change === undefined
				? $.evolve({ mode: VIEWING })
				: $.evolve({ mode: { _tag: "Sent", typed: change, from: mode.from } }).emit(
						DescriptionEvents.Changed({ description: change }),
					)
		}
		return DescriptionMessage.match(message, {
			Started: () =>
				// what was sent is read until its write has an answer: the field opens after it
				$.model.mode._tag === "Sent"
					? $.evolve({})
					: ($.model.mode._tag === "Editing"
							? $.evolve({})
							: $.evolve({ mode: { _tag: "Editing", typed: null, caret: 0, from: $.props.text } })
						)
							.run(HtmlCommand.focus(Field, () => DescriptionMessage.Noop()))
							.run(HtmlCommand.select(Field, () => DescriptionMessage.Noop(), { start: 0 })),
			Began: () =>
				$.model.mode._tag === "Viewing"
					? $.evolve({
							mode: { _tag: "Editing", typed: null, caret: null, from: $.props.text },
						}).run(HtmlCommand.focus(Field, () => DescriptionMessage.Noop()))
					: $.evolve({}),
			Typed: ({ text: typed, caret }) =>
				$.model.mode._tag === "Sent"
					? $.evolve({})
					: $.evolve({
							mode: {
								_tag: "Editing",
								typed,
								caret,
								from: $.model.mode._tag === "Editing" ? $.model.mode.from : $.props.text,
							},
						}),
			// the caret is kept for where a picture goes, and one only goes in while editing
			MovedCaret: ({ caret }) =>
				$.model.mode._tag === "Editing"
					? $.evolve({ mode: { ...$.model.mode, caret } })
					: $.evolve({}),
			Left: () =>
				// the other's words are not replaced by leaving the field: the reader is asked
				metOthers($.model.mode, $.props.text) ? $.evolve({}) : send(),
			KeptMine: () => send(),
			// the answer to what was sent: kept, it is read again; not kept, the words are back in
			// the field
			Settled: ({ kept }) => {
				const mode = $.model.mode
				if (mode._tag !== "Sent") {
					return $.evolve({})
				}
				return kept
					? $.evolve({ mode: VIEWING })
					: $.evolve({
							mode: { _tag: "Editing", typed: mode.typed, caret: null, from: mode.from },
						})
			},
			TookTheirs: () => $.evolve({ mode: VIEWING }),
			Attached: ({ files }) => {
				const pictures = files.filter((file) => file.type.startsWith("image/"))
				const mode = $.model.mode
				if (mode._tag !== "Editing" || pictures.length === 0) {
					return $.evolve({})
				}
				const now = mode.typed ?? $.props.text
				const next = withPictures(now, mode.caret ?? now.length, pictures.map(pictureMarkdown))
				return $.evolve({ mode: { ...mode, typed: next.text, caret: next.caret } })
			},
			Noop: () => $.evolve({}),
		})
	},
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
			metOthers(model.mode, h.props.text) &&
				h.div
					.key("met")
					.attrs({ role: "status", ...sx(styles.met) })
					.children(
						InlineNotice(h, { tone: "info", text: DESCRIPTION_MET }),
						h.div
							.attrs(sx(styles.metChoices))
							.children(
								Button(h, { size: "sm", emphasis: "outline" })
									.on("click", DescriptionMessage.KeptMine())
									.children("Save mine"),
								Button(h, { size: "sm", emphasis: "ghost" })
									.on("click", DescriptionMessage.TookTheirs())
									.children("Show theirs"),
							),
					),
			// what was sent is read, even when it is nothing, until its write has an answer
			model.mode._tag === "Editing" || (model.mode._tag === "Viewing" && shown === "")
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
