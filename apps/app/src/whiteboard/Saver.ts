import { WhiteboardChange } from "@kira/board/Whiteboards"
import { Effect, Schema, Stream } from "effect"
import { Command, Component, Subscription, UiSchema } from "effect/ui"
import type { View } from "effect/ui"
import { Html } from "effect/ui/html"
import { ChangeWhiteboard, failureText } from "../Kira.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import type { Style } from "../ui/uicontext/components/Sx.ts"
import { showToast, ToastProvider } from "../ui/uicontext/components/Toast.ts"
import { answered, ranLate, Saving, savingAtRest, stepped } from "./PageState.ts"
import { leavePrompt } from "../SaveAfterPause.ts"

// Every whiteboard's steps on their way to the board, owned by the layout. A call belongs to
// the component that issued it and ends with it, so a page that sent its own steps lost the one
// that was out, and all that queued behind it, the moment the person left the board. The saver
// outlives every page: a whiteboard's page hands it each step and draws its state, and keeps
// no copy of that state itself.

/** A whiteboard's steps on their way, and why the board last refused one, if it did. */
const Held = Schema.Struct({
	id: Schema.String,
	/** what the whiteboard is called, to say which one a refusal is about */
	title: Schema.String,
	saving: Saving,
	error: Schema.NullOr(Schema.String),
	/** how many of this whiteboard's steps the board has refused: its canvas is told of each */
	refused: Schema.Int,
})
type Held = typeof Held.Type

const Saves = Schema.Array(Held)

export const SaverMessage = UiSchema.TaggedEnum({
	/** a step was taken on a whiteboard's canvas */
	Stepped: { id: Schema.String, title: Schema.String, changes: Schema.Array(WhiteboardChange) },
	/** a call came back: the board's count after it, or the reason it was refused */
	Sent: {
		id: Schema.String,
		mark: Schema.NullOr(Schema.Int),
		reason: Schema.NullOr(Schema.String),
	},
	/** the call that is out has gone unanswered for a while */
	RanLate: { id: Schema.String },
})

/** How long a call is out before the page stops saying it is saving, and says it is not saved. */
const LATE_AFTER = "5 seconds"

/** The identity a whiteboard's page reads the saver by, and sends its steps to. */
export const SaverKey = Component.sharedKey({
	name: "WhiteboardSaver",
	schema: Saves,
	message: SaverMessage,
	receives: ["Stepped"],
})

/** The `reads` entry for the layout's saver: `reads: { saves: saverSource }`. */
export const saverSource = { provider: SaverKey } as const

/** A whiteboard nothing has been sent for yet. */
const AT_REST = Saving.Saved({ taken: 0 })

/** A whiteboard's steps on their way, as the saver holds them: at rest when it holds none. */
export const savingOf = (saves: ReadonlyArray<Held>, id: string): Saving =>
	saves.find((each) => each.id === id)?.saving ?? AT_REST

/** Why the board last refused a step of this whiteboard's, until a later one is taken. */
export const refusalOf = (saves: ReadonlyArray<Held>, id: string): string | null =>
	saves.find((each) => each.id === id)?.error ?? null

/**
 * How many of this whiteboard's steps the board has refused. The canvas takes the board's scene
 * again at each: the board's own count does not move for a step it refused.
 */
export const refusedOf = (saves: ReadonlyArray<Held>, id: string): number =>
	saves.find((each) => each.id === id)?.refused ?? 0

/**
 * The saves as Back, forward or a reload bring them back: no call is out after one, so nothing
 * is on its way; what was queued was never sent, and each canvas takes the board's scene.
 */
export const savesAtRest = (saves: ReadonlyArray<Held>): ReadonlyArray<Held> =>
	saves.map((each) => ({ ...each, saving: savingAtRest(each.saving) }))

/** Whether any whiteboard has a step that has not reached the board. */
export const anyOut = (saves: ReadonlyArray<Held>): boolean =>
	saves.some((each) => each.saving._tag === "Sending")

/** The saves with one whiteboard's entry put in place of the one it had, if any. */
const put = (saves: ReadonlyArray<Held>, held: Held): ReadonlyArray<Held> => [
	...saves.filter((each) => each.id !== held.id),
	held,
]

/** What is said of a step refused on a whiteboard nobody is looking at. */
const refusedWords = (title: string, reason: string) =>
	`"${title}" could not save a change. ${reason}`

export const SaverOwner = Html.component({
	name: "WhiteboardSaver",
	props: Schema.Struct({
		/** the whiteboard whose page is shown, which says a refusal itself; null on any other page */
		open: Schema.NullOr(Schema.String),
	}),
	model: Schema.Struct({ saves: Saves }),
	message: SaverMessage,
	// its Model is kept in history like any other: brought back, nothing is on its way
	restore: (model) => ({ saves: [...savesAtRest(model.saves)] }),
	shares: {
		key: SaverKey,
		value: ({ model }) => model.saves,
		schema: Saves,
		receives: ["Stepped"],
	},
}).make({
	init: () => ({ saves: [] }),
	subscriptions: ($) => [
		anyOut($.model.saves) && Subscription.make("leave", "whiteboards", () => leavePrompt),
		// one wait for each call: the count moves when one is taken, and the next is waited on anew
		...$.model.saves.flatMap(({ id, saving }) =>
			saving._tag === "Sending" && !saving.late
				? [
						Subscription.make(`late:${id}`, saving.taken, () =>
							Stream.fromEffect(Effect.sleep(LATE_AFTER)).pipe(
								Stream.map(() => SaverMessage.RanLate({ id })),
							),
						),
					]
				: [],
		),
	],
	update: ($, message) => {
		// a whiteboard's move in saving, and the call it asks for, if any
		const moved = (
			held: Held,
			{ saving, send }: ReturnType<typeof stepped>,
			error: string | null,
		) => {
			const next = $.evolve({ saves: (saves) => put(saves, { ...held, saving, error }) })
			return send === null
				? next
				: next.run(
						ChangeWhiteboard.make({ id: held.id, changes: [...send] }).pipe(
							Command.match({
								onSuccess: ({ mark }) => SaverMessage.Sent({ id: held.id, mark, reason: null }),
								onFailure: (failure) =>
									SaverMessage.Sent({ id: held.id, mark: null, reason: failureText(failure) }),
							}),
						),
					)
		}
		return SaverMessage.match(message, {
			Stepped: ({ id, title, changes }) => {
				const held = $.model.saves.find((each) => each.id === id)
				const saving = held?.saving ?? AT_REST
				return moved(
					{ id, title, saving, error: held?.error ?? null, refused: held?.refused ?? 0 },
					stepped(saving, changes),
					held?.error ?? null,
				)
			},
			RanLate: ({ id }) =>
				$.evolve({
					saves: (saves) =>
						saves.map((each) =>
							each.id === id ? { ...each, saving: ranLate(each.saving) } : each,
						),
				}),
			// the next call carries every step made meanwhile. A refused one is said once: by the
			// whiteboard's own page when it is the one shown, else by a notice that names it
			Sent: ({ id, mark, reason }) => {
				const held = $.model.saves.find((each) => each.id === id)
				if (held === undefined) {
					return $.model
				}
				const next = moved(
					mark === null ? { ...held, refused: held.refused + 1 } : held,
					answered(held.saving, mark),
					reason,
				)
				return reason === null || $.props.open === id
					? next
					: next.send(
							ToastProvider,
							showToast({
								id: `whiteboard:refused:${id}`,
								title: refusedWords(held.title, reason),
								variant: "danger",
							}),
						)
			},
		})
	},
	parts: (_, model) => model.saves,
})

/**
 * Owns the whiteboards' saves for everything inside it: the element that holds the layout's
 * page. It draws nothing of its own.
 */
export const WhiteboardSaver = <M, C extends View.Input<M, unknown>>(
	h: Html.H<M>,
	options: {
		readonly key?: string
		/** the whiteboard whose page is shown, or null */
		readonly open: string | null
		/** styles for the element around the children */
		readonly style?: Style
		readonly children: C
	},
) =>
	SaverOwner(h, {
		...(options.key === undefined ? {} : { key: options.key }),
		props: { open: options.open },
		view: () => h.div.attrs(sx(options.style)).children(options.children),
	})
