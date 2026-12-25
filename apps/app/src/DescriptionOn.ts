import type { File } from "@kira/board/Files"
import {
	docsNamed,
	issuesNamed,
	menuMoved,
	NameMenu,
	namingWith,
	OFFERED_FIRST,
	offeredIn,
} from "./Naming.ts"
import * as stylex from "@stylexjs/stylex"
import { Effect, Option, Schema, Stream } from "effect"
import { Command, Component, Router, Subscription, UiSchema } from "effect/ui"
import { Html, HtmlCommand, HtmlKeyboard } from "effect/ui/html"
import { descriptionChange, withStored, withTicked } from "./DescriptionBlocks.ts"
import { FilesOn } from "./FilesOn.ts"
import { uploaded, withoutUploading, withUploading } from "./PastedPictures.ts"
import {
	Docs,
	EditIssue,
	EditProject,
	failureText,
	FilesOf,
	GetMe,
	Issues,
	People,
	peopleOf,
	prefixShown,
	Projects,
} from "./Kira.ts"
import { unreached } from "./kira/Client.ts"
import type { Failure } from "./kira/Client.ts"
import { Brought } from "./kira/DesignPictures.ts"
import { ReadMarkdown } from "./ReadMarkdown.ts"
import { bringWebPictures, filesBrought, webPicturesTyped } from "./WebPictures.ts"
import {
	KeepDraft,
	keptDraftLayer,
	KeptWords,
	ReadKeptWords,
} from "./ui/uicontext/components/KeptDraft.ts"
import { record } from "./RecordPage.ts"
import {
	leavePrompt,
	SAVE_AT_MOST,
	NOT_SAVED,
	SAVED,
	SAVING,
	saveAfterPause,
	saveAtMost,
	savedFades,
} from "./SaveAfterPause.ts"
import { whenHidden, whenLeaving } from "./WhenHidden.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { only } from "./ui/uicontext/components/Emit.ts"
import { InlineNotice } from "./ui/uicontext/components/InlineNotice.ts"
import { quiet } from "./QuietRow.ts"
import { editor } from "./ui/uicontext/components/editor.stylex.ts"
import { insertNamed } from "./ui/uicontext/components/Mention.ts"
import { MentionMenu, namingField } from "./ui/uicontext/components/MentionMenu.ts"
import { color, font } from "./ui/uicontext/components/tokens.stylex.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import { tidied, wrapped } from "./ui/uicontext/components/TextMarks.ts"
import { stillOpen } from "./StillOpen.ts"

// a description reads at the size it is typed at, not a document's
const readType = stylex.createTheme(editor, { body: "15px" })

const styles = stylex.create({
	field: { fontSize: font.prose, lineHeight: 1.6, minHeight: 120 },
	read: { minHeight: 120, cursor: "text", outline: "none" },
	// in a row of small controls the description reaches down over the gap below it, so a click
	// anywhere between its words and the next part edits it and is not lost to the page's keys
	reach: { paddingBlockEnd: 20, marginBlockEnd: -20 },
	// the description and the files are two parts of the page: its own spacing sets them apart
	parts: { display: "contents" },
	met: { display: "flex", flexDirection: "column", gap: 8 },
	failed: { minWidth: 0 },
	// the text and its dim "Saved", which sits just under the text's end and moves nothing
	text: { position: "relative", minWidth: 0 },
	saved: {
		position: "absolute",
		insetBlockStart: "100%",
		insetInlineEnd: 0,
		margin: 0,
		fontSize: font.base,
		color: color.muted,
		pointerEvents: "none",
	},
	metChoices: { display: "flex", gap: 8 },
})

const Stored = Schema.Struct({ id: Schema.String, name: Schema.String, type: Schema.String })

/** The record the description is of: an issue's write names its number too. */
const DescribedRecord = Schema.Union([
	Schema.TaggedStruct("Issue", { id: Schema.String, number: Schema.Int }),
	Schema.TaggedStruct("Project", { id: Schema.String }),
])
type DescribedRecord = typeof DescribedRecord.Type

const homeTypeOf = (home: DescribedRecord): "issue" | "project" =>
	home._tag === "Issue" ? "issue" : "project"

const DescriptionMessage = UiSchema.TaggedEnum({
	Began: {},
	/** the page sent the reader here from its title: the field opens with the caret at its start */
	Started: {},
	Typed: { text: Schema.String, caret: Schema.NullOr(Schema.Int) },
	MovedCaret: { caret: Schema.NullOr(Schema.Int) },
	/** Mod+B, Mod+I or Mod+K with this selected: its marks written around it, or taken off */
	PressedMark: {
		mark: Schema.Literals(["bold", "italic", "link"]),
		start: Schema.Int,
		end: Schema.Int,
	},
	Left: {},
	/** a to-do's box was pressed while reading: its line is ticked, or not, and saved */
	Ticked: { nth: Schema.Int, checked: Schema.Boolean },
	/** typing paused, or the page was hidden: what is typed is saved now */
	SaveDue: {},
	/** a move to another page, held until what is typed is saved */
	Leaving: { attempt: Router.Attempt },
	/** the words kept changed under what was typed: the reader's go in their place, or are let go */
	KeptMine: {},
	TookTheirs: {},
	/**
	 * the board's answer to what was sent: null when it was kept, else why not. `again` says the
	 * write may be tried again as it is: its answer was lost on the way (it may or may not have
	 * been kept), or the board held other words than the write was made over.
	 */
	Settled: {
		reason: Schema.NullOr(Schema.String),
		again: Schema.Boolean,
		/** the board gave no answer: it is asked until it does, however long that takes */
		unreached: Schema.Boolean,
	},
	/** a refused write that may be tried again waited long enough: it goes again, over what the board holds */
	AgainDue: {},
	/** the page was hidden with writes on their way: what is typed over them goes now, whatever is waiting */
	HiddenWhileSaving: {},
	/** the page says it is going (closed, reloaded, left): what the box holds goes now, to outlive it */
	PageLeaving: {},
	/** the person is known: the words kept for this record, if any, are read */
	KeyKnown: {},
	/** words kept in this tab from before a reload, that the board never took */
	Recalled: { draft: Schema.NullOr(KeptWords) },
	ClickedRetry: {},
	/** "Saved" has been said long enough */
	SavedFaded: {},
	/** pictures were pasted: their lines go in at the caret now, and are the pictures once stored */
	Adding: {
		request: Schema.String,
		pictures: Schema.Array(Schema.Struct({ index: Schema.Int, name: Schema.String })),
	},
	Attached: { request: Schema.String, files: Schema.Array(Stored) },
	/** the pictures of other sites the reader put in, each kept as a file of the record's or not */
	BroughtPictures: { brought: Schema.Array(Brought) },
	/** the pictures of a paste did not go up: their lines go */
	Refused: { request: Schema.String },
	/** Down or Up in what an "@" or "#" offers: the one lit moves by this much */
	MovedMention: { by: Schema.Int },
	/** Enter, Tab or a press on one of them: its words go in where the mark was typed */
	PickedMention: { index: Schema.Int },
	/** Escape: the list is put away until more is typed */
	DismissedMention: {},
})

/** Whether the field is open for typing, and where its caret is, for a picture to go. */
const Field = Schema.Union([
	Schema.TaggedStruct("Reading", {}),
	Schema.TaggedStruct("Editing", { caret: Schema.NullOr(Schema.Int) }),
])
type Field = typeof Field.Type
const READING: Field = { _tag: "Reading" }

/** What is being named at the caret of `shown`, while the field is open and its list is not put away. */
const namingNow = (model: { readonly field: Field; readonly menu: NameMenu }, shown: string) =>
	model.field._tag === "Editing" ? namingWith(model.menu, shown, model.field.caret) : null

/**
 * How what the reader typed stands with the board. `from` is the description kept when the
 * typing began: what is typed was typed over it.
 *
 * - `Clean`: nothing typed that is not kept; the field shows the description kept.
 * - `Dirty`: typed and not sent yet. It goes once typing pauses, the field is left, the page is
 *   hidden, or the reader moves to another page.
 * - `Saving`: sent, and its answer not in. `sent` is the last of what was sent and `waiting` how many
 *   writes are not answered. `typed` is what was typed since, which goes as `Dirty` does, over the
 *   write before it, without waiting for that one to be answered.
 * - `Saved`: the last of it was kept; "Saved" is said for a moment.
 * - `Failed`: the board did not keep it: the words stay, with why, until retry or resolution.
 */
const Save = Schema.Union([
	Schema.TaggedStruct("Clean", {}),
	Schema.TaggedStruct("Dirty", { typed: Schema.String, from: Schema.String }),
	Schema.TaggedStruct("Saving", {
		sent: Schema.String,
		from: Schema.String,
		typed: Schema.NullOr(Schema.String),
		/** how many writes are sent and not answered: each goes over the one before it */
		waiting: Schema.Int.pipe(Schema.withDecodingDefaultKey(Effect.succeed(1))),
		/** a write was refused while others were on their way: once they are all answered, it is said, or tried again */
		owed: Schema.NullOr(
			Schema.Struct({
				reason: Schema.String,
				again: Schema.Boolean,
				unreached: Schema.optional(Schema.Boolean),
			}),
		).pipe(Schema.withDecodingDefaultKey(Effect.succeed(null))),
	}),
	Schema.TaggedStruct("Saved", {}),
	Schema.TaggedStruct("Failed", {
		typed: Schema.String,
		from: Schema.NullOr(Schema.String),
		reason: Schema.String,
		/** the write may be tried again as it is: it goes by itself, a little later */
		again: Schema.Boolean.pipe(Schema.withDecodingDefaultKey(Effect.succeed(false))),
		/** the board was not reached: it goes by itself until it is */
		unreached: Schema.optional(Schema.Boolean),
	}),
])
type Save = typeof Save.Type
const CLEAN: Save = { _tag: "Clean" }

/** The words the reader has that the board may not: typed, on their way, or refused. */
const heldOf = (save: Save): string | null => {
	switch (save._tag) {
		case "Clean":
		case "Saved": {
			return null
		}
		case "Dirty":
		case "Failed": {
			return save.typed
		}
		case "Saving": {
			return save.typed ?? save.sent
		}
	}
}

/**
 * Someone else changed the description while this reader was typing in it: what they typed was
 * typed over words that are no longer the ones kept. Writing it would replace the other's whole.
 */
const metOthers = (save: Save, kept: string, mine: ReadonlyArray<string> = []): boolean =>
	(save._tag === "Dirty" || save._tag === "Failed") &&
	save.from !== kept &&
	save.typed !== kept &&
	// words this page wrote itself, whose answer was lost, are not another's
	!mine.includes(kept)

/** Said while the reader's words and someone else's newer ones are both there. */
export const DESCRIPTION_MET =
	"This description changed while you were typing. Your words are here and not saved: saving them replaces the other change."

/** Said when the board did not keep what was typed: the words stay in the field. */
export const descriptionFailed = (reason: string) => `Couldn't save the description. ${reason}`

const FieldRef = Html.ref("DescriptionOn.field", "textarea")

/** What starts or makes an edit: none of it is taken while the record is archived. */
const EDITS: ReadonlySet<(typeof DescriptionMessage.Type)["_tag"]> = new Set([
	"Started",
	"Began",
	"Typed",
	"PressedMark",
	"Attached",
	"BroughtPictures",
	"Ticked",
])

/**
 * The mark keys of the field, as one table: the field binds each row and the keys sheet lists it.
 * The field claims the key, so ⌘B does not hide the sidebar here and ⌘K does not open Search.
 */
export const DESCRIPTION_MARKS = [
	{ key: "b", mark: "bold", does: "Bold" },
	{ key: "i", mark: "italic", does: "Italic" },
	{
		key: "k",
		mark: "link",
		does: "Make a link of the words picked, or an empty one; Search stays closed",
	},
] as const

const markKeys = HtmlKeyboard.shortcuts(
	DESCRIPTION_MARKS.map(({ key, mark }) => ({ key, mod: true, whileTyping: true, message: mark })),
)

/** The write of a record's description, from the one the reader saw to what they typed. */
/** What is said of words kept in this tab that the board never took. */
const NEVER_KEPT = "These words were not saved before this page was closed."

/** The words kept in this tab under `key`, as a message. */
const recall = (key: string) =>
	ReadKeptWords.make({ key }).pipe(Command.map((draft) => DescriptionMessage.Recalled({ draft })))

/** How long a write that may be tried again waits, and how many refusals it is tried after by itself. */
const RETRY_AFTER = 2000
const RETRIES_MOST = 8

/**
 * Whether a write not kept goes again by itself. SEEN: each try while offline counted as a refusal,
 * so after 16 seconds the words were never sent, though the person was back and told they would be.
 */
const goesAgain = (save: Save, retries: number): boolean =>
	save._tag === "Failed" && save.again && (save.unreached === true || retries < RETRIES_MOST)

const write = (home: DescribedRecord, was: string, to: string) => {
	const settled = Command.match({
		onSuccess: () => DescriptionMessage.Settled({ reason: null, again: false, unreached: false }),
		onFailure: (failure: typeof Failure.Type) =>
			DescriptionMessage.Settled({
				reason: failureText(failure),
				// a board that could not be reached may have kept it; one that held other words than
				// the write was made over may be holding this page's own earlier words
				again: failure._tag !== "Refused" || failure.tag === "Changed",
				unreached: unreached(failure),
			}),
	})
	return home._tag === "Issue"
		? EditIssue.make({ id: home.id, number: home.number, field: "description", was, to }).pipe(
				settled,
			)
		: EditProject.make({ id: home.id, field: "description", was, to }).pipe(settled)
}

/**
 * A record's description and its files. The description is the text its writer typed and is
 * kept that way: it is edited as plain text, and drawn as markdown only while nobody is editing
 * it. What is typed is saved once typing pauses, and at once when the field is left, the page is
 * hidden or the reader moves to another page (which waits for it); a reload asks first. A save
 * that fails leaves the words in the field, with why and Retry. A picture pasted or dropped while
 * editing is stored with the record's files and named in the text at the caret.
 */
const DescriptionShown = Html.component({
	name: "DescriptionOn",
	props: Schema.Struct({
		home: DescribedRecord,
		text: Schema.String,
		/** in a row of small controls: the text is a line of its own, the files one control until there are some */
		quiet: Schema.optional(Schema.Boolean),
		/**
		 * How many times the page has sent the reader here from its title (Enter there). Each one
		 * opens the description with the caret at its start.
		 */
		starts: Schema.optional(Schema.Int),
		/** the record is archived: its description is drawn, and nothing starts editing it or adds to it */
		readOnly: Schema.optional(Schema.Boolean),
		/** where words the board refused are kept in this tab, for a reload (see Drafts.ts); none until the person is known */
		draftKey: Schema.optional(Schema.String),
	}),
	// a page kept in the browser's history by an earlier build has none of these: read, nothing typed
	model: Schema.Struct({
		field: Field.pipe(Schema.withDecodingDefaultKey(Effect.succeed(READING))),
		save: Save.pipe(Schema.withDecodingDefaultKey(Effect.succeed(CLEAN))),
		/** a move to another page that waits for what is typed to be saved */
		leaving: Schema.NullOr(Router.Attempt).pipe(
			Schema.withDecodingDefaultKey(Effect.succeed(null)),
		),
		menu: NameMenu.pipe(Schema.withDecodingDefaultKey(Effect.succeed(OFFERED_FIRST))),
		/** the words this page has sent since it was last clean: the board holding one is this page's own doing */
		mine: Schema.Array(Schema.String).pipe(Schema.withDecodingDefaultKey(Effect.succeed([]))),
		/** how many times a refused write has been tried again by itself since one was kept */
		retries: Schema.Int.pipe(Schema.withDecodingDefaultKey(Effect.succeed(0))),
	}),
	message: DescriptionMessage,
	queries: {
		people: { query: People, args: () => ({}) },
		me: { query: GetMe, args: () => ({}) },
		// what an "@" or "#" before the caret names, while the field is open
		mentioned: {
			query: Issues,
			args: ({ props, model }) =>
				issuesNamed(namingNow(model, heldOf(model.save) ?? props.text)?.query ?? null),
			debounce: "150 millis",
		},
		docs: {
			query: Docs,
			args: ({ props, model }) =>
				docsNamed(namingNow(model, heldOf(model.save) ?? props.text)?.query ?? null),
		},
		projects: {
			query: Projects,
			args: ({ props, model }) =>
				namingNow(model, heldOf(model.save) ?? props.text) === null ? undefined : {},
		},
		files: {
			query: FilesOf,
			args: ({ props }) => ({ homeType: homeTypeOf(props.home), home: props.home.id }),
		},
	},
}).make({
	init: ($) => {
		const first = {
			field: READING,
			save: CLEAN,
			leaving: null,
			menu: OFFERED_FIRST,
			mine: [],
			retries: 0,
		} as const
		return $.props.draftKey === undefined ? first : $.set(first).run(recall($.props.draftKey))
	},
	onPropsChange: (props, previous) =>
		(props.starts ?? 0) !== (previous.starts ?? 0)
			? DescriptionMessage.Started()
			: props.draftKey !== previous.draftKey && props.draftKey !== undefined
				? DescriptionMessage.KeyKnown()
				: undefined,
	subscriptions: ($) => {
		const save = $.model.save
		const waiting = !metOthers(save, $.props.text, $.model.mine)
		// words typed over a write on its way: they go on their own clock, not when it is answered
		const behind =
			save._tag === "Saving" && save.typed !== null && save.typed !== save.sent ? save.typed : null
		return [
			behind !== null &&
				saveAfterPause("description-save-behind", behind, () => DescriptionMessage.SaveDue()),
			behind !== null &&
				saveAtMost("description-save-behind-at-most", SAVE_AT_MOST, () =>
					DescriptionMessage.SaveDue(),
				),
			behind !== null && whenHidden(DescriptionMessage.HiddenWhileSaving()),
			// one wait, started over at each key: the words go when typing pauses
			save._tag === "Dirty" &&
				waiting &&
				save.typed !== $.props.text &&
				saveAfterPause("description-save", save.typed, () => DescriptionMessage.SaveDue()),
			// and typing that never pauses is written as it goes: one wait for the whole run
			save._tag === "Dirty" &&
				waiting &&
				saveAtMost("description-save-at-most", SAVE_AT_MOST, () => DescriptionMessage.SaveDue()),
			// and at once when the reader looks away or closes the page
			save._tag === "Dirty" && waiting && whenHidden(DescriptionMessage.SaveDue()),
			// and the page closed or reloaded says so with no hide before it: the box's words go then too
			heldOf(save) !== null &&
				whenLeaving("description-page-leaving", DescriptionMessage.PageLeaving()),
			// a write that may be tried again goes by itself, over what the board holds by then
			goesAgain(save, $.model.retries) &&
				waiting &&
				Subscription.make(`description-again:${$.model.retries}`, "", () =>
					Stream.fromEffect(Effect.sleep(`${RETRY_AFTER} millis`)).pipe(
						Stream.map(() => DescriptionMessage.AgainDue()),
					),
				),
			// a move to another page waits until the words are kept
			(save._tag === "Dirty" || save._tag === "Saving") &&
				Router.blocked(`description:${$.props.home.id}`, (attempt) =>
					DescriptionMessage.Leaving({ attempt }),
				),
			// and a reload or a closed tab is asked about, while it would lose words
			heldOf(save) !== null && Subscription.make("description-leave-prompt", "", () => leavePrompt),
			save._tag === "Saved" &&
				savedFades("description-saved", () => DescriptionMessage.SavedFaded()),
		]
	},
	update: ($, message) => {
		/** The move held for the words, let go on to where it was going. */
		const goOn = (leaving: typeof $.model.leaving) =>
			leaving === null
				? $.evolve({ leaving: null })
				: $.evolve({ leaving: null }).run(
						Router.Retry.make({ attempt: leaving }).pipe(Command.asNoop),
					)
		/** Keeps these words in this tab for a reload, or lets them go (none): nothing before the person is known. */
		const keeping = (text: string, refusal?: (typeof KeptWords.Type)["refusal"]) =>
			$.props.draftKey === undefined
				? []
				: [
						KeepDraft.make({
							key: $.props.draftKey,
							text,
							...(refusal === undefined ? {} : { refusal }),
						}),
					]
		/**
		 * Sends what the reader holds, typed or refused; `leaving` is a move that waits on it. One
		 * write at a time: words typed while one is on its way go after it. Nothing held, or the
		 * words already kept, and nothing goes.
		 */
		const sendHeld = (
			held: { readonly typed: string; readonly from: string | null },
			leaving: typeof $.model.leaving,
			// what the write is made over: the words kept now, or, for words typed over a write just
			// answered, what that write made them: another's words in between are then refused, not
			// written over
			was: string = $.props.text,
		) => {
			const change = descriptionChange(was, held.typed)
			return change === undefined
				? goOn(leaving)
						.evolve({ save: CLEAN })
						.run(...keeping(""))
				: $.evolve({
						save: {
							_tag: "Saving",
							sent: change,
							from: held.from ?? was,
							typed: null,
							waiting: 1,
							owed: null,
						},
						leaving,
						mine: [...$.model.mine, change],
					}).run(write($.props.home, was, change))
		}
		/**
		 * What was typed while writes are on their way goes now, over the last of them: it does not
		 * wait for their answers, so a slow board does not stretch the time words go unsent, and a
		 * page hidden with a write on its way still sends what was typed after it. Another's words
		 * in between are not written over: the board refuses a write whose `was` is not what it holds.
		 */
		const pipeline = (leaving: typeof $.model.leaving = $.model.leaving, hidden = false) => {
			const stay = $.evolve({ leaving })
			const save = $.model.save
			if (save._tag !== "Saving" || save.typed === null || save.typed === save.sent) {
				return stay
			}
			// not while a write was refused (they would be refused too: they are made over it); once the
			// page is hidden they go whatever is waiting, as best they can
			if (!hidden && save.owed !== null) {
				return stay
			}
			const change = descriptionChange(save.sent, save.typed)
			return change === undefined
				? stay
				: stay
						.evolve({
							save: { ...save, sent: change, typed: null, waiting: save.waiting + 1 },
							mine: [...$.model.mine, change],
						})
						.run(write($.props.home, save.sent, change))
		}
		const send = (leaving: typeof $.model.leaving = $.model.leaving) => {
			const save = $.model.save
			switch (save._tag) {
				case "Saving": {
					return pipeline(leaving)
				}
				case "Clean":
				case "Saved": {
					return goOn(leaving)
				}
				case "Dirty":
				case "Failed": {
					return sendHeld(save, leaving)
				}
			}
		}
		/** What the "@" or "#" just before the caret offers: none when nothing is being named. */
		const offered = () =>
			offeredIn(
				$.queries,
				peopleOf($.queries.people),
				namingNow($.model, heldOf($.model.save) ?? $.props.text),
			)
		/** What the reader holds now is `typed`, over the description kept when they began. */
		const typedTo = (typed: string, caret: number | null) => {
			const save = $.model.save
			const field: Field = { _tag: "Editing", caret }
			if (save._tag === "Saving") {
				return $.evolve({ field, save: { ...save, typed } })
			}
			if (typed === $.props.text) {
				return $.evolve({ field, save: CLEAN }).run(...keeping(""))
			}
			if (save._tag === "Failed") {
				const { from, reason } = save
				const next: Save =
					from === null || !save.again || metOthers(save, $.props.text, $.model.mine)
						? { ...save, typed, again: false }
						: { _tag: "Dirty", typed, from }
				return $.evolve({ field, save: next }).run(...keeping(typed, { from, reason }))
			}
			return $.evolve({
				field,
				save: { _tag: "Dirty", typed, from: save._tag === "Dirty" ? save.from : $.props.text },
			})
		}
		/** Typing paused, the field was left, or the page hidden: words typed go, unless they met another's. */
		const flush = () =>
			$.model.save._tag === "Dirty" && !metOthers($.model.save, $.props.text, $.model.mine)
				? send()
				: pipeline()
		// an archived record's description takes no edit: nothing opens it, types in it or adds to it
		if ($.props.readOnly === true && EDITS.has(message._tag)) {
			return $.evolve({})
		}
		return DescriptionMessage.match(message, {
			Started: () =>
				($.model.field._tag === "Editing"
					? $.evolve({})
					: $.evolve({ field: { _tag: "Editing", caret: 0 } })
				)
					.run(HtmlCommand.focus(FieldRef, () => Component.noop))
					.run(HtmlCommand.select(FieldRef, () => Component.noop, { start: 0 })),
			// pressed anywhere in it: the caret goes after its last word, where more is written
			Began: () => {
				if ($.model.field._tag !== "Reading") {
					return $.evolve({})
				}
				const end = (heldOf($.model.save) ?? $.props.text).length
				return $.evolve({ field: { _tag: "Editing", caret: end } })
					.run(HtmlCommand.focus(FieldRef, () => Component.noop))
					.run(HtmlCommand.select(FieldRef, () => Component.noop, { start: end }))
			},
			PressedMark: ({ mark, start, end }) => {
				if ($.model.field._tag !== "Editing") {
					return $.evolve({})
				}
				const next = wrapped(heldOf($.model.save) ?? $.props.text, start, end, mark)
				return typedTo(next.text, next.end).run(
					HtmlCommand.select(FieldRef, () => Component.noop, {
						start: next.start,
						end: next.end,
					}),
				)
			},
			Typed: ({ text: typed, caret }) => {
				const next = typedTo(typed, caret).evolve({ menu: OFFERED_FIRST })
				const put = webPicturesTyped(heldOf($.model.save) ?? $.props.text, typed)
				return put.length === 0
					? next
					: next.run(
							bringWebPictures(homeTypeOf($.props.home), $.props.home.id, put).pipe(
								Command.map((brought) => DescriptionMessage.BroughtPictures({ brought })),
							),
						)
			},
			MovedMention: ({ by }) => $.evolve({ menu: (menu) => menuMoved(menu, by, offered().length) }),
			PickedMention: ({ index }) => {
				const taken = offered()[index]
				if (taken === undefined || $.model.field._tag !== "Editing") {
					return $.evolve({})
				}
				const now = heldOf($.model.save) ?? $.props.text
				const next = insertNamed(now, $.model.field.caret, taken.text)
				return typedTo(next.text, next.caret)
					.evolve({ menu: OFFERED_FIRST })
					.run(HtmlCommand.select(FieldRef, () => Component.noop, { start: next.caret }))
			},
			DismissedMention: () => $.evolve({ menu: { _tag: "Dismissed" } }),
			// the caret is kept for where a picture goes, and one only goes in while editing
			MovedCaret: ({ caret }) =>
				$.model.field._tag === "Editing"
					? $.evolve({ field: { _tag: "Editing", caret } })
					: $.evolve({}),
			// the other's words are not replaced by leaving the field: the reader is asked
			// and a pair of marks typed empty or with a space just inside is put right as it is left
			Left: () => {
				const save = $.model.save
				const held = heldOf(save)
				const tidy = held === null ? held : tidied(held)
				if (tidy === held || tidy === null) {
					return flush().evolve({ field: READING })
				}
				return save._tag === "Dirty" && !metOthers(save, $.props.text, $.model.mine)
					? sendHeld({ typed: tidy, from: save.from }, $.model.leaving).evolve({ field: READING })
					: typedTo(tidy, null).evolve({ field: READING })
			},
			SaveDue: () => flush(),
			Ticked: ({ nth, checked }) => {
				const save = $.model.save
				const now = heldOf(save) ?? $.props.text
				const ticked = withTicked(now, nth, checked)
				if (ticked === undefined) {
					return $.evolve({})
				}
				switch (save._tag) {
					case "Clean":
					case "Saved":
						return sendHeld({ typed: ticked, from: now }, $.model.leaving)
					case "Dirty":
					case "Failed":
						return sendHeld({ typed: ticked, from: save.from }, $.model.leaving)
					case "Saving":
						return $.evolve({ save: { ...save, typed: ticked } })
				}
			},
			// words that met another's hold the move until the reader chooses
			Leaving: ({ attempt }) =>
				($.model.save._tag === "Failed" && !$.model.save.again) ||
				metOthers($.model.save, $.props.text, $.model.mine)
					? $.evolve({ leaving: attempt })
					: send(attempt),
			KeptMine: () => send(),
			ClickedRetry: () => send(),
			TookTheirs: () =>
				goOn($.model.leaving)
					.evolve({ save: CLEAN, field: READING })
					.run(...keeping("")),
			KeyKnown: () =>
				$.props.draftKey === undefined ? $.evolve({}) : $.evolve({}).run(recall($.props.draftKey)),
			// only into a field nothing was typed in, and only words that differ from the description kept
			Recalled: ({ draft }) => {
				if ($.model.save._tag !== "Clean" || draft === null) {
					return $.evolve({})
				}
				return draft.text === $.props.text
					? $.evolve({}).run(...keeping(""))
					: $.evolve({
							save: {
								_tag: "Failed",
								typed: draft.text,
								from: draft.refusal?.from ?? null,
								reason: draft.refusal?.reason ?? NEVER_KEPT,
								again: false,
							},
						})
			},
			Settled: ({ reason, again, unreached }) => {
				const save = $.model.save
				if (save._tag !== "Saving") {
					return $.evolve({})
				}
				// a refusal is held until the writes sent with it are all answered: they may be refused too,
				// or kept, and what is said, or tried again, is said once, over what the board holds then
				const owed = reason === null ? save.owed : { reason, again, unreached }
				const keep =
					owed === null
						? []
						: keeping(save.typed ?? save.sent, { from: save.from, reason: owed.reason })
				if (save.waiting > 1) {
					return $.evolve({ save: { ...save, waiting: save.waiting - 1, owed } }).run(...keep)
				}
				// not kept: the words stay, with why, and the move waits no more. A write that may be tried
				// again is, a little later, over what the board holds by then
				if (owed !== null) {
					return $.evolve({
						save: {
							_tag: "Failed",
							typed: save.typed ?? save.sent,
							from: save.from,
							reason: owed.reason,
							again: owed.again,
							unreached: owed.unreached,
						},
						leaving: null,
					}).run(...keep)
				}
				// kept, with more typed meanwhile: that goes now, over what was just kept
				if (save.typed !== null && save.typed !== save.sent) {
					return sendHeld(
						{ typed: save.typed, from: save.sent },
						$.model.leaving,
						save.sent,
					).evolve({ retries: 0 })
				}
				return goOn($.model.leaving)
					.evolve({ save: { _tag: "Saved" }, retries: 0 })
					.run(...keeping(""))
			},
			HiddenWhileSaving: () => pipeline($.model.leaving, true),
			PageLeaving: () => {
				const save = $.model.save
				if (save._tag === "Saving") {
					return pipeline($.model.leaving, true)
				}
				return (save._tag === "Dirty" || (save._tag === "Failed" && save.again)) &&
					!metOthers(save, $.props.text, $.model.mine)
					? sendHeld(save, $.model.leaving)
					: $.evolve({})
			},
			AgainDue: () => {
				const save = $.model.save
				return save._tag === "Failed" && save.again && !metOthers(save, $.props.text, $.model.mine)
					? sendHeld(save, $.model.leaving).evolve({
							retries: save.unreached === true ? $.model.retries : $.model.retries + 1,
						})
					: $.evolve({})
			},
			SavedFaded: () =>
				$.model.save._tag === "Saved" ? $.evolve({ save: CLEAN, mine: [] }) : $.evolve({}),
			// pictures pasted while editing are named at the caret at once, as lines that say they
			// are uploading
			Adding: ({ request, pictures }) => {
				const field = $.model.field
				if (field._tag !== "Editing" || pictures.length === 0) {
					return $.evolve({})
				}
				const now = heldOf($.model.save) ?? $.props.text
				const next = withUploading(now, field.caret ?? now.length, request, pictures)
				return typedTo(next.text, next.caret)
			},
			// stored: each line becomes its picture, where it stands now
			Attached: ({ request, files }) => {
				const now = heldOf($.model.save) ?? $.props.text
				const next = files.reduce(
					(text, file, index) =>
						file.type.startsWith("image/") ? uploaded(text, request, index, file) : text,
					now,
				)
				return next === now ? $.evolve({}) : typedTo(next, null)
			},
			// each address becomes its file's, where it stands now; the field stays as it is, open or left
			BroughtPictures: ({ brought }) => {
				const now = heldOf($.model.save) ?? $.props.text
				const next = withStored(now, filesBrought(brought))
				return next === now ? $.evolve({}) : typedTo(next, null).evolve({ field: $.model.field })
			},
			Refused: ({ request }) => {
				const now = heldOf($.model.save) ?? $.props.text
				const next = withoutUploading(now, request)
				return next === now ? $.evolve({}) : typedTo(next, null)
			},
		})
	},
	view: (h, model) => {
		const save = model.save
		const shown = heldOf(save) ?? h.props.text
		const met = metOthers(save, h.props.text, model.mine)
		// a write that is being tried again by itself is not yet a failure: it is still being saved
		const trying = goesAgain(save, model.retries)
		const files = Option.getOrElse(stillOpen(h.queries.files), (): ReadonlyArray<File> => [])
		const pictures = new Set(
			files
				.filter((file) => !file.archived && file.kind.startsWith("image/"))
				.map((file) => file.id),
		)
		// the field is open while typed in, while its words wait on the reader (another's met
		// them, or the board refused them), and while there is nothing to read
		const readOnly = h.props.readOnly === true
		// what an "@" or "#" before the caret offers, while the field is open and it is not put away
		const naming = readOnly ? null : namingNow(model, shown)
		const listed = offeredIn(h.queries, peopleOf(h.queries.people), naming)
		const lit = model.menu._tag === "Offered" ? Math.min(model.menu.active, listed.length - 1) : 0
		const fieldId = `description-${h.props.home.id}`
		const listId = `${fieldId}-names`
		const open =
			!readOnly && (model.field._tag === "Editing" || met || save._tag === "Failed" || shown === "")
		return h.div.attrs(sx(styles.parts)).children(
			met &&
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
			save._tag === "Failed" &&
				!met &&
				!trying &&
				h.div
					.key("failed")
					.attrs(sx(styles.failed, h.props.quiet === true && quiet.full))
					.children(
						InlineNotice(h, {
							tone: "danger",
							text: descriptionFailed(save.reason),
							action: Button(h, { size: "sm", emphasis: "ghost" })
								.on("click", DescriptionMessage.ClickedRetry())
								.children("Retry"),
						}),
					),
			h.div
				.key("text")
				.attrs(sx(styles.text, h.props.quiet === true && quiet.full))
				.children(
					readOnly
						? // archived: the words as they were, nothing to press; none, nothing at all
							shown !== "" &&
								h.div
									.key("read")
									.attrs(sx(readType, styles.read, h.props.quiet === true && quiet.text))
									.children(
										ReadMarkdown(h, {
											id: h.props.home.id,
											label: "Description",
											text: shown,
											pictures,
											prefix: prefixShown(h.queries.me),
										}),
									)
						: open
							? [
									h.textarea
										.key("field")
										.ref(FieldRef)
										.attrs({
											id: fieldId,
											"aria-label": "Description",
											...namingField(listId, listed.length, lit),
											placeholder: "Add description…",
											...sx(record.field, styles.field, h.props.quiet === true && quiet.text),
										})
										.value(shown)
										.on("focus", DescriptionMessage.Began())
										.on("input", ({ value, selectionStart }) =>
											DescriptionMessage.Typed({ text: value, caret: selectionStart }),
										)
										.on("selectionchange", ({ selectionStart }) =>
											DescriptionMessage.MovedCaret({ caret: selectionStart }),
										)
										.on(
											"keydown",
											(key) => {
												if (listed.length > 0) {
													if (key.key === "ArrowDown") {
														return DescriptionMessage.MovedMention({ by: 1 })
													}
													if (key.key === "ArrowUp") {
														return DescriptionMessage.MovedMention({ by: -1 })
													}
													if ((key.key === "Enter" || key.key === "Tab") && !key.composing) {
														return DescriptionMessage.PickedMention({ index: lit })
													}
													if (key.key === "Escape") {
														return DescriptionMessage.DismissedMention()
													}
												}
												const mark = markKeys(key)
												return mark === undefined || key.selectionStart === null
													? undefined
													: DescriptionMessage.PressedMark({
															mark,
															start: key.selectionStart,
															end: key.selectionEnd ?? key.selectionStart,
														})
											},
											{ preventDefault: true },
										)
										.on("blur", DescriptionMessage.Left()),
									naming !== null &&
										listed.length > 0 &&
										MentionMenu(h, {
											id: listId,
											field: fieldId,
											from: naming.from,
											items: listed,
											active: lit,
											pick: (index) => DescriptionMessage.PickedMention({ index }),
										}),
								]
							: h.div
									.key("read")
									.attrs({
										tabindex: "0",
										// no native title: its tooltip is the browser's and stays up after the pointer has gone on (seen
										// over the activity below); the hint is read aloud and the field opens on a press or focus
										"aria-description": "Edit description",
										...sx(
											readType,
											styles.read,
											h.props.quiet === true && quiet.text,
											h.props.quiet === true && styles.reach,
										),
									})
									.on("focus", DescriptionMessage.Began())
									.on("click", DescriptionMessage.Began())
									.children(
										ReadMarkdown(h, {
											id: h.props.home.id,
											label: "Description",
											text: shown,
											pictures,
											onTick: (nth, checked) => DescriptionMessage.Ticked({ nth, checked }),
											prefix: prefixShown(h.queries.me),
										}),
									),
					// what the save is doing is said, dim, under the text's end (a landed one for a moment)
					h.p
						.attrs({ role: "status", ...sx(styles.saved) })
						.children(
							save._tag === "Saved"
								? SAVED
								: save._tag === "Saving" || trying
									? SAVING
									: save._tag === "Dirty"
										? NOT_SAVED
										: "",
						),
				),
			FilesOn(h, {
				key: `files:${h.props.home.id}`,
				props: {
					homeType: homeTypeOf(h.props.home),
					home: h.props.home.id,
					...(h.props.quiet === true ? { quiet: true } : {}),
					...(readOnly ? { readOnly: true } : {}),
				},
				onEmit: only({
					Adding: ({ request, files: added }) =>
						DescriptionMessage.Adding({
							request,
							pictures: added.flatMap((file, index) =>
								file.type.startsWith("image/") ? [{ index, name: file.name }] : [],
							),
						}),
					Attached: ({ request, files: stored }) =>
						DescriptionMessage.Attached({ request, files: stored }),
					Refused: ({ request }) => DescriptionMessage.Refused({ request }),
				}),
			}),
		)
	},
})

export const DescriptionOn = DescriptionShown.pipe(Component.provide(keptDraftLayer))
