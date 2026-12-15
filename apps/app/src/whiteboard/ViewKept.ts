import { Effect, Schema, Stream } from "effect"
import { Component, Mount } from "effect/ui"
import { Kept } from "../Kept.ts"
import type { KeptValue } from "../Kept.ts"
import { Box } from "../ui/uicontext/components/canvas/Geometry.ts"

// Where a person was looking on a whiteboard: the part of the board on their screen, kept in this
// browser, for them alone. Nothing is written to the board as a person pans, and nobody else's view
// moves.

const viewOf = (board: string): KeptValue<Box | null, null> => ({
	key: `whiteboard-view:${board}`,
	where: "browser",
	as: Schema.fromJsonString(Schema.NullOr(Box)),
	otherwise: null,
})

/** How long a view rests before it is kept: a wheel turned or a drag moves it many times a second. */
const RESTS = "400 millis"

/** Reads the part of the board last in view, as the whiteboard opens: none where nothing was kept. */
export const ReadView = Mount.make(
	"WhiteboardView.Read",
	{ args: { board: Schema.String } },
	(_node: HTMLElement, { board }) =>
		Effect.flatMap(Effect.service(Kept), (store) => store.read(viewOf(board))),
)

/** Keeps the part of the board in view, whenever its person has moved it and it rests. */
export const KeepView = Mount.make(
	"WhiteboardView.Keep",
	{ args: { board: Schema.String, view: Box } },
	(_node: HTMLElement, _args, changes) =>
		Effect.gen(function* () {
			const store = yield* Effect.service(Kept)
			yield* Stream.runForEach(Stream.debounce(changes, RESTS), ({ board, view }) =>
				store.keep(viewOf(board), view),
			)
			return Component.noop
		}),
)

/** Whether a shape, a box of its own, is at least in part in the view. */
const within = (
	view: Box,
	shape: { readonly x: number; readonly y: number; readonly w: number; readonly h: number },
) =>
	shape.x + shape.w >= view.x &&
	shape.x <= view.x + view.w &&
	shape.y + shape.h >= view.y &&
	shape.y <= view.y + view.h

/**
 * What to keep in view as the board opens: where its person last looked, while some shape is
 * there. A view of nothing, or a board with no shapes, is brought in as it always was; so is one
 * a link, someone followed or a first move has already decided.
 */
export const restoredView = (
	kept: Box | null | undefined,
	shapes: ReadonlyArray<{
		readonly x: number
		readonly y: number
		readonly w: number
		readonly h: number
	}>,
): { readonly x: number; readonly y: number; readonly w: number; readonly h: number } | null =>
	kept === null || kept === undefined || !shapes.some((shape) => within(kept, shape))
		? null
		: // the board takes where to be centred, and how much of it to show
			{ x: kept.x + kept.w / 2, y: kept.y + kept.h / 2, w: kept.w, h: kept.h }
