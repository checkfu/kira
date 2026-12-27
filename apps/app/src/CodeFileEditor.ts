import type { FileRead } from "@kira/board/MachineWords"
import { FileSaved } from "@kira/board/MachineWords"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { Command, Component, Router, UiSchema } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import { Asked, BUSY, ended, failureOf, IDLE, isBusy, withoutFailure } from "./Asked.ts"
import { FieldText, forField, forFile, indented, indentOf } from "./CodeFileText.ts"
import { GetMe } from "./Kira.ts"
import { SaveFile } from "./SavedFiles.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { CodeText } from "./ui/uicontext/components/CodeText.ts"
import { Diff } from "./ui/uicontext/components/Diff.ts"
import { coloured, languageOfPath } from "./ui/uicontext/components/domain/Syntax.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { KeepDraft, keptDraftLayer } from "./ui/uicontext/components/KeptDraft.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { color, family, font, space, stroke } from "./ui/uicontext/components/tokens.stylex.ts"
import {
	KEPT,
	leaveAsked,
	Leaving,
	STAYING,
	submitRow,
	unsavedGuard,
	unsavedKey,
	unsavedOf,
	UnsavedText,
} from "./UnsavedText.ts"

// One file of a session changed by its person, for a small fix: plain text in the file's colours,
// saved when they say so. A save names the version of the file it began from, so one the agent
// changed meanwhile is never written over: both are shown, and its person says which it is.

/** The field a file is changed in: focused as it opens. */
const FileBox = Html.ref("CodeFileEditor.box", "textarea")

/** A file's text with which version of it that is. */
export const FileText = Schema.Struct({ ...FieldText.fields, version: Schema.String })
export type FileText = typeof FileText.Type

/** What of a file can be changed here; null where it can't: not text, or its lines end in two ways. */
export const changeable = (read: FileRead): FileText | null => {
	const field = read._tag === "Text" ? forField(read.text) : null
	return read._tag !== "Text" || read.version === undefined || field === null
		? null
		: { ...field, version: read.version }
}

const EditorMessage = UiSchema.TaggedEnum({
	Typed: { text: Schema.String },
	/** Tab or Shift+Tab, with what is selected */
	PressedTab: { start: Schema.Int, end: Schema.Int, out: Schema.Boolean },
	/** Escape: the next Tab goes on to the next control */
	PressedEscape: {},
	ClickedSave: {},
	Answered: { sent: FieldText, saved: FileSaved },
	NotSaved: { sent: Schema.String, reason: Schema.String },
	ClickedMine: {},
	ClickedTheirs: {},
	ClickedClose: {},
	Restored: { text: Schema.String },
	Leaving: { attempt: Router.Attempt },
	KeptEditing: {},
	Left: {},
})

/** Words kept for a reload: the version they were typed over, and themselves. */
const Kept = Schema.fromJsonString(Schema.Tuple([Schema.String, Schema.String]))
const keptOf = Schema.encodeSync(Kept)
const readKept = Schema.decodeUnknownOption(Kept)

/** Where a file's unsaved words are kept. */
const placeOf = (of: { readonly session: string; readonly path: string }) =>
	`file:${of.session}:${of.path}`

/** The longest text that is coloured again at every key. */
const COLOURED_MOST = 50_000

const GONE_WORDS =
	"It is not there any more, or is no longer text that can be changed here, so nothing was saved. Copy what you wrote before you close this."

const styles = stylex.create({
	column: { display: "flex", flexDirection: "column", gap: space.md, minWidth: 0 },
	frame: {
		display: "grid",
		overflow: "auto",
		maxHeight: "60vh",
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: 8,
		outline: {
			default: "none",
			":has(:focus-visible)": `${stroke.focus} solid ${color.focusRing}`,
		},
	},
	// the words lie over the field, so what is selected and the caret show under them, and both have
	// every measure the same
	text: {
		gridArea: "1 / 1",
		boxSizing: "border-box",
		margin: 0,
		padding: space.md,
		borderWidth: 0,
		fontFamily: family.mono,
		fontSize: font.sm,
		lineHeight: 1.5,
		letterSpacing: "normal",
		whiteSpace: "pre",
		tabSize: 2,
	},
	// as wide and as tall as the text: the frame is what scrolls
	words: { pointerEvents: "none", minWidth: "max-content" },
	box: {
		width: "100%",
		height: "100%",
		minWidth: 0,
		resize: "none",
		overflow: "hidden",
		outline: "none",
		backgroundColor: "transparent",
		color: "transparent",
		caretColor: color.fg,
	},
	note: { margin: 0, fontSize: font.sm, color: color.muted, lineHeight: 1.5 },
	buttons: { display: "flex", flexWrap: "wrap", gap: space.sm },
})

const FileEditorShown = Html.component({
	name: "CodeFileEditor",
	props: Schema.Struct({ session: Schema.String, path: Schema.String, opened: FileText }),
	model: Schema.Struct({
		/** the file as it was last read or saved */
		file: FileText,
		indent: Schema.String,
		/** the version what is typed began from: older than `file` for words kept from before */
		from: Schema.String,
		text: Schema.String,
		/** the file as it is now, where a save found it changed: its person says which stays */
		theirs: Schema.NullOr(FileText),
		/** the last words sent that were not said to be saved: the file may hold them all the same */
		tried: Schema.NullOr(Schema.String),
		/** Escape was pressed: Tab leaves the field */
		tabLeaves: Schema.Boolean,
		asked: Asked,
		leaving: Leaving,
	}),
	message: EditorMessage,
	events: UiSchema.TaggedEnum({ Closed: {} }),
	// what is typed is kept by its own (UnsavedText), and a file is too long for the page's history
	restore: false,
	queries: { me: { query: GetMe, args: () => ({}) } },
}).make({
	init: ($) =>
		$.set({
			file: $.props.opened,
			indent: indentOf($.props.opened.text),
			from: $.props.opened.version,
			text: $.props.opened.text,
			theirs: null,
			tried: null,
			tabLeaves: false,
			asked: IDLE,
			leaving: STAYING,
		})
			// the caret first: a field takes the focus where its caret is, and shows that place
			.run(HtmlCommand.select(FileBox, () => Component.noop, { start: 0 }))
			.run(HtmlCommand.focus(FileBox, () => Component.noop)),
	subscriptions: ($) =>
		unsavedGuard(
			placeOf($.props),
			unsavedOf($.model.file.text, { _tag: "Typed", text: $.model.text }),
			$.model.leaving,
			(attempt) => EditorMessage.Leaving({ attempt }),
		),
	update: ($, message) => {
		const { model, props } = $
		/** The field is drawn again after the two versions: the caret goes where it was as the file opened. */
		const atStart = [
			HtmlCommand.select(FileBox, () => Component.noop, { start: 0 }),
			HtmlCommand.focus(FileBox, () => Component.noop),
		] as const
		/** Sends the words to be written over this version of the file. */
		const save = (was: string, sent: FieldText) => {
			const text = forFile(sent)
			return SaveFile.make({
				id: props.session,
				path: props.path,
				was,
				text,
			}).pipe(
				Command.match({
					onSuccess: (saved) => EditorMessage.Answered({ sent, saved }),
					onFailure: (reason) => EditorMessage.NotSaved({ sent: text, reason }),
				}),
			)
		}
		return EditorMessage.match(message, {
			Typed: ({ text }) =>
				$.evolve({ text, tabLeaves: false, asked: (asked) => withoutFailure(asked) }),
			PressedTab: ({ start, end, out }) => {
				const next = indented(model.text, start, end, out, model.indent)
				return $.evolve({ text: next.text }).run(
					HtmlCommand.select(FileBox, () => Component.noop, { start: next.start, end: next.end }),
				)
			},
			PressedEscape: () => $.evolve({ tabLeaves: true }),
			ClickedSave: () =>
				isBusy(model.asked) || model.theirs !== null || model.text === model.file.text
					? model
					: $.evolve({ asked: BUSY }).run(
							save(model.from, { text: model.text, ends: model.file.ends }),
						),
			Answered: ({ sent, saved }) => {
				if (saved._tag === "Saved") {
					return $.evolve({
						file: { ...sent, version: saved.version },
						from: saved.version,
						tried: null,
						asked: IDLE,
					})
				}
				const theirs = changeable(saved.read)
				// what is there is what was sent, this time or the last: its answer was lost, and nobody
				// else changed it
				if (theirs !== null && theirs.text === sent.text) {
					return $.evolve({ file: theirs, from: theirs.version, tried: null, asked: IDLE })
				}
				if (theirs !== null && forFile(theirs) === model.tried) {
					return $.evolve({ file: theirs, from: theirs.version, tried: null }).run(
						save(theirs.version, sent),
					)
				}
				return $.evolve({ theirs, asked: theirs === null ? ended(GONE_WORDS) : IDLE })
			},
			NotSaved: ({ sent, reason }) => $.evolve({ tried: sent, asked: ended(reason) }),
			ClickedMine: () =>
				model.theirs === null
					? model
					: $.evolve({
							file: model.theirs,
							from: model.theirs.version,
							theirs: null,
							asked: BUSY,
						}).run(
							save(model.theirs.version, { text: model.text, ends: model.theirs.ends }),
							...atStart,
						),
			ClickedTheirs: () =>
				model.theirs === null
					? model
					: $.evolve({
							file: model.theirs,
							from: model.theirs.version,
							text: model.theirs.text,
							theirs: null,
							asked: IDLE,
						}).run(...atStart),
			ClickedClose: () => {
				const key = unsavedKey($.queries.me, placeOf(props))
				return $.emit({ _tag: "Closed" }).run(
					...(key === null ? [] : [KeepDraft.make({ key, text: "" })]),
				)
			},
			Restored: ({ text }) =>
				Option.match(readKept(text), {
					onNone: () => model,
					onSome: ([from, words]) =>
						// new words put the caret, and what is in view, at their end
						$.evolve({ from, text: words })
							.run(HtmlCommand.select(FileBox, () => Component.noop, { start: 0 }))
							.run(HtmlCommand.scrollIntoView(FileBox, () => Component.noop, { block: "start" })),
				}),
			Leaving: ({ attempt }) => $.evolve({ leaving: { _tag: "Asking", attempt } }),
			KeptEditing: () => $.evolve({ leaving: STAYING }),
			Left: () => {
				const left = leaveAsked(model.leaving)
				return left === null ? model : $.evolve({ leaving: left.leaving }).run(left.retry)
			},
		})
	},
	view: (h, model) => {
		const { path, session } = h.props
		const { file, text, theirs } = model
		const unsaved = unsavedOf(file.text, { _tag: "Typed", text })
		const busy = isBusy(model.asked)
		const failed = failureOf(model.asked)
		const language = languageOfPath(path)
		const saved = keptOf([file.version, file.text])
		return h.div.attrs(sx(styles.column)).children(
			UnsavedText(h, {
				key: "unsaved",
				props: {
					draftKey: unsavedKey(h.queries.me, placeOf(h.props)),
					saved,
					typed: unsaved._tag === "Dirty" ? keptOf([model.from, text]) : null,
					leaving: model.leaving,
				},
				onEmit: {
					Restored: ({ text: kept }) => EditorMessage.Restored({ text: kept }),
					KeptEditing: () => EditorMessage.KeptEditing(),
					Left: () => EditorMessage.Left(),
				},
			}),
			theirs !== null
				? h.div
						.key("compare")
						.attrs({ role: "group", "aria-label": "Two versions", ...sx(styles.column) })
						.children(
							InlineNotice(h, {
								tone: "warning",
								text: "The file changed on your machine since you opened it, so nothing was saved. Below, what is there now is the old side, and what you wrote is the new one.",
							}),
							Diff(h, {
								key: "theirs",
								props: {
									id: `${session}:${path}:theirs`,
									before: theirs.text,
									after: text,
									title: path,
									language,
									layout: "unified",
								},
							}),
							h.div
								.attrs(sx(styles.buttons))
								.children(
									Button(h, { size: "sm" })
										.on("click", EditorMessage.ClickedMine())
										.children("Keep mine"),
									Button(h, { size: "sm", emphasis: "ghost" })
										.on("click", EditorMessage.ClickedTheirs())
										.children("Take theirs"),
								),
						)
				: h.form
						.key("edit")
						.attrs({ "aria-label": `Change ${path}`, ...sx(styles.column) })
						.on("submit", EditorMessage.ClickedSave())
						.children(
							h.div.attrs({ "data-control-frame": "", ...sx(styles.frame) }).children(
								h.textarea
									.ref(FileBox)
									.attrs({
										"aria-label": `The text of ${path}`,
										"aria-describedby": "code-file-keys",
										autocomplete: "off",
										autocapitalize: "off",
										spellcheck: "false",
										wrap: "off",
										...sx(styles.text, styles.box),
									})
									.value(text)
									.on("input", ({ value }) => EditorMessage.Typed({ text: value }))
									.on(
										"keydown",
										({ key, meta, ctrl, alt, shift, composing, selectionStart, selectionEnd }) => {
											if (composing || alt) {
												return undefined
											}
											if (meta || ctrl) {
												return key.toLowerCase() === "s" && !shift
													? EditorMessage.ClickedSave()
													: undefined
											}
											if (key === "Escape") {
												return EditorMessage.PressedEscape()
											}
											return key === "Tab" &&
												!model.tabLeaves &&
												selectionStart !== null &&
												selectionEnd !== null
												? EditorMessage.PressedTab({
														start: selectionStart,
														end: selectionEnd,
														out: shift,
													})
												: undefined
										},
										{ preventDefault: true },
									),
								h.pre.attrs({ "aria-hidden": "true", ...sx(styles.text, styles.words) }).children(
									...CodeText(
										h,
										text,
										language === null || text.length > COLOURED_MOST
											? []
											: coloured(text, language).tokens,
									),
									// the last line is as tall as the others where nothing is on it yet
									"\n",
								),
							),
							h.p
								.attrs({ id: "code-file-keys", ...sx(styles.note) })
								.children(
									model.tabLeaves
										? "Tab goes on to Save now."
										: "Tab indents; press Escape first to leave the text with it. Your agent is told which files you changed.",
								),
							submitRow(h, {
								submit: Button(h, { size: "sm" })
									.attrs({
										type: "submit",
										disabled: busy || unsaved._tag !== "Dirty" ? "" : undefined,
									})
									.children(busy ? "Saving…" : "Save"),
								unsaved,
								letGo: KEPT,
								// closing lets the words go, said Discard once there are any
								discard: null,
								undo: EditorMessage.ClickedClose(),
								after: Button(h, { size: "sm", emphasis: "ghost" })
									.attrs({ type: "button", disabled: busy ? "" : undefined })
									.on("click", EditorMessage.ClickedClose())
									.children(unsaved._tag === "Dirty" ? "Discard" : "Close"),
							}),
						),
			failed !== null && InlineNotice(h, { tone: "danger", text: failed }),
		)
	},
})

/** One file being changed, over the text it was opened with. */
export const FileEditor = FileEditorShown.pipe(Component.provide(keptDraftLayer))
