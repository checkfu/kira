import { WhiteboardChange } from "@kira/board/Whiteboards"
import { Effect, Option, Schema, Stream } from "effect"
import { AsyncResult } from "effect/reactivity"
import { Command, Head, Subscription, UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import {
	ChangeWhiteboard,
	DocGet,
	failureText,
	GetMe,
	meOf,
	People,
	peopleOf,
	Whiteboard,
} from "../Kira.ts"
import { personColor } from "../PersonColor.ts"
import { PointAt, Presence } from "../PulseLine.ts"
import { whiteboardsHref } from "../routes.ts"
import { Page } from "../ui/uicontext/components/AppFrame.ts"
import { Shape } from "../ui/uicontext/components/canvas/Scene.ts"
import { Avatar } from "../ui/uicontext/components/Glyph.ts"
import { showToast, ToastProvider } from "../ui/uicontext/components/Toast.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { Board } from "./Board.ts"

// A whiteboard: its canvas, and the board's shapes behind it. The canvas says each step as
// changes; they are sent one call at a time, in the order they were made, and the board's
// scene is given back to the canvas once nothing of this person's is on its way and the scene
// read is at least as new as their last step.

/** A place on the board, in its own measure. */
const Spot = Schema.Struct({ x: Schema.Finite, y: Schema.Finite })

const readSpot = Schema.decodeUnknownOption(Schema.NullOr(Spot))

const WhiteboardPageMessage = UiSchema.TaggedEnum({
	/** a picture could not be put on the board, and why */
	Refused: { reason: Schema.String },
	/** a picture of the board was saved or copied, or could not be */
	Pictured: { how: Schema.Literals(["saved", "copied"]), ok: Schema.Boolean },
	/** where this person points on the board; null off it */
	Aimed: { at: Schema.NullOr(Spot) },
	/** that was said to the others */
	Said: {},
	/** where another page here points */
	PointedBy: { from: Schema.String, tab: Schema.Finite, at: Schema.Unknown },
	/** who has this whiteboard open */
	Here: { people: Schema.Array(Schema.String) },
	/** a step on the canvas, as the changes that make it on the board */
	Changed: { changes: Schema.Array(Schema.Json) },
	/** a call came back: the board's count after it, or the reason it was refused */
	Sent: { mark: Schema.NullOr(Schema.Int), reason: Schema.NullOr(Schema.String) },
})

const styles = stylex.create({
	here: { display: "flex", alignItems: "center", gap: 4, marginInlineEnd: 8 },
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
		/** who has this whiteboard open, by email */
		here: Schema.Array(Schema.String),
		/** where each other page here points */
		points: Schema.Array(Schema.Struct({ from: Schema.String, tab: Schema.Finite, at: Spot })),
		/** what the ids of shapes made on this page start with */
		prefix: Schema.String,
	}),
	message: WhiteboardPageMessage,
	queries: {
		file: { query: DocGet, args: ({ props }) => ({ id: props.id }) },
		board: { query: Whiteboard, args: ({ props }) => ({ id: props.id }) },
		me: { query: GetMe, args: () => ({}) },
		people: { query: People, args: () => ({}) },
	},
}).make({
	subscriptions: ($) => [
		Subscription.make("points", $.props.id, () =>
			Stream.unwrap(
				Effect.map(Effect.service(Presence), (presence) => presence.points($.props.id)),
			).pipe(Stream.map((point) => WhiteboardPageMessage.PointedBy(point))),
		),
		Subscription.make("here", $.props.id, () =>
			Stream.unwrap(
				Effect.map(Effect.service(Presence), (presence) => presence.on($.props.id)),
			).pipe(Stream.map((people) => WhiteboardPageMessage.Here({ people }))),
		),
	],
	init: () => ({
		waiting: [],
		sending: false,
		taken: 0,
		error: null,
		here: [],
		points: [],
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
			Aimed: ({ at }) =>
				$.set($.model).run(
					PointAt.make({ id: $.props.id, at }).pipe(Command.as(WhiteboardPageMessage.Said())),
				),
			Said: () => $.model,
			Refused: ({ reason }) =>
				$.set($.model).send(
					ToastProvider,
					showToast({ id: "picture:refused", title: reason, variant: "danger" }),
				),
			Pictured: ({ how, ok }) =>
				$.set($.model).send(
					ToastProvider,
					showToast({
						id: `picture:${how}`,
						title: ok
							? how === "saved"
								? "Saved as a picture"
								: "Copied as a picture"
							: how === "saved"
								? "Couldn't save the picture"
								: "Couldn't copy the picture",
						variant: ok ? "success" : "danger",
					}),
				),
			PointedBy: ({ from, tab, at }) => {
				const spot = Option.getOrNull(readSpot(at))
				return $.evolve({
					points: (points) => [
						...points.filter((point) => !(point.from === from && point.tab === tab)),
						...(spot === null ? [] : [{ from, tab, at: spot }]),
					],
				})
			},
			Here: ({ people }) =>
				$.evolve({
					here: [...people],
					points: (points) => points.filter((point) => people.includes(point.from)),
				}),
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
		// the others who have this whiteboard open, by name; this person's own tabs are not others
		const mine = meOf(h.queries.me)?.email
		const nameOf = (email: string) =>
			peopleOf(h.queries.people).find((person) => person.email === email)?.name ?? email
		const others = model.here
			.filter((email) => email !== mine)
			.map((email) => ({ id: email, name: nameOf(email) }))
		return Page(
			h,
			{
				trail: [
					{ label: "Whiteboards", href: whiteboardsHref() },
					{ label: file?.title ?? "Whiteboard" },
				],
				actions: [
					others.length > 0 &&
						h.div.attrs({ role: "group", "aria-label": "Also here", ...sx(styles.here) }).children(
							others.map((who) =>
								h.span
									.key(who.id)
									.attrs({ title: who.name })
									.children(Avatar(h, who, 20)),
							),
						),
				],
			},
			h.div.attrs(sx(styles.root)).children(
				board !== undefined &&
					Board(h, {
						key: `board:${h.props.id}`,
						props: {
							id: h.props.id,
							label: file?.title ?? "Whiteboard",
							shapes,
							mark: board.mark,
							// a read from before this person's last step is not the board's scene yet
							sending: model.sending || board.mark < model.taken,
							peers: model.points.map((point) => ({
								id: `${point.from}:${point.tab}`,
								name: nameOf(point.from),
								color: personColor(point.from),
								cursor: point.at,
							})),
							locked: file?.archived === true,
							prefix: model.prefix,
						},
						onEmit: (event) =>
							event._tag === "Changed"
								? WhiteboardPageMessage.Changed({ changes: event.changes })
								: event._tag === "Refused"
									? WhiteboardPageMessage.Refused({ reason: event.reason })
									: event._tag === "Pictured"
										? WhiteboardPageMessage.Pictured({ how: event.how, ok: event.ok })
										: WhiteboardPageMessage.Aimed({ at: event.at }),
					}),
				model.error !== null &&
					h.div
						.attrs(sx(styles.notice))
						.children(InlineNotice(h, { tone: "danger", text: model.error })),
			),
		)
	},
})
