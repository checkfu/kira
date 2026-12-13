import { WhiteboardChange } from "@kira/board/Whiteboards"
import { Option, Schema } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Head, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { ChangeWhiteboard, DocGet, failureText, Whiteboard } from "../Kira.ts"
import { whiteboardsHref } from "../routes.ts"
import { Page } from "../ui/uicontext/components/AppFrame.ts"
import { Shape } from "../ui/uicontext/components/canvas/Scene.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { Board } from "./Board.ts"

// A whiteboard: its canvas, and the board's shapes behind it. The canvas says each step as
// changes; they are sent one call at a time, in the order they were made, and the board's
// scene is given back to the canvas once nothing of this person's is on its way and the scene
// read is at least as new as their last step.

const WhiteboardPageMessage = UiSchema.TaggedEnum({
	/** a step on the canvas, as the changes that make it on the board */
	Changed: { changes: Schema.Array(Schema.Json) },
	/** a call came back: the board's count after it, or the reason it was refused */
	Sent: { mark: Schema.NullOr(Schema.Int), reason: Schema.NullOr(Schema.String) },
})

const styles = stylex.create({
	root: { position: "relative", display: "flex", flex: 1, minHeight: 0, height: "100%" },
	notice: { position: "absolute", insetBlockEnd: 12, insetInlineEnd: 12, maxWidth: 360 },
})

/** The changes as the board takes them: what JSON carries of them, read by the board's own schema. */
const asBoardChanges = Schema.decodeUnknownOption(Schema.Array(WhiteboardChange))

/** The shapes the canvas can draw: one the canvas can't read is left out, not the whole board. */
const drawable = Schema.decodeUnknownOption(Shape)

export const WhiteboardPage = Html.component({
	name: "WhiteboardPage",
	props: Schema.Struct({ id: Schema.String }),
	model: Schema.Struct({
		/** steps made while a call was out, to go in the next call */
		waiting: Schema.Array(WhiteboardChange),
		/** a call is out */
		sending: Schema.Boolean,
		/** the board's count after this person's last step that was taken */
		taken: Schema.Int,
		error: Schema.NullOr(Schema.String),
		/** what the ids of shapes made on this page start with */
		prefix: Schema.String,
	}),
	message: WhiteboardPageMessage,
	queries: {
		file: { query: DocGet, args: ({ props }) => ({ id: props.id }) },
		board: { query: Whiteboard, args: ({ props }) => ({ id: props.id }) },
	},
}).make({
	init: () => ({
		waiting: [],
		sending: false,
		taken: 0,
		error: null,
		prefix: `s${crypto.randomUUID().slice(0, 8)}`,
	}),
	update: ($, message) => {
		const send = (changes: ReadonlyArray<WhiteboardChange>) =>
			$.evolve({ waiting: [], sending: true }).run(
				ChangeWhiteboard.make({ id: $.props.id, changes: [...changes] }).pipe(
					Command.match({
						onSuccess: ({ mark }) => WhiteboardPageMessage.Sent({ mark, reason: null }),
						onFailure: (failure) =>
							WhiteboardPageMessage.Sent({ mark: null, reason: failureText(failure) }),
					}),
				),
			)
		return WhiteboardPageMessage.match(message, {
			Changed: ({ changes }) => {
				const read = asBoardChanges(changes)
				if (Option.isNone(read)) {
					return $.evolve({ error: "This change couldn't be saved: the board can't read it." })
				}
				return $.model.sending
					? $.evolve({ waiting: [...$.model.waiting, ...read.value] })
					: send(read.value)
			},
			// the next call carries every step made meanwhile; a refused one is said, and the
			// canvas takes the board's scene again
			Sent: ({ mark, reason }) => {
				const taken = mark ?? $.model.taken
				return $.model.waiting.length > 0 && reason === null
					? send($.model.waiting).evolve({ taken })
					: $.evolve({ sending: false, waiting: [], error: reason, taken })
			},
		})
	},
	head: ({ queries }) => [
		Head.title(Option.getOrUndefined(AsyncResult.value(queries.file))?.doc.title ?? "Whiteboard"),
	],
	view: (h, model) => {
		const file = Option.getOrUndefined(AsyncResult.value(h.queries.file))?.doc
		const board = Option.getOrUndefined(AsyncResult.value(h.queries.board))
		const shapes = (board?.shapes ?? []).flatMap((shape) => Option.toArray(drawable(shape)))
		return Page(
			h,
			{
				trail: [
					{ label: "Whiteboards", href: whiteboardsHref() },
					{ label: file?.title ?? "Whiteboard" },
				],
			},
			h.div.attrs(sx(styles.root)).children(
				board !== undefined &&
					Board(h, {
						key: `board:${h.props.id}`,
						props: {
							label: file?.title ?? "Whiteboard",
							shapes,
							mark: board.mark,
							// a read from before this person's last step is not the board's scene yet
							sending: model.sending || board.mark < model.taken,
							locked: file?.archived === true,
							prefix: model.prefix,
						},
						onEmit: (event) => WhiteboardPageMessage.Changed({ changes: event.changes }),
					}),
				model.error !== null &&
					h.div
						.attrs(sx(styles.notice))
						.children(InlineNotice(h, { tone: "danger", text: model.error })),
			),
		)
	},
})
