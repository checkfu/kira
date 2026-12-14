import * as stylex from "@stylexjs/stylex"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Component, Router, Subscription, UiSchema } from "effect/ui"
import type { View } from "effect/ui"
import { Html } from "effect/ui/html"
import { leavePrompt } from "./SaveAfterPause.ts"
import { text } from "./text.stylex.ts"
import { Button } from "./ui/uicontext/components/Button.ts"
import { ConfirmDialog } from "./ui/uicontext/components/Dialog.ts"
import { KeepDraft, keptDraftLayer, ReadDraft } from "./ui/uicontext/components/KeptDraft.ts"
import { sx } from "./ui/uicontext/components/Sx.ts"
import type { Style } from "./ui/uicontext/components/Sx.ts"
import { color, space } from "./ui/uicontext/components/tokens.stylex.ts"

// A form whose words are saved by its own Save (a bot's instructions, a task's prompt): until they
// are, nothing is lost without a question. The words are kept in the tab's session storage for
// this form and this person, and come back after a reload; a reload or a closed tab asks first, and
// so does a move to another page of the app. Saving or discarding lets the kept words go.
//
// The guard is the form's own (`unsavedGuard`, in its `subscriptions`): a form that saves its words
// and moves on in one update lets go of them in that update, before the move. Held anywhere else, it
// would hear of the save only once the form is drawn again, after the move it should have let by.

/**
 * What a form's words are, against what is saved: the same (or not being changed), or typed and
 * not saved. Forms keep their own words; this is read from them, never stored beside them.
 */
export type Unsaved =
	| { readonly _tag: "Clean" }
	| { readonly _tag: "Dirty"; readonly typed: string }

/**
 * What a form holds of its words: none being changed, words typed, or words sent by the form's own
 * submit (its Save, Make, Draft it). Sent words are not left unsaved: nothing asks about them, nor
 * about the move the form makes once they are answered. Not taken after all, they are typed again,
 * and asked about again. They stay kept for a reload until the form lets them go.
 */
export const FormWords = Schema.Union([
	Schema.TaggedStruct("NotChanging", {}),
	Schema.TaggedStruct("Typed", { text: Schema.String }),
	Schema.TaggedStruct("Sent", {}),
])
export type FormWords = typeof FormWords.Type

export const SENT: FormWords = { _tag: "Sent" }

/** The words a form holds: null while they are not being changed. */
export const typedWords = (text: string | null): FormWords =>
	text === null ? { _tag: "NotChanging" } : { _tag: "Typed", text }

/** The form's words against what is saved. */
export const unsavedOf = (saved: string, words: FormWords): Unsaved =>
	words._tag === "Typed" && words.text !== saved
		? { _tag: "Dirty", typed: words.text }
		: { _tag: "Clean" }

/**
 * A move to another page while a form's words are not saved: none, asked about, or let go on. The
 * form keeps it beside its words.
 */
export const Leaving = Schema.Union([
	Schema.TaggedStruct("Staying", {}),
	Schema.TaggedStruct("Asking", { attempt: Router.Attempt }),
	Schema.TaggedStruct("Going", {}),
])
export type Leaving = typeof Leaving.Type

export const STAYING: Leaving = { _tag: "Staying" }
const GOING: Leaving = { _tag: "Going" }

/**
 * What a form holds while its words are not saved, in its own `subscriptions`: a move in the app
 * waits on the question (`ask` hands it to the form, as `Leaving`'s `Asking`), and a reload or a
 * closed tab asks in the browser's own words. Let go of once the person says to leave.
 */
export const unsavedGuard = <M>(
	place: string,
	unsaved: Unsaved,
	leaving: Leaving,
	ask: (attempt: Router.Attempt) => M,
) =>
	unsaved._tag === "Dirty" && leaving._tag !== "Going"
		? [
				Router.blocked(`unsaved:${place}`, ask),
				Subscription.make("unsaved-leave-prompt", place, () => leavePrompt),
			]
		: []

/** Told to leave: the guard lets go and the move asked about goes on, in one update of the form. */
export const leaveAsked = (leaving: Leaving) =>
	leaving._tag === "Asking"
		? {
				leaving: GOING,
				retry: Router.Retry.make({ attempt: leaving.attempt }).pipe(Command.asNoop),
			}
		: null

const UnsavedMessage = UiSchema.TaggedEnum({
	/** the words kept under the key, read as the form is drawn or as the key comes */
	Read: { text: Schema.String },
	/** the key changed: the person became known, or the form is now for another thing */
	KeyChanged: { from: Schema.NullOr(Schema.String) },
	/** the form's words or what is saved changed: keep them, or let them go */
	Changed: {},
	KeptEditing: {},
	Left: {},
})

export const UnsavedEvents = UiSchema.TaggedEnum({
	/** words kept from before (a reload) for a form not being changed: they are the form's again */
	Restored: { text: Schema.String },
	/** asked about a move away: stay with the words */
	KeptEditing: {},
	/** asked about a move away: leave, and the words go */
	Left: {},
})

/** "Not saved yet", dim, by the form's Save while its words are not saved. */
export const NOT_SAVED_YET = "Not saved yet"

const styles = stylex.create({
	notSaved: { color: color.muted, fontSize: text.base, whiteSpace: "nowrap" },
	row: { display: "flex", flexWrap: "wrap", alignItems: "center", gap: space.sm },
})

/** Said by the Save button while the words are not saved; nothing while they are. */
export const notSavedYet = <M>(h: Html.H<M>, unsaved: Unsaved) =>
	unsaved._tag === "Dirty" && h.span.attrs(sx(styles.notSaved)).children(NOT_SAVED_YET)

/**
 * Nothing a form's Discard let go of is waiting to be brought back. A form keeps what Discard let go
 * as its own tagged case beside this one, `Discarded` with the form's words, until the person
 * types again, uses the form, or takes them back with Undo.
 */
export const Kept = Schema.TaggedStruct("Kept", {})
export const KEPT: typeof Kept.Type = { _tag: "Kept" }

/** Said where a form's Discard was, once it let the words go. */
export const DISCARDED = "Discarded."

/**
 * "Discarded." and Undo, in the place of the form's Discard, while what it let go can be brought
 * back: Undo sends `undo`, and the form takes its words back. Nothing while nothing was let go.
 */
export const discardedUndo = <M>(
	h: Html.H<M>,
	letGo: { readonly _tag: "Kept" | "Discarded" },
	undo: M,
) =>
	letGo._tag === "Discarded" && [
		h.span.attrs({ role: "status", ...sx(styles.notSaved) }).children(DISCARDED),
		Button(h, { size: "sm", emphasis: "ghost" }).on("click", undo).children("Undo"),
	]

/** Words the same as what is saved: a row whose form isn't being changed. */
export const CLEAN: Unsaved = { _tag: "Clean" }

/**
 * The row a form's submit stands in, the one rule for every form whose words wait for it: the
 * submit comes first, and what the words bring comes after it ("Not saved yet" and Discard while
 * they are not saved, "Discarded." and Undo once Discard let them go). Typing, Discard and Undo
 * never put anything before it, so it never moves from under a pointer resting on it, and a press
 * meant for it never lands on Discard. SEEN: Discard came in where the submit had been.
 *
 * `before`: what typing doesn't change (a bot picker, the form's `UnsavedText`). `discard`: null
 * where the form's own Cancel lets the words go, given in `after` with the form's other buttons.
 */
export const submitRow = <
	M,
	S extends View.Input<M, unknown>,
	B extends View.Input<M, unknown> = never,
	A extends View.Input<M, unknown> = never,
>(
	h: Html.H<M>,
	options: {
		readonly submit: S
		readonly unsaved: Unsaved
		readonly letGo: { readonly _tag: "Kept" | "Discarded" }
		readonly discard: M | null
		readonly undo: M
		readonly before?: B
		readonly after?: A
		readonly style?: Style
	},
) =>
	h.div
		.attrs({ "data-submit-row": "", ...sx(styles.row, options.style) })
		.children(
			options.before !== undefined && options.before,
			options.submit,
			notSavedYet(h, options.unsaved),
			options.unsaved._tag === "Dirty"
				? options.discard !== null &&
						Button(h, { size: "sm", emphasis: "ghost" })
							.on("click", options.discard)
							.children("Discard")
				: discardedUndo(h, options.letGo, options.undo),
			options.after !== undefined && options.after,
		)

/**
 * Where a form's unsaved words are kept for the person: their address and the form's place
 * ("bot-instructions:b1"). None until the person is known.
 */
export const unsavedKey = (
	me: AsyncResult.AsyncResult<{ readonly email: string }, unknown>,
	place: string,
): string | null =>
	Option.match(AsyncResult.value(me), {
		onNone: () => null,
		onSome: ({ email }) => `${email}:unsaved:${place}`,
	})

const UnsavedShown = Html.component({
	name: "UnsavedText",
	props: Schema.Struct({
		/** where the words are kept: `unsavedKey`; null until the person is known */
		draftKey: Schema.NullOr(Schema.String),
		/** what is saved */
		saved: Schema.String,
		/** what the form holds, kept until it is saved; null while it is not being changed */
		typed: Schema.NullOr(Schema.String),
		/** the form's move away, asked about here while it is `Asking` */
		leaving: Leaving,
	}),
	model: Schema.Struct({}),
	message: UnsavedMessage,
	events: UnsavedEvents,
}).make({
	init: ($) => ($.props.draftKey === null ? {} : $.set({}).run(read($.props.draftKey))),
	onPropsChange: (props, previous) =>
		props.draftKey !== previous.draftKey
			? UnsavedMessage.KeyChanged({ from: previous.draftKey })
			: props.typed !== previous.typed || props.saved !== previous.saved
				? UnsavedMessage.Changed()
				: undefined,
	update: ($, message) => {
		const unsaved = unsavedOf($.props.saved, typedWords($.props.typed))
		const key = $.props.draftKey
		/** The words kept under the key now: the unsaved ones, or none. */
		const keep = () =>
			key === null
				? $.model
				: $.run(KeepDraft.make({ key, text: unsaved._tag === "Dirty" ? unsaved.typed : "" }))
		return UnsavedMessage.match(message, {
			Read: ({ text }) =>
				// only into a form nothing has been typed in, and only words that differ from what is saved
				text === "" || text === $.props.saved || unsaved._tag === "Dirty"
					? $.model
					: $.emit(UnsavedEvents.Restored({ text })),
			// only the form's current words are kept: what was kept for what it was on before goes
			KeyChanged: ({ from }) =>
				$.run(
					...(from === null ? [] : [KeepDraft.make({ key: from, text: "" })]),
					...(key === null ? [] : [read(key)]),
				),
			Changed: keep,
			KeptEditing: () => $.emit(UnsavedEvents.KeptEditing()),
			// leaving without saving lets the kept words go; the form lets the move go on
			Left: () =>
				$.emit(UnsavedEvents.Left()).run(
					...(key === null ? [] : [KeepDraft.make({ key, text: "" })]),
				),
		})
	},
	view: (h) =>
		ConfirmDialog(h, {
			key: "leave-unsaved",
			open: h.props.leaving._tag === "Asking",
			title: "Leave without saving?",
			description: "What you typed here is not saved, and leaving drops it.",
			confirmLabel: "Leave",
			cancelLabel: "Keep editing",
			onCancel: UnsavedMessage.KeptEditing(),
			onConfirm: UnsavedMessage.Left(),
		}),
})

const read = (key: string) =>
	ReadDraft.make({ key }).pipe(Command.map((text) => UnsavedMessage.Read({ text })))

/**
 * Put beside a form whose words wait for its Save, with `unsavedGuard` in the form's
 * `subscriptions`. `Restored` hands back words kept from before: the form takes them as typed.
 * `KeptEditing` and `Left` answer the question about a move away: the form keeps its `Leaving`.
 */
export const UnsavedText = UnsavedShown.pipe(Component.provide(keptDraftLayer))
