import { lookingOf, lookingSource } from "../Looking.ts"
import { NotePath } from "@kira/board/BotNotes"
import { RULES_NOTE, SHARED_TEXT_MOST } from "@kira/board/SharedNotes"
import type { SharedNote, SharedNoteLine, SharedProposal } from "@kira/board/SharedNotes"
import type { Change, ChangeOffered } from "@kira/board/Values"
import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { Component, Router, UiSchema } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import { Asked, askedAtRest, BUSY, ended, failureOf, IDLE, isBusy } from "../Asked.ts"
import {
	actorName,
	actorsOf,
	AnswerSharedNote,
	ArchiveSharedNote,
	BotNames,
	Bots,
	GetMe,
	MakeSharedNote,
	People,
	ProposeSharedNote,
	SaveAboutMe,
	SaveSharedNote,
	settledAs,
	SharedNoteOf,
	SharedNotesOf,
	UndoChange,
} from "../Kira.ts"
import { AppRoute } from "../routes.ts"
import { Page, PageColumn } from "../ui/uicontext/components/AppFrame.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { InlineDiff } from "../ui/uicontext/components/Diff.ts"
import { FormField, Input, Textarea } from "../ui/uicontext/components/FormControls.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { color, font, space } from "../ui/uicontext/components/tokens.stylex.ts"
import {
	KEPT,
	leaveAsked,
	Leaving,
	STAYING,
	submitRow,
	typedWords,
	unsavedGuard,
	unsavedKey,
	unsavedOf,
	UnsavedText,
} from "../UnsavedText.ts"
import { ChangedUnder } from "./ChangedUnder.ts"
import { notRead, part } from "./parts.ts"
import { stillOpen } from "../StillOpen.ts"

// Shared notes: what every bot here reads. An admin writes them; anyone else
// proposes one, as a bot does. "About you" is what a person says of themselves to all of their bots.

const LEDE = `Every bot here reads these. ${RULES_NOTE} is given to each one whole when a conversation begins; of the others it sees the first line, and reads the rest when it needs it. A person's own instructions to a bot come first.`

const Words = Schema.Struct({ path: Schema.String, text: Schema.String })
type Words = typeof Words.Type
const wordsOf = ({ path, text }: SharedNote): Words => ({ path, text })
const textOf = (words: Words): string => JSON.stringify([words.path, words.text])
const readKept = Schema.decodeUnknownOption(
	Schema.fromJsonString(Schema.Tuple([Schema.String, Schema.String])),
)

// Keep the original words with an edit so a reload cannot hide a concurrent change.
const Changing = Schema.TaggedStruct("Changing", { id: Schema.String, was: Words, words: Words })
const readEdit = Schema.decodeUnknownOption(Schema.fromJsonString(Changing))

/** What the page has open: nothing, a note read, one being changed, or a new one being written. */
const Open = Schema.Union([
	Schema.TaggedStruct("Closed", {}),
	Schema.TaggedStruct("Reading", { id: Schema.String }),
	Changing,
	Schema.TaggedStruct("Writing", { was: Words, words: Words }),
])
type Open = typeof Open.Type
const CLOSED: Open = { _tag: "Closed" }

const unsavedIn = (open: Open) =>
	open._tag === "Changing" || open._tag === "Writing"
		? unsavedOf(textOf(open.was), typedWords(textOf(open.words)))
		: unsavedOf("", typedWords(null))

/** What is wrong with what was typed, in words for the form; undefined when it can be sent. */
const wrongWith = ({ path, text }: Words): string | undefined =>
	!Schema.is(NotePath)(path)
		? `Give it a path, such as ${RULES_NOTE} or people/names.md: words, digits, spaces and . _ -`
		: text.trim() === "" || text.length > SHARED_TEXT_MOST
			? `A shared note is one to ${SHARED_TEXT_MOST.toLocaleString("en")} characters.`
			: undefined

const styles = stylex.create({
	column: { display: "flex", flexDirection: "column", gap: space.md },
	open: {
		display: "flex",
		flexDirection: "column",
		gap: 12,
		padding: 16,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		borderRadius: 8,
		listStyle: "none",
	},
	title: { margin: 0, fontSize: font.base, color: color.fg, overflowWrap: "anywhere" },
	text: {
		margin: 0,
		fontSize: font.sm,
		color: color.fg,
		whiteSpace: "pre-wrap",
		overflowWrap: "anywhere",
	},
	buttons: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 },
	long: { blockSize: 240, minBlockSize: 120 },
	short: { blockSize: 120, minBlockSize: 72 },
	plain: {
		borderWidth: 0,
		width: "100%",
		textAlign: "start",
		font: "inherit",
		cursor: "pointer",
	},
})

const AboutMessage = UiSchema.TaggedEnum({
	Typed: { value: Schema.String },
	Restored: { text: Schema.String },
	ClickedSave: { text: Schema.String, was: Schema.String },
	ClickedDiscard: {},
	Leaving: { attempt: Router.Attempt },
	KeptEditing: {},
	Left: {},
	Settled: { reason: Schema.NullOr(Schema.String) },
})

/** What a person says of themselves, once for all of their bots. */
const AboutYou = Html.component({
	name: "AboutYou",
	props: Schema.Struct({ saved: Schema.String, before: Schema.NullOr(Schema.String) }),
	model: Schema.Struct({
		/** what was typed over what is saved; null for nothing typed */
		typed: Schema.NullOr(Schema.String),
		leaving: Leaving,
		asked: Asked,
	}),
	message: AboutMessage,
	restore: (model) => ({ ...model, asked: askedAtRest(model.asked), leaving: STAYING }),
	queries: { me: { query: GetMe, args: () => ({}) } },
}).make({
	init: () => ({ typed: null, leaving: STAYING, asked: IDLE }),
	subscriptions: ($) =>
		unsavedGuard(
			"about-you",
			unsavedOf($.props.saved, typedWords($.model.typed)),
			$.model.leaving,
			(attempt) => AboutMessage.Leaving({ attempt }),
		),
	update: ($, message) =>
		AboutMessage.match(message, {
			Typed: ({ value }) => $.evolve({ typed: value }),
			Restored: ({ text }) => $.evolve({ typed: text }),
			ClickedSave: ({ text, was }) =>
				isBusy($.model.asked)
					? $.model
					: $.evolve({ asked: BUSY }).run(
							SaveAboutMe.make({ text, was }).pipe(
								settledAs((reason) => AboutMessage.Settled({ reason })),
							),
						),
			ClickedDiscard: () => $.evolve({ typed: null, asked: IDLE }),
			Leaving: ({ attempt }) => $.evolve({ leaving: { _tag: "Asking", attempt } }),
			KeptEditing: () => $.evolve({ leaving: STAYING }),
			Left: () => {
				const left = leaveAsked($.model.leaving)
				return left === null ? $.model : $.evolve({ leaving: left.leaving }).run(left.retry)
			},
			Settled: ({ reason }) =>
				reason === null
					? $.evolve({ asked: IDLE, typed: null })
					: $.evolve({ asked: ended(reason) }),
		}),
	view: (h, model) => {
		const { saved, before } = h.props
		const text = model.typed ?? saved
		const unsaved = unsavedOf(saved, typedWords(model.typed))
		const failed = failureOf(model.asked)
		const busy = isBusy(model.asked)
		return h.form
			.attrs({ "aria-label": "About you", inert: busy ? "" : undefined, ...sx(styles.column) })
			.on("submit", AboutMessage.ClickedSave({ text, was: saved }))
			.children(
				FormField(
					h,
					{
						id: "about-you",
						label: "About you",
						hint: "For your own bots, and only when they talk with you: who you are, how you like to be answered. Nobody else sees it.",
					},
					(attrs) =>
						Textarea(h, { style: styles.short })
							.attrs({
								...attrs,
								maxLength: String(SHARED_TEXT_MOST),
								placeholder: "I run support from Lisbon. Short answers, please.",
							})
							.value(text)
							.on("input", ({ value }) => AboutMessage.Typed({ value })),
				),
				submitRow(h, {
					before: UnsavedText(h, {
						key: "unsaved:about-you",
						props: {
							draftKey: unsavedKey(h.queries.me, "about-you"),
							saved,
							typed: unsaved._tag === "Dirty" ? unsaved.typed : null,
							leaving: model.leaving,
						},
						onEmit: {
							Restored: ({ text: kept }) => AboutMessage.Restored({ text: kept }),
							KeptEditing: () => AboutMessage.KeptEditing(),
							Left: () => AboutMessage.Left(),
						},
					}),
					submit: Button(h, { size: "sm" })
						.attrs({
							type: "submit",
							"aria-label": "Save about you",
							disabled: busy || unsaved._tag !== "Dirty" ? "" : undefined,
						})
						.children(busy ? "Saving…" : "Save"),
					unsaved,
					letGo: KEPT,
					discard: AboutMessage.ClickedDiscard(),
					undo: AboutMessage.ClickedDiscard(),
					after:
						before !== null &&
						unsaved._tag !== "Dirty" &&
						Button(h, { size: "sm", emphasis: "ghost" })
							.attrs({ type: "button", disabled: busy ? "" : undefined })
							.on("click", AboutMessage.ClickedSave({ text: before, was: saved }))
							.children("Go back to what it was"),
				}),
				failed !== null && InlineNotice(h, { tone: "danger", text: failed }),
			)
	},
})

const PathField = Html.ref("SharedNotes.path", "input")

const NotesMessage = UiSchema.TaggedEnum({
	ClickedNote: { id: Schema.String },
	ClickedNew: { path: Schema.String },
	ClickedChange: { was: Words },
	/** what the note says now is read: a save writes over it */
	ClickedKeep: { now: Words },
	Typed: { field: Schema.Literals(["path", "text"]), value: Schema.String },
	ClickedSave: { writes: Schema.Boolean },
	ClickedArchive: { id: Schema.String, archived: Schema.Boolean },
	ClickedClose: {},
	ClickedUndo: { seq: Schema.Int },
	Answered: { id: Schema.String, yes: Schema.Boolean },
	Restored: { text: Schema.String },
	Leaving: { attempt: Router.Attempt },
	KeptEditing: {},
	Left: {},
	Settled: { reason: Schema.NullOr(Schema.String), then: Open },
})

/** What a line of a shared note's history did, in words. */
const didWords = (line: Change): string =>
	line.undoes !== null
		? "undid a change"
		: line.field === "created"
			? "wrote it"
			: line.field === "path"
				? "moved it"
				: line.field === "archived"
					? line.now === true
						? "put it away"
						: "brought it back"
					: "changed it"

/** The workspace's shared notes, what is proposed for them, and what the person says of themselves. */
export const SharedNotes = Html.component({
	name: "BotsSharedNotes",
	reads: { looking: lookingSource },
	props: Schema.Struct({}),
	model: Schema.Struct({ open: Open, leaving: Leaving, asked: Asked }),
	message: NotesMessage,
	restore: (model) => ({ ...model, asked: askedAtRest(model.asked), leaving: STAYING }),
	queries: {
		page: { query: SharedNotesOf, args: () => ({}) },
		note: {
			query: SharedNoteOf,
			args: ({ model }) =>
				model.open._tag === "Reading" || model.open._tag === "Changing"
					? { id: model.open.id }
					: undefined,
		},
		me: { query: GetMe, args: () => ({}) },
		people: { query: People, args: () => ({}) },
		bots: { query: Bots, args: () => ({}) },
		named: { query: BotNames, args: () => ({}) },
	},
}).make({
	init: () => ({ open: CLOSED, leaving: STAYING, asked: IDLE }),
	subscriptions: ($) =>
		unsavedGuard("shared-note", unsavedIn($.model.open), $.model.leaving, (attempt) =>
			NotesMessage.Leaving({ attempt }),
		),
	update: ($, message) => {
		const { open, asked } = $.model
		const then = (next: Open) => settledAs((reason) => NotesMessage.Settled({ reason, then: next }))
		// a press elsewhere never drops words typed here: they are saved or let go first
		const free = unsavedIn(open)._tag === "Clean" && !isBusy(asked)
		return NotesMessage.match(message, {
			ClickedNote: ({ id }) =>
				free ? $.evolve({ open: { _tag: "Reading", id }, asked: IDLE }) : $.model,
			ClickedNew: ({ path }) => {
				const words = { path, text: "" }
				return free
					? $.evolve({ open: { _tag: "Writing", was: words, words }, asked: IDLE }).run(
							HtmlCommand.focus(PathField, () => Component.noop),
						)
					: $.model
			},
			ClickedChange: ({ was }) =>
				open._tag === "Reading"
					? $.evolve({ open: { _tag: "Changing", id: open.id, was, words: was }, asked: IDLE })
					: $.model,
			ClickedKeep: ({ now }) =>
				open._tag === "Changing" ? $.evolve({ open: { ...open, was: now }, asked: IDLE }) : $.model,
			Typed: ({ field, value }) =>
				open._tag === "Changing" || open._tag === "Writing"
					? $.evolve({ open: { ...open, words: { ...open.words, [field]: value } } })
					: $.model,
			ClickedSave: ({ writes }) => {
				if (isBusy(asked) || (open._tag !== "Changing" && open._tag !== "Writing")) {
					return $.model
				}
				const words = { path: open.words.path.trim(), text: open.words.text }
				const wrong = wrongWith(words)
				if (wrong !== undefined) {
					return $.evolve({ asked: ended(wrong) })
				}
				const saving = $.evolve({ asked: BUSY })
				return !writes
					? saving.run(ProposeSharedNote.make({ words }).pipe(then(CLOSED)))
					: open._tag === "Writing"
						? saving.run(MakeSharedNote.make({ words }).pipe(then(CLOSED)))
						: saving.run(
								SaveSharedNote.make({ change: { id: open.id, was: open.was, to: words } }).pipe(
									then({ _tag: "Reading", id: open.id }),
								),
							)
			},
			ClickedArchive: ({ id, archived }) =>
				isBusy(asked)
					? $.model
					: $.evolve({ asked: BUSY }).run(
							ArchiveSharedNote.make({ id, archived }).pipe(then({ _tag: "Reading", id })),
						),
			ClickedClose: () =>
				$.evolve({
					open: open._tag === "Changing" ? { _tag: "Reading", id: open.id } : CLOSED,
					asked: IDLE,
				}),
			ClickedUndo: ({ seq }) =>
				isBusy(asked)
					? $.model
					: $.evolve({ asked: BUSY }).run(UndoChange.make({ seq }).pipe(then(open))),
			Answered: ({ id, yes }) =>
				isBusy(asked)
					? $.model
					: $.evolve({ asked: BUSY }).run(AnswerSharedNote.make({ id, yes }).pipe(then(open))),
			Restored: ({ text }) => {
				if (open._tag === "Changing") {
					const edit = Option.getOrUndefined(readEdit(text))
					return edit?.id === open.id && textOf(edit.words) !== textOf(open.was)
						? $.evolve({ open: edit })
						: $.model
				}
				return Option.match(readKept(text), {
					onNone: () => $.model,
					onSome: ([path, words]) =>
						open._tag === "Closed"
							? $.evolve({
									open: {
										_tag: "Writing",
										was: { path: "", text: "" },
										words: { path, text: words },
									},
								})
							: $.model,
				})
			},
			Leaving: ({ attempt }) => $.evolve({ leaving: { _tag: "Asking", attempt } }),
			KeptEditing: () => $.evolve({ leaving: STAYING }),
			Left: () => {
				const left = leaveAsked($.model.leaving)
				return left === null ? $.model : $.evolve({ leaving: left.leaving }).run(left.retry)
			},
			Settled: ({ reason, then: next }) =>
				reason === null
					? $.evolve({ asked: IDLE, open: next })
					: $.evolve({ asked: ended(reason) }),
		})
	},
	view: (h, model) => {
		const { open } = model
		const page = Option.getOrNull(stillOpen(h.queries.page))
		const me = Option.getOrNull(stillOpen(h.queries.me))?.email
		const actors = actorsOf(h.queries.people, h.queries.bots, h.queries.named)
		const read = Option.getOrNull(stillOpen(h.queries.note))
		const failed = failureOf(model.asked)
		const busy = isBusy(model.asked) ? "" : undefined
		const unsaved = unsavedIn(open)
		const looking = lookingOf(h)
		const writes = page?.writes === true
		const writer = page?.writer ?? ""
		// what the note being changed says now, where that is neither what it said when this began nor
		// what is typed: the words of one's own save arrive before its answer does
		const now =
			open._tag === "Changing" && read?.note.id === open.id ? wordsOf(read.note) : undefined
		const movedOn =
			open._tag === "Changing" &&
			now !== undefined &&
			![textOf(open.was), textOf(open.words)].includes(textOf(now))
		const form = (words: Words, label: string) =>
			h.form
				.attrs({ "aria-label": label, inert: busy, ...sx(styles.open) })
				.on("submit", NotesMessage.ClickedSave({ writes }))
				.children(
					FormField(h, { id: "shared-note-path", label: "Path" }, (attrs) =>
						Input(h, { size: "sm" })
							.ref(PathField)
							.attrs({
								...attrs,
								maxLength: "120",
								placeholder: RULES_NOTE,
								// a proposal is for a note by its path: another path would be another note
								readOnly: !writes && open._tag === "Changing" ? "" : undefined,
							})
							.value(words.path)
							.on("input", ({ value }) => NotesMessage.Typed({ field: "path", value })),
					),
					FormField(h, { id: "shared-note-text", label: "What every bot should know" }, (attrs) =>
						Textarea(h, { style: styles.long })
							.attrs({ ...attrs, maxLength: String(SHARED_TEXT_MOST) })
							.value(words.text)
							.on("input", ({ value }) => NotesMessage.Typed({ field: "text", value })),
					),
					submitRow(h, {
						submit: Button(h, { size: "sm" })
							.attrs({ type: "submit", disabled: busy })
							.children(busy === "" ? "Sending…" : writes ? "Save note" : `Propose to ${writer}`),
						unsaved,
						letGo: KEPT,
						// its Cancel lets the words go, said Discard once they changed
						discard: null,
						undo: NotesMessage.ClickedClose(),
						after: Button(h, { size: "sm", emphasis: "ghost" })
							.attrs({ type: "button" })
							.on("click", NotesMessage.ClickedClose())
							.children(unsaved._tag === "Dirty" ? "Discard" : "Cancel"),
					}),
				)
		const reading = (note: SharedNote, history: ReadonlyArray<ChangeOffered>) => {
			return h.section.attrs({ "aria-label": note.path, ...sx(styles.open) }).children(
				h.h2.attrs(sx(styles.title)).children(note.path),
				h.p.attrs(sx(styles.text)).children(note.text),
				h.div.attrs(sx(styles.buttons)).children(
					!looking &&
						!note.archived &&
						Button(h, { size: "sm", emphasis: "ghost" })
							.on("click", NotesMessage.ClickedChange({ was: wordsOf(note) }))
							.children(writes ? "Change" : "Propose a change"),
					writes &&
						Button(h, { size: "sm", emphasis: "ghost" })
							.attrs({ disabled: busy })
							.on("click", NotesMessage.ClickedArchive({ id: note.id, archived: !note.archived }))
							.children(note.archived ? "Bring back" : "Put away"),
					Button(h, { size: "sm", emphasis: "ghost" })
						.on("click", NotesMessage.ClickedClose())
						.children("Close"),
				),
				h.ul.attrs({ "aria-label": "Its changes", ...sx(part.list) }).children(
					history
						.toSorted((a, b) => b.seq - a.seq)
						.map((line) =>
							h.li
								.key(String(line.seq))
								.attrs(sx(styles.buttons))
								.children(
									h.span
										.attrs(sx(part.hint))
										.children(`${actorName(actors, line)} ${didWords(line)}`),
									writes &&
										line.field !== "created" &&
										line.undoes === null &&
										line.undo &&
										Button(h, { size: "sm", emphasis: "ghost" })
											.attrs({
												"aria-label": `Undo: ${actorName(actors, line)} ${didWords(line)}`,
												disabled: busy,
											})
											.on("click", NotesMessage.ClickedUndo({ seq: line.seq }))
											.children("Undo"),
								),
						),
				),
			)
		}
		const proposed = (proposal: SharedProposal) => {
			const { id, path } = proposal
			const mine = proposal.person === me
			const from = actorName(actors, { by: proposal.by, for: proposal.person })
			const standing = !proposal.sent
				? `${from} proposes this for every bot here. Send it on, and ${writer} reads it with your name.`
				: writes
					? `${from} proposes this for every bot here.`
					: `Waits for ${writer}.`
			return h.li
				.key(id)
				.attrs(sx(styles.open))
				.children(
					h.h3.attrs(sx(styles.title)).children(path),
					h.p.attrs(sx(part.hint)).children(standing),
					proposal.outside &&
						InlineNotice(h, {
							tone: "warning",
							text: "The bot had read words from outside the team. Read all of this first: every bot does what it says.",
						}),
					proposal.was === null
						? h.p.attrs(sx(styles.text)).children(proposal.text)
						: InlineDiff(h, {
								before: proposal.was,
								after: proposal.text,
								label: `What would change in ${path}`,
							}),
					h.div.attrs(sx(styles.buttons)).children(
						!looking &&
							(writes || !proposal.sent) &&
							Button(h, { size: "sm" })
								.attrs({
									"aria-label": proposal.sent ? `Add ${path}` : `Send on ${path}`,
									disabled: busy,
								})
								.on("click", NotesMessage.Answered({ id, yes: true }))
								.children(proposal.sent ? "Add" : `Send to ${writer}`),
						!looking &&
							Button(h, { size: "sm", emphasis: "ghost" })
								.attrs({
									"aria-label": `${mine && !writes ? "Take back" : "Dismiss"} ${path}`,
									disabled: busy,
								})
								.on("click", NotesMessage.Answered({ id, yes: false }))
								.children(mine && !writes ? "Take back" : "Dismiss"),
					),
				)
		}
		const listed = (label: string, notes: ReadonlyArray<SharedNoteLine>) =>
			h.ul.attrs({ "aria-label": label, ...sx(part.list) }).children(
				notes.map((note) =>
					h.li.key(note.id).children(
						h.button
							.attrs({ type: "button", ...sx(part.row, part.listRow, styles.plain) })
							.on("click", NotesMessage.ClickedNote({ id: note.id }))
							.children(
								h.span.attrs(sx(part.listName)).children(note.path),
								h.span.attrs(sx(part.listNote)).children(note.first),
							),
					),
				),
			)
		const inUse = page?.notes.filter((note) => !note.archived) ?? []
		const away = page?.notes.filter((note) => note.archived) ?? []
		const hasRules = inUse.some((note) => note.path === RULES_NOTE)
		return Page(
			h,
			{
				trail: [{ label: "Your bots", href: AppRoute.BotsYours.href() }, { label: "Shared notes" }],
			},
			PageColumn(
				h,
				{},
				h.div.attrs(sx(part.body, styles.column)).children(
					h.p.attrs(sx(part.hint)).children(LEDE),
					page !== null &&
						!writes &&
						!looking &&
						h.p
							.attrs(sx(part.hint))
							.children(`An admin adds them: ask ${writer}. Or propose one, or ask a bot to.`),
					UnsavedText(h, {
						key: "unsaved:shared-note",
						props: {
							draftKey: unsavedKey(
								h.queries.me,
								open._tag === "Changing" ? `shared-note:${open.id}` : "shared-note",
							),
							saved: textOf(
								open._tag === "Changing" || open._tag === "Writing"
									? open.was
									: { path: "", text: "" },
							),
							typed:
								unsaved._tag === "Clean"
									? null
									: open._tag === "Changing"
										? JSON.stringify(open)
										: unsaved.typed,
							leaving: model.leaving,
						},
						onEmit: {
							Restored: ({ text }) => NotesMessage.Restored({ text }),
							KeptEditing: () => NotesMessage.KeptEditing(),
							Left: () => NotesMessage.Left(),
						},
					}),
					failed !== null && InlineNotice(h, { tone: "danger", text: failed, comesIntoView: true }),
					page !== null &&
						page.proposals.length > 0 &&
						h.ul
							.attrs({ "aria-label": "Proposed", ...sx(part.list, styles.column) })
							.children(page.proposals.map(proposed)),
					page !== null &&
						!looking &&
						h.div.attrs(sx(styles.buttons)).children(
							Button(h, { size: "sm" })
								.on("click", NotesMessage.ClickedNew({ path: hasRules ? "" : RULES_NOTE }))
								.children(writes ? "New note" : "Propose a note"),
						),
					open._tag === "Writing" && form(open.words, "New shared note"),
					open._tag === "Changing" &&
						movedOn &&
						ChangedUnder(h, {
							was: `${open.was.path}\n${open.was.text}`,
							now: `${now.path}\n${now.text}`,
							onKeep: NotesMessage.ClickedKeep({ now }),
						}),
					open._tag === "Changing" && form(open.words, `Change ${open.was.path}`),
					open._tag === "Reading" &&
						(read === null || read.note.id !== open.id
							? notRead(h, h.queries.note)
							: reading(read.note, read.history)),
					notRead(h, h.queries.page) ??
						(inUse.length === 0
							? h.p
									.attrs(sx(part.empty))
									.children(`None yet. Begin with ${RULES_NOTE}: what every bot here must do.`)
							: listed("Shared notes", inUse)),
					away.length > 0 && h.p.attrs(sx(part.hint)).children("Put away: no bot reads these."),
					away.length > 0 && listed("Put away", away),
					page !== null &&
						!looking &&
						AboutYou(h, {
							key: "about-you",
							props: { saved: page.about.text, before: page.about.before },
						}),
				),
			),
		)
	},
})
