import { NOTE_QUERY_MOST } from "@kira/board/BotNotes"
import type { NoteChange } from "@kira/board/BotNotes"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { Command, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import {
	Asked,
	askedAtRest,
	BUSY,
	ended,
	failureOf,
	IDLE,
	isBusy,
	withoutFailure,
} from "../Asked.ts"
import {
	AnswerNoteProposal,
	BotNoteSearch,
	BotNoteGet,
	BotNoteProposals,
	BotNoteHistory,
	BotNotes,
	DropBotNote,
	failureText,
	SaveBotNote,
	settledAs,
	UndoBotNote,
} from "../Kira.ts"
import { lookingOf, lookingSource } from "../Looking.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { FormField, Input, Textarea } from "../ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, font } from "../ui/uicontext/components/tokens.stylex.ts"
import { dayLabel, isOver } from "../Dates.ts"
import { notRead, part } from "./parts.ts"
import { stillOpen } from "../StillOpen.ts"

// What a bot keeps from one conversation to the next, for its person alone: its notes by path. The
// bot saves them as it works; its person reads each, corrects it, drops it, and undoes the newest
// change of one, whoever made it. Nobody else sees any of this: not a teammate, not another bot.

/** What the page says of what it shows, once. */
const MEMORY_NOTE_WORDS = (name: string) =>
	`What ${name} keeps from one conversation to the next. Only you and ${name} read these notes: not your teammates, and not your other bots. Edit one and ${name} reads your words next time; every change is kept below, and the newest of each can be undone.`

/** What it says when its old memory could not become a note. */
const UNMOVED_WORDS =
	"Some of what it remembered before notes couldn't be moved into a note, so it is kept as it was. It does not read it now."

/** The most a path may be, said where it is typed. */
const PATH_HINT = "such as people/ada.md"

const Draft = Schema.Struct({
	bot: Schema.String,
	path: Schema.String,
	base: Schema.String,
	text: Schema.String,
})
const sameDraft = Schema.toEquivalence(Draft)

const MemoryMessage = UiSchema.TaggedEnum({
	TypedSearch: { value: Schema.String },
	Searched: {},
	ClearedSearch: {},
	ClickedNote: { path: Schema.String },
	ClickedAdd: {},
	TypedPath: { value: Schema.String },
	TypedText: { value: Schema.String, base: Schema.NullOr(Schema.String) },
	Reviewed: { base: Schema.String },
	/** a note with a last day is kept as it is, without one */
	ClickedKeep: { text: Schema.String, base: Schema.String },
	ClickedSave: {},
	ClickedDrop: {},
	ClickedClose: {},
	ClickedHistory: {},
	ClickedUndo: { seq: Schema.Int },
	/** a note a teammate's conversation proposed: added to the notes, or dismissed */
	AnsweredProposal: { id: Schema.String, add: Schema.Boolean },
	Settled: { reason: Schema.NullOr(Schema.String) },
	Saved: { draft: Draft, base: Schema.String },
	SaveFailed: { draft: Draft, reason: Schema.String },
})

const styles = stylex.create({
	list: { display: "flex", flexDirection: "column", gap: 8, margin: 0, padding: 0 },
	note: {
		display: "flex",
		flexWrap: "wrap",
		alignItems: "center",
		gap: 12,
		paddingBlock: 10,
		paddingInline: 12,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: 8,
		listStyle: "none",
	},
	words: {
		display: "flex",
		flexDirection: "column",
		gap: 2,
		minWidth: 0,
		flexGrow: 1,
		flexBasis: 220,
	},
	path: {
		fontSize: font.base,
		color: color.fg,
		overflow: "hidden",
		textOverflow: "ellipsis",
		whiteSpace: "nowrap",
	},
	form: { display: "flex", flexDirection: "column", gap: 8, marginBlockStart: 12 },
	said: { marginBlock: 0, marginBlockEnd: 12 },
	buttons: { display: "flex", alignItems: "center", gap: 4, flexShrink: 0 },
	// the field has its label over it: the buttons sit beside the field, not beside both
	find: { alignItems: "flex-end" },
	// the Add and History under the list of notes: room between them
	addRow: { marginBlockStart: 8 },
	proposed: {
		fontSize: font.sm,
		color: color.fg,
		whiteSpace: "pre-wrap",
		overflowWrap: "anywhere",
	},
})

/** What a note with a last day says of it. */
const untilWords = (until: string): string => {
	const day = dayLabel(Number(until.replaceAll("-", "")))
	return isOver(until) ? `Lapsed after ${day}` : `Until ${day}`
}

/** Who made a change, in words. */
const whoWords = (change: NoteChange, name: string): string =>
	change.kind === "bot"
		? name
		: change.kind === "person"
			? "You"
			: change.kind === "undo"
				? "You (an undo)"
				: change.kind === "capture"
					? `${name}, from a conversation,`
					: "Moved from its old memory:"

/** What a change did, in words. */
const didWords = (change: NoteChange): string =>
	change.was === null ? "made" : change.now === null ? "dropped" : "changed"

/** One bot's notes, for its person. */
export const Memory = Html.component({
	name: "BotMemory",
	props: Schema.Struct({
		bot: Schema.String,
		name: Schema.String,
		/** the bot is shared: a teammate's conversation may propose a note, said where it waits */
		shared: Schema.optional(Schema.Boolean),
	}),
	model: Schema.Struct({
		/** the note open: its path, or "" while a new one is being made, or none */
		open: Schema.NullOr(Schema.String),
		draft: Schema.NullOr(Draft),
		words: Schema.String,
		query: Schema.String,
		history: Schema.Boolean,
		asked: Asked,
	}),
	message: MemoryMessage,
	restore: (model) => ({ ...model, asked: askedAtRest(model.asked) }),
	reads: { looking: lookingSource },
	queries: {
		notes: {
			query: BotNotes,
			args: ({ props, model }) => (model.query === "" ? { bot: props.bot } : undefined),
		},
		matches: {
			query: BotNoteSearch,
			args: ({ props, model }) =>
				model.query === "" ? undefined : { bot: props.bot, query: model.query },
		},
		note: {
			query: BotNoteGet,
			args: ({ props, model }) => (model.open ? { bot: props.bot, path: model.open } : undefined),
		},
		proposals: { query: BotNoteProposals, args: ({ props }) => ({ bot: props.bot }) },
		changes: {
			query: BotNoteHistory,
			args: ({ props }) => ({ bot: props.bot, path: null }),
		},
	},
}).make({
	init: () => ({ open: null, draft: null, words: "", query: "", history: false, asked: IDLE }),
	update: ($, message) => {
		const settled = settledAs((reason) => MemoryMessage.Settled({ reason }))
		return MemoryMessage.match(message, {
			TypedSearch: ({ value }) =>
				$.evolve({ words: value, query: value.trim() === "" ? "" : $.model.query }),
			Searched: () => $.evolve({ query: $.model.words.trim() }),
			ClearedSearch: () => $.evolve({ words: "", query: "" }),
			ClickedNote: ({ path }) => $.evolve({ open: path, asked: withoutFailure($.model.asked) }),
			ClickedAdd: () =>
				$.evolve({
					open: "",
					draft: { bot: $.props.bot, path: "", base: "", text: "" },
					asked: withoutFailure($.model.asked),
				}),
			TypedPath: ({ value }) =>
				$.model.draft === null ? $.model : $.evolve({ draft: { ...$.model.draft, path: value } }),
			TypedText: ({ value, base }) => {
				const { draft, open } = $.model
				return open === null || base === null
					? $.model
					: $.evolve({
							draft: { ...(draft ?? { bot: $.props.bot, path: open, base }), text: value },
						})
			},
			Reviewed: ({ base }) =>
				$.model.draft === null
					? $.model
					: $.evolve({ draft: { ...$.model.draft, base }, asked: withoutFailure($.model.asked) }),
			ClickedKeep: ({ text, base }) => {
				const { open } = $.model
				return open === null || isBusy($.model.asked)
					? $.model
					: $.evolve({ asked: withoutFailure($.model.asked) }).run(
							SaveBotNote.make({ bot: $.props.bot, path: open, text, base }).pipe(settled),
						)
			},
			ClickedClose: () =>
				$.evolve({ open: null, draft: null, asked: withoutFailure($.model.asked) }),
			ClickedHistory: () => $.evolve({ history: !$.model.history }),
			ClickedSave: () => {
				const { draft, asked } = $.model
				if (
					draft === null ||
					isBusy(asked) ||
					draft.path.trim() === "" ||
					draft.text.trim() === ""
				) {
					return $.model
				}
				return $.evolve({ asked: BUSY }).run(
					SaveBotNote.make(
						$.model.open === "" ? { ...draft, path: draft.path.trim() } : draft,
					).pipe(
						Command.match({
							onSuccess: ({ base }) => MemoryMessage.Saved({ draft, base }),
							onFailure: (failure) =>
								MemoryMessage.SaveFailed({ draft, reason: failureText(failure) }),
						}),
					),
				)
			},
			SaveFailed: ({ draft, reason }) =>
				$.evolve({
					asked: $.model.draft !== null && sameDraft($.model.draft, draft) ? ended(reason) : IDLE,
				}),
			Saved: ({ draft, base }) => {
				const current = $.model.draft
				if (
					current === null ||
					current.bot !== draft.bot ||
					current.path !== draft.path ||
					current.base !== draft.base
				) {
					return $.evolve({ asked: IDLE })
				}
				return current.text === draft.text
					? $.evolve({ asked: IDLE, open: null, draft: null })
					: $.evolve({
							asked: IDLE,
							open: draft.path.trim(),
							draft: { ...current, path: draft.path.trim(), base },
						})
			},
			ClickedDrop: () => {
				const open = $.model.open
				return open === null || open === "" || isBusy($.model.asked)
					? $.model
					: $.evolve({ open: null, asked: withoutFailure($.model.asked) }).run(
							DropBotNote.make({ bot: $.props.bot, path: open }).pipe(settled),
						)
			},
			AnsweredProposal: ({ id, add }) =>
				$.evolve({ asked: withoutFailure($.model.asked) }).run(
					AnswerNoteProposal.make({ id, add }).pipe(settled),
				),
			ClickedUndo: ({ seq }) =>
				$.evolve({ asked: withoutFailure($.model.asked) }).run(
					UndoBotNote.make({ bot: $.props.bot, seq }).pipe(settled),
				),
			Settled: ({ reason }) => (reason === null ? $.model : $.evolve({ asked: ended(reason) })),
		})
	},
	view: (h, model) => {
		// a viewer reads the notes: what would change one is left out
		const looking = lookingOf(h)
		const listed = Option.getOrNull(stillOpen(h.queries.notes))
		const searching = model.query !== ""
		const result = Option.getOrNull(stillOpen(h.queries.matches))
		const notes = searching ? (result?.hits ?? []) : (listed?.notes ?? [])
		const changes: ReadonlyArray<NoteChange> = Option.getOrElse(
			stillOpen(h.queries.changes),
			() => [],
		)
		const read = Option.getOrNull(stillOpen(h.queries.note))
		const proposals = Option.getOrElse(stillOpen(h.queries.proposals), () => [])
		const failed = failureOf(model.asked)
		const unread = notRead(h, searching ? h.queries.matches : h.queries.notes)
		const text = model.draft?.text ?? read?.text ?? ""
		const making = model.open === ""
		const latest =
			!making && model.draft !== null && read !== null && model.draft.base !== read.base
				? read
				: null
		return h.div.children(
			h.p.attrs(sx(part.hint, styles.said)).children(MEMORY_NOTE_WORDS(h.props.name)),
			listed?.unmoved === true && InlineNotice(h, { tone: "info", text: UNMOVED_WORDS }),
			h.props.shared === true &&
				proposals.length === 0 &&
				h.p
					.attrs(sx(part.hint, styles.said))
					.children(
						`When a teammate's conversation suggests a note, it waits here for you to add or dismiss: ${h.props.name} keeps none until you add it.`,
					),
			// notes this bot proposes from a teammate's conversation: each whole, and whose it came from; it
			// keeps none until it is added here
			proposals.length > 0 &&
				h.ul.attrs({ "aria-label": "Proposed notes", ...sx(styles.list) }).children(
					proposals.map((proposal) =>
						h.li
							.key(proposal.id)
							.attrs(sx(styles.note))
							.children(
								h.div
									.attrs(sx(styles.words))
									.children(
										h.span
											.attrs(sx(styles.path))
											.children(
												`Proposed: ${proposal.path}, from a conversation with ${proposal.from}`,
											),
										h.span.attrs(sx(styles.proposed)).children(proposal.text),
									),
								!looking &&
									h.div.attrs(sx(styles.buttons)).children(
										Button(h, { size: "sm" })
											.attrs({ "aria-label": `Add ${proposal.path}` })
											.on("click", MemoryMessage.AnsweredProposal({ id: proposal.id, add: true }))
											.children("Add"),
										Button(h, { size: "sm", emphasis: "ghost" })
											.attrs({ "aria-label": `Dismiss ${proposal.path}` })
											.on("click", MemoryMessage.AnsweredProposal({ id: proposal.id, add: false }))
											.children("Dismiss"),
									),
							),
					),
				),
			h.form
				.attrs(sx(styles.buttons, styles.find, styles.said))
				.on("submit", MemoryMessage.Searched())
				.children(
					FormField(h, { id: `find-note-${h.props.bot}`, label: "Search notes" }, (attrs) =>
						Input(h, { size: "sm" })
							.attrs({
								...attrs,
								type: "search",
								placeholder: "Path or text",
								maxLength: String(NOTE_QUERY_MOST),
							})
							.value(model.words)
							.on("input", ({ value }) => MemoryMessage.TypedSearch({ value })),
					),
					Button(h, { size: "sm" })
						.attrs({ type: "submit" })
						.disabled(model.words.trim() === "")
						.children("Search"),
					searching &&
						Button(h, { size: "sm", emphasis: "ghost" })
							.attrs({ type: "button" })
							.on("click", MemoryMessage.ClearedSearch())
							.children("Clear"),
				),
			searching &&
				result !== null &&
				notes.length > 0 &&
				h.p
					.attrs(sx(part.hint))
					.children(
						result.truncated
							? `First ${notes.length} matches for “${model.query}”. Refine your search to see fewer results.`
							: `Matches for “${model.query}”`,
					),
			unread !== null
				? unread
				: notes.length === 0
					? h.p
							.attrs(sx(part.hint))
							.children(
								searching
									? `No notes match “${model.query}”.`
									: `Nothing yet. ${h.props.name} saves notes as it learns what matters to you.`,
							)
					: h.ul.attrs(sx(styles.list)).children(
							notes.map((note) =>
								h.li
									.key(note.path)
									.attrs(sx(styles.note))
									.children(
										h.div
											.attrs(sx(styles.words))
											.children(
												h.span.attrs(sx(styles.path)).children(note.path),
												h.span
													.attrs(sx(part.hint))
													.children("excerpt" in note ? note.excerpt : note.first),
												"until" in note &&
													note.until !== null &&
													h.span.attrs(sx(part.hint)).children(untilWords(note.until)),
											),
										h.div.attrs(sx(styles.buttons)).children(
											Button(h, { size: "sm", emphasis: "ghost" })
												.attrs({
													"aria-label": `${looking ? "Read" : "Read and edit"} ${note.path}`,
												})
												.disabled(model.draft !== null)
												.on("click", MemoryMessage.ClickedNote({ path: note.path }))
												.children(model.open === note.path ? "Open" : "Read"),
										),
									),
							),
						),
			failed !== null && InlineNotice(h, { tone: "danger", text: failed, comesIntoView: true }),
			model.open !== null &&
				h.form
					.attrs({
						"aria-label": making ? "Add a note" : `${looking ? "Read" : "Edit"} ${model.open}`,
						...sx(styles.form),
					})
					.on("submit", MemoryMessage.ClickedSave())
					.children(
						making
							? FormField(h, { id: `note-path-${h.props.bot}`, label: "Path" }, (attrs) =>
									Input(h, { size: "sm" })
										.attrs({ ...attrs, maxLength: "120", placeholder: PATH_HINT })
										.value(model.draft?.path ?? "")
										.on("input", ({ value }) => MemoryMessage.TypedPath({ value })),
								)
							: h.p.attrs(sx(part.hint)).children(model.open),
						!making &&
							read !== null &&
							read.until !== null &&
							h.p
								.attrs(sx(part.hint))
								.children(
									isOver(read.until)
										? `${untilWords(read.until)}: ${h.props.name} no longer reads it.${looking ? "" : ` Save or restore it and ${h.props.name} does again.`}`
										: `${untilWords(read.until)}: after that ${h.props.name} no longer reads it.${looking ? "" : " Save it or keep it for good and it stays."}`,
								),
						latest !== null &&
							h.div.attrs(sx(styles.form)).children(
								h.strong.children(
									"The saved note has changed. Review it before replacing it with your draft.",
								),
								h.div.attrs(sx(styles.proposed)).children(latest.text),
								Button(h, { size: "sm" })
									.attrs({ type: "button" })
									.on("click", MemoryMessage.Reviewed({ base: latest.base }))
									.children("Use latest as base"),
							),
						FormField(
							h,
							{ id: `note-text-${h.props.bot}`, label: making ? "The note" : "Its text" },
							(attrs) =>
								Textarea(h, { size: "sm" })
									.attrs({ ...attrs, rows: "8", readonly: looking ? "" : undefined })
									.disabled(!making && read === null && model.draft === null)
									.value(text)
									.on("input", ({ value }) =>
										MemoryMessage.TypedText({
											value,
											base: model.draft?.base ?? read?.base ?? null,
										}),
									),
						),
						h.div.attrs(sx(styles.buttons)).children(
							!looking &&
								Button(h, { size: "sm" })
									.attrs({
										type: "submit",
										disabled: isBusy(model.asked) || model.draft === null ? "" : undefined,
									})
									.children(isBusy(model.asked) ? "Saving…" : "Save note"),
							Button(h, { size: "sm", emphasis: "ghost" })
								.attrs({ type: "button" })
								.on("click", MemoryMessage.ClickedClose())
								.children(model.draft === null ? "Close" : "Discard draft"),
							!looking &&
								!making &&
								model.draft === null &&
								read !== null &&
								read.until !== null &&
								Button(h, { size: "sm", emphasis: "ghost" })
									.attrs({ type: "button" })
									.on("click", MemoryMessage.ClickedKeep({ text: read.text, base: read.base }))
									.children(isOver(read.until) ? "Restore" : "Keep for good"),
							!looking &&
								!making &&
								model.draft === null &&
								Button(h, { size: "sm", emphasis: "ghost" })
									.attrs({ type: "button", "aria-label": `Drop ${model.open}` })
									.on("click", MemoryMessage.ClickedDrop())
									.children("Drop"),
						),
					),
			h.div.attrs(sx(styles.buttons, styles.addRow)).children(
				!looking &&
					!making &&
					Button(h, { size: "sm", emphasis: "ghost" })
						.disabled(model.draft !== null)
						.on("click", MemoryMessage.ClickedAdd())
						.children("Add a note"),
				changes.length > 0 &&
					Button(h, { size: "sm", emphasis: "ghost" })
						.attrs({ "aria-expanded": model.history ? "true" : "false" })
						.on("click", MemoryMessage.ClickedHistory())
						.children(model.history ? "Hide changes" : "Changes"),
			),
			model.history &&
				h.ul.attrs({ "aria-label": "Changes to its notes", ...sx(styles.list) }).children(
					changes.map((change) =>
						h.li
							.key(`change:${change.seq}`)
							.attrs(sx(styles.note))
							.children(
								h.div
									.attrs(sx(styles.words))
									.children(
										h.span
											.attrs(sx(styles.path))
											.children(
												change.kind === "moved"
													? `${whoWords(change, h.props.name)} ${change.path}`
													: `${whoWords(change, h.props.name)} ${didWords(change)} ${change.path}`,
											),
									),
								!looking &&
									change.latest &&
									Button(h, { size: "sm", emphasis: "ghost" })
										.attrs({ "aria-label": `Undo the change to ${change.path}` })
										.on("click", MemoryMessage.ClickedUndo({ seq: change.seq }))
										.children("Undo"),
							),
					),
				),
		)
	},
})
