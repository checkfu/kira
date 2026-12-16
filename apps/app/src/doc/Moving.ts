import { DEPTH } from "@kira/board/Docs"
import type { DocListed } from "@kira/board/Docs"
import { Option, Schema } from "effect"
import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import { EditDoc, MoveDoc, settledAs } from "../Kira.ts"
import { onToastAction, showToast, ToastProvider } from "../ui/uicontext/components/Toast.ts"
import { docsAbove } from "./Above.ts"
import { withinOf } from "./Within.ts"
import { failedToast } from "../Toasts.ts"

// Moving a doc by dragging its row: where a drop would put it, why it can't go there, what is
// said once it has moved, and the Undo on that.
//
// Docs keep no order of their own: each level lists them oldest first. So a drop between two rows
// says which level the doc moves to and never a place among them, and what is drawn while
// dragging is that level.

/** Where a doc sits: under what, and the project it names itself, which only one at the top does. */
export const Place = Schema.Struct({
	home: Schema.NullOr(Schema.String),
	project: Schema.NullOr(Schema.String),
})
export type Place = typeof Place.Type

/** A listed doc's own place. Under something, the project it is listed with is that thing's. */
export const placeOf = (doc: Pick<DocListed, "home" | "project">): Place => ({
	home: doc.home,
	project: doc.home === null ? doc.project : null,
})

export const samePlace = (a: Place, b: Place): boolean =>
	a.home === b.home && a.project === b.project

/** What letting go of the dragged doc here does. */
export const Aim = Schema.Union([
	/** nothing: it is over no row, or it is already there */
	Schema.TaggedStruct("Nowhere", {}),
	Schema.TaggedStruct("To", { place: Place }),
	/** it can't go there: said when it is let go, and nothing is sent */
	Schema.TaggedStruct("Refused", { why: Schema.String }),
])
export type Aim = typeof Aim.Type
export const NOWHERE: Aim = { _tag: "Nowhere" }

/** Whether a doc's row is being dragged, and what letting go now would do. */
export const RowDrag = Schema.Union([
	Schema.TaggedStruct("Still", {}),
	Schema.TaggedStruct("Dragging", { doc: Schema.String, aim: Aim }),
])
export type RowDrag = typeof RowDrag.Type
export const STILL: RowDrag = { _tag: "Still" }

/** The part of a row's height at its top, and at its bottom, that means beside it, not inside. */
const EDGE = 0.25

/** The place a drop on a row means: its level near the row's top and bottom edge, else inside it. */
const pointedAt = (row: DocListed, y: number, height: number): Place =>
	y < height * EDGE || y > height * (1 - EDGE)
		? placeOf(row)
		: { home: `doc:${row.id}`, project: null }

/** What dropping doc `id` on the row of `into`, `y` down its `height`, does. */
export const aimedAt = (
	docs: ReadonlyArray<DocListed>,
	id: string,
	over: { readonly into: string; readonly y: number; readonly height: number },
	/** the tables listed among them: nothing goes inside one, so its whole row means its level */
	tables: ReadonlyArray<Pick<DocListed, "id" | "home" | "project">> = [],
): Aim => {
	const doc = docs.find((each) => each.id === id)
	const row = docs.find((each) => each.id === over.into)
	const table = tables.find((each) => each.id === over.into)
	// let go where it was picked up: the way to change one's mind
	if (doc === undefined || over.into === id) {
		return NOWHERE
	}
	const place =
		row === undefined
			? table === undefined
				? undefined
				: placeOf(table)
			: pointedAt(row, over.y, over.height)
	if (place === undefined) {
		return NOWHERE
	}
	const within = withinOf(docs, id)
	if (place.home !== null && within.has(place.home.slice("doc:".length))) {
		return { _tag: "Refused", why: "A doc can't go inside itself or a doc inside it." }
	}
	if (samePlace(placeOf(doc), place)) {
		return NOWHERE
	}
	// the levels it holds, itself among them, under the levels above where it goes
	const levels = (each: string) => docsAbove(docs, each).length
	const deepest = Math.max(...[...within].map(levels)) - levels(id) + 1
	const above = place.home === null ? 0 : levels(place.home.slice("doc:".length)) + 1
	return above + deepest > DEPTH
		? { _tag: "Refused", why: `Docs nest ${DEPTH} levels at most.` }
		: { _tag: "To", place }
}

/** Where a place is, in words that follow "Moved it": "into Handbook", "to the top". */
export const whereTo = (
	place: Place,
	docs: ReadonlyArray<{ readonly id: string; readonly title: string }>,
	projects: ReadonlyArray<{ readonly id: string; readonly title: string }>,
): string => {
	const parent = docs.find((each) => `doc:${each.id}` === place.home)
	const project = projects.find((each) => each.id === place.project)
	return parent !== undefined
		? `into ${parent.title}`
		: project !== undefined
			? `to the top of ${project.title}`
			: "to the top"
}

/** One move: a doc, where it was and where it went. Turned round, it is its own undo. */
export const Move = Schema.Struct({ id: Schema.String, from: Place, to: Place })
export type Move = typeof Move.Type
const writeMove = Schema.encodeSync(Schema.fromJsonString(Move))
const readMove = Schema.decodeUnknownOption(Schema.fromJsonString(Move))

/** What a press of Undo on a move's toast sends. */
const UNDO_MOVE = "doc-move-undo"

/** The toast once a doc has moved, with Undo: `to` names where it went, "into Handbook" say. */
export const movedToast = (move: Move, title: string, to: string) =>
	showToast({
		id: "doc:moved",
		title: `Moved ${title} ${to}`,
		variant: "success",
		action: { label: "Undo", event: UNDO_MOVE, detail: [writeMove(move)] },
	})

/** What a press of Undo on an archived doc's toast sends. */
const UNDO_ARCHIVE = "doc-archive-undo"

/** The toast once a doc was archived from its row, where no page says so and offers Restore. */
export const archivedDocToast = (id: string, title: string) =>
	showToast({
		id: "doc:archived",
		title: `Archived ${title}`,
		variant: "success",
		action: { label: "Undo", event: UNDO_ARCHIVE, detail: [id] },
	})

/** What a press of Undo on a copied file's toast sends. */
const UNDO_COPY = "doc-copy-undo"

/** The toast once a file has been copied from its row, where Undo puts the copy away again. */
export const copiedDocToast = (id: string, title: string) =>
	showToast({
		id: "doc:copied",
		title: `Duplicated ${title}`,
		variant: "success",
		action: { label: "Undo", event: UNDO_COPY, detail: [id] },
	})

/** The toast when what was asked of a doc could not be done: what, and the reason. */
export const notDoneToast = (title: string, reason: string) =>
	failedToast("doc:not-done", title, reason)

/** The toast when a doc could not move. */
export const notMovedToast = (reason: string) => notDoneToast("Couldn't move the doc", reason)

const UndoDocToastMessage = UiSchema.TaggedEnum({
	PressedMove: { move: Move },
	PressedArchive: { id: Schema.String },
	PressedCopy: { id: Schema.String },
	Settled: { reason: Schema.NullOr(Schema.String) },
})

/**
 * Hears Undo on the toast of a doc moved or archived from its row, wherever the person has gone since: the toast outlives the list
 * the doc was dragged in, as a phone's drawer closes. It shows nothing.
 */
export const UndoDocToast = Html.component({
	name: "UndoDocToast",
	model: Schema.Struct({}),
	message: UndoDocToastMessage,
}).make({
	init: () => ({}),
	subscriptions: () => [
		onToastAction(UNDO_MOVE, ([written]) =>
			Option.getOrUndefined(
				Option.map(readMove(written), (move) => UndoDocToastMessage.PressedMove({ move })),
			),
		),
		onToastAction(UNDO_COPY, ([id]) =>
			id === undefined ? undefined : UndoDocToastMessage.PressedCopy({ id }),
		),
		onToastAction(UNDO_ARCHIVE, ([id]) =>
			id === undefined ? undefined : UndoDocToastMessage.PressedArchive({ id }),
		),
	],
	update: ($, message) =>
		UndoDocToastMessage.match(message, {
			PressedMove: ({ move }) =>
				$.set($.model).run(
					MoveDoc.make({ id: move.id, from: move.to, to: move.from }).pipe(
						settledAs((reason) => UndoDocToastMessage.Settled({ reason })),
					),
				),
			PressedArchive: ({ id }) =>
				$.set($.model).run(
					EditDoc.make({ id, field: "archived", was: true, to: false }).pipe(
						settledAs((reason) => UndoDocToastMessage.Settled({ reason })),
					),
				),
			// the copy is put away, as any file is: its own line in the history, and Restore brings it back
			PressedCopy: ({ id }) =>
				$.set($.model).run(
					EditDoc.make({ id, field: "archived", was: false, to: true }).pipe(
						settledAs((reason) => UndoDocToastMessage.Settled({ reason })),
					),
				),
			Settled: ({ reason }) =>
				reason === null
					? $.model
					: $.set($.model).send(ToastProvider, notDoneToast("Couldn't put the doc back", reason)),
		}),
	view: (h) => h.span.attrs({ hidden: "" }),
})
