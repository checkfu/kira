import { WhiteboardChange } from "@kira/board/Whiteboards"
import { Effect, Option, Schema, Stream } from "effect"
import { Command, Component, Head, Mount, Subscription, UiSchema } from "effect/ui"
import { keptDrawn } from "../Drawn.ts"
import { only } from "../ui/uicontext/components/Emit.ts"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import {
	DrawLook,
	DocGet,
	GetMe,
	meOf,
	People,
	RereadWhiteboard,
	Thread,
	peopleOf,
	Whiteboard,
} from "../Kira.ts"
import { unread } from "../design/FileUnread.ts"
import { NoSuchPage } from "../NoSuchPage.ts"
import { NotLoaded } from "../NotLoaded.ts"
import { personColor } from "../PersonColor.ts"
import { PointAt, Presence } from "../PulseLine.ts"
import { ThreadPanel } from "../ThreadPanel.ts"
import { Box } from "@kira/board/SketchGeometry"
import { color, font } from "../ui/uicontext/components/tokens.stylex.ts"
import { Button } from "../ui/uicontext/components/Button.ts"
import { WHITEBOARD_PAGE } from "@kira/board/Messages"
import { CopyText, linkCopied } from "../Clipboard.ts"
import { whiteboardHref, whiteboardsHref } from "../routes.ts"
import { Page } from "../ui/uicontext/components/AppFrame.ts"
import { localeSource } from "../ui/uicontext/components/Locale.ts"
import { Shape } from "../ui/uicontext/components/canvas/Scene.ts"
import { Avatar } from "../ui/uicontext/components/Glyph.ts"
import {
	UNTIL_CLOSED,
	onToastAction,
	showToast,
	ToastProvider,
} from "../ui/uicontext/components/Toast.ts"
import { InlineNotice } from "../ui/uicontext/components/InlineNotice.ts"
import { sx } from "../ui/uicontext/components/Sx.ts"
import { FileMenu } from "../design/FileMenu.ts"
import { ShareMenu } from "../ShareMenu.ts"
import { FileTitle, NAME_SHOWN, Naming, NameStep, stepNaming } from "../design/FileTitle.ts"
import { Board } from "./Board.ts"
import { KeepView, ReadView, restoredView } from "./ViewKept.ts"
import {
	holdsBack,
	readsNow,
	cleared,
	openComment,
	pinned,
	pressed,
	savingWords,
	Side,
	toggled,
} from "./PageState.ts"
import { followed, heard, Mine, NOWHERE, Other, peerOf, sayingOf, Spot } from "./Peers.ts"
import { threadOf } from "../thread/ChannelRead.ts"
import { refusalOf, refusedOf, SaverKey, SaverMessage, saverSource, savingOf } from "./Saver.ts"
import { stillOpen } from "../StillOpen.ts"
import { lookingOf, lookingSource } from "../Looking.ts"

// A whiteboard: its canvas, and the board's shapes behind it. The canvas says each step as
// changes; they are sent one call at a time, in the order they were made, and the board's
// scene is given back to the canvas once nothing of this person's is on its way and the scene
// read is at least as new as their last step.

const WhiteboardPageMessage = UiSchema.TaggedEnum({
	/** the comments column was opened or closed */
	ClickedComments: {},
	/** Share's pick: a link to the board, or to the shapes picked */
	ClickedShareLink: { value: Schema.String },
	/** a step in renaming the whiteboard where its name stands (FileTitle.ts) */
	Naming: { step: NameStep },
	/** the shapes picked on the canvas */
	Selected: { ids: Schema.Array(Schema.String) },
	/** a comment opened, from its pin or from the comments */
	OpenedComment: { id: Schema.String, show: Schema.Boolean },
	/** the person no longer wants to comment on the picked shape */
	CanceledComment: {},
	/** a picture could not be put on the board, and why */
	Refused: { reason: Schema.String },
	/** a picture of the board was saved or copied, or could not be */
	Pictured: { how: Schema.Literals(["saved", "copied"]), ok: Schema.Boolean },
	/** something to say: a file saved or opened, or that could not be */
	Noted: { ok: Schema.Boolean, title: Schema.String },
	/** where this person points on the board, null off it, and whether they draw with the laser */
	Aimed: { at: Schema.NullOr(Spot), laser: Schema.Boolean },
	/** the part of the board in view changed, and by what */
	Showed: { view: Box, by: Schema.Literals(["person", "follow", "size"]) },
	/** the part of the board this person last had in view, as this browser kept it: none if nothing was */
	ReadView: { view: Schema.NullOr(Box) },
	/** someone here pressed, to see the board as they do, or to stop */
	PressedPerson: { email: Schema.String },
	/** that was said to the others */
	Said: {},
	/** where another page here points */
	PointedBy: { from: Schema.String, tab: Schema.Finite, at: Schema.Unknown },
	/** who has this whiteboard open */
	Here: { people: Schema.Array(Schema.String) },
	/** someone changed this whiteboard: the workspace says so, not what */
	Nudged: {},
	Reread: {},
	/** an agent asked to see this whiteboard, and this page is asked to draw it: see `DrawLook` */
	AskedLook: { look: Schema.String },
	LookDrawn: {},
	/** the address now names this shape on the board already open */
	Linked: { shape: Schema.String },
	/** the address of the shapes picked, or of the board with none, was asked for */
	AskedLink: { shapes: Schema.Array(Schema.String) },
	CopySettled: { title: Schema.String, copied: Schema.Boolean },
	/** someone else took away the shape this person was typing in: the words typed, never kept */
	LostWords: { text: Schema.String },
	/** the words typed in a shape taken away are asked for, from the toast that says so */
	CopiedLostWords: { text: Schema.String },
	/** a step on the canvas, as the changes that make it on the board */
	Changed: { changes: Schema.Array(Schema.Json) },
})

/** What the toast says of words typed in a shape someone else took away: the words, to keep. */
const lostWords = (text: string) =>
	`Someone else removed that while you were typing. Your words weren't kept: “${text.trim()}”`

/** The toast's event for copying those words, one for each whiteboard. */
const lostWordsEvent = (id: string) => `whiteboard:lost-words:${id}`

/** Narrower than this the page is a phone's. As the board's own NARROW says. */
const NARROW = "@media (max-width: 639px)"

const styles = stylex.create({
	// beside the board; on a phone there is no beside, so they lie over it, the whole width, and
	// the Comments button in the header puts them away again
	comments: {
		width: { default: 280, [NARROW]: "auto" },
		flexShrink: 0,
		overflow: "auto",
		position: { default: "relative", [NARROW]: "absolute" },
		inset: { default: "auto", [NARROW]: 0 },
		zIndex: { default: "auto", [NARROW]: 3 },
		backgroundColor: color.panel,
		padding: 12,
		borderInlineStartWidth: 1,
		borderInlineStartStyle: "solid",
		borderInlineStartColor: color.line,
	},
	here: { display: "flex", alignItems: "center", gap: 4, marginInlineEnd: 8 },
	person: {
		display: "grid",
		placeItems: "center",
		padding: 2,
		borderWidth: 0,
		borderRadius: "50%",
		backgroundColor: "transparent",
		cursor: "pointer",
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	saving: { color: color.muted, fontSize: font.meta, whiteSpace: "nowrap" },
	root: { position: "relative", display: "flex", flex: 1, minHeight: 0, height: "100%" },
	notice: {
		position: "absolute",
		insetBlockEnd: 12,
		insetInlineEnd: 12,
		display: "grid",
		gap: 8,
		maxWidth: 360,
	},
})

const dyn = stylex.create({
	/** whom this page follows: a ring in the color of their pointer */
	followed: (ring: string) => ({ boxShadow: `0 0 0 2px ${ring}` }),
})

/** What a shape is called in a comment about it: its words, or its name. */
const wordsOf = (shape: { readonly text?: string | undefined; readonly name: string }) =>
	shape.text !== undefined && shape.text.trim() !== "" ? shape.text.trim() : shape.name

/** The changes as the board takes them: what JSON carries of them, read by the board's own schema. */
const asBoardChanges = Schema.decodeUnknownOption(Schema.Array(WhiteboardChange))

/** The shapes the canvas can draw: one the canvas can't read is left out, not the whole board. */
const drawable = Schema.decodeUnknownOption(Shape)

const WhiteboardPageShown = Html.component({
	name: "WhiteboardPage",
	props: Schema.Struct({
		id: Schema.String,
		/** the shape the address names: picked and in view as the board opens */
		shape: Schema.optional(Schema.NullOr(Schema.String)),
	}),
	model: Schema.Struct({
		/** a step this page could not hand on: the board could not have read it */
		error: Schema.NullOr(Schema.String),
		/** what is beside the canvas */
		side: Side,
		/** the shapes picked on the canvas */
		selected: Schema.Array(Schema.String),
		/** who has this whiteboard open, by email */
		here: Schema.Array(Schema.String),
		/** where each other page here points */
		points: Schema.Array(Other),
		/** what this page tells them of itself, beside what is picked */
		mine: Schema.optional(Mine),
		/** whose view of the board this page keeps to, by email */
		following: Schema.optional(Schema.NullOr(Schema.String)),
		/** where this person last looked, as this browser kept it: unset until it has been read */
		kept: Schema.optional(Schema.NullOr(Box)),
		/** the part of the board in view after this person moved it: it is theirs to keep */
		moved: Schema.optional(Schema.NullOr(Box)),
		/** the shape last asked to be shown, and how many times one has been */
		shown: Schema.NullOr(Schema.Struct({ shape: Schema.String, asked: Schema.Int })),
		/** what the ids of shapes made on this page start with */
		prefix: Schema.String,
		/** the whiteboard's name in the header: shown, or being typed in its place */
		naming: Schema.optional(Naming),
	}),
	message: WhiteboardPageMessage,
	// Back, forward and a reload: who is here is heard afresh, and the name is shown, not a field
	// without the caret. What is on its way is the layout's saver's to bring back
	restore: (model) => ({
		...model,
		here: [],
		points: [],
		naming: NAME_SHOWN,
		mine: NOWHERE,
		following: null,
	}),
	// its labels and formats are the workspace's: the board's tools and panels read them; its
	// steps on their way are the layout's saver's
	reads: { locale: localeSource, looking: lookingSource, saves: saverSource },
	queries: {
		file: { query: DocGet, args: ({ props }) => ({ id: props.id }) },
		board: { query: Whiteboard, args: ({ props }) => ({ id: props.id }) },
		thread: { query: Thread, args: ({ props }) => ({ homeType: "doc" as const, home: props.id }) },
		me: { query: GetMe, args: () => ({}) },
		people: { query: People, args: () => ({}) },
	},
}).make({
	subscriptions: ($) => [
		// Copy words on the toast of words typed in a shape someone else took away
		onToastAction(lostWordsEvent($.props.id), ([text]) =>
			text === undefined ? undefined : WhiteboardPageMessage.CopiedLostWords({ text }),
		),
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
		// read the board again at once when someone else changes it, not at the pulse's pace
		Subscription.make("nudged", $.props.id, () =>
			Stream.unwrap(
				Effect.map(Effect.service(Presence), (presence) => presence.nudges($.props.id)),
			).pipe(Stream.map(() => WhiteboardPageMessage.Nudged())),
		),
		Subscription.make("looks", $.props.id, () =>
			Stream.unwrap(
				Effect.map(Effect.service(Presence), (presence) => presence.looks($.props.id)),
			).pipe(Stream.map((look) => WhiteboardPageMessage.AskedLook({ look }))),
		),
	],
	onPropsChange: (props, previous) => {
		const shape = props.shape ?? null
		return shape === null || shape === previous.shape
			? undefined
			: WhiteboardPageMessage.Linked({ shape })
	},
	init: ({ props }) => ({
		error: null,
		side: Side.Canvas(),
		selected: [],
		shown:
			props.shape === undefined || props.shape === null ? null : { shape: props.shape, asked: 0 },
		here: [],
		points: [],
		prefix: `s${crypto.randomUUID().slice(0, 8)}`,
	}),
	update: ($, message) => {
		const mine = $.model.mine ?? NOWHERE
		const tell = (now: Mine, picked: ReadonlyArray<string>) =>
			PointAt.make({ id: $.props.id, at: sayingOf(now, picked) }).pipe(
				Command.as(WhiteboardPageMessage.Said()),
			)
		// the address of the shapes picked, or of the board with none, copied and said
		const copyLinkTo = (shapes: ReadonlyArray<string>) =>
			$.set($.model).run(
				CopyText.make({
					text: whiteboardHref($.props.id, shapes),
					here: true,
					title: linkCopied(
						shapes.length === 0
							? "this whiteboard"
							: shapes.length === 1
								? "the shape"
								: "the selection",
					),
				}),
			)
		return WhiteboardPageMessage.match(message, {
			Aimed: ({ at, laser }) => {
				const now = { ...mine, at, laser }
				return $.evolve({ mine: now }).run(tell(now, $.model.selected))
			},
			// moving the view is how a person stops following. A view led by someone else's is not told
			// to the others: two who follow each other would each widen the other's without end
			Showed: ({ view, by }) => {
				const now = { ...mine, view }
				return by === "follow"
					? $.model
					: $.evolve({
							mine: now,
							...(by === "person" && { following: null, moved: view }),
						}).run(tell(now, $.model.selected))
			},
			ReadView: ({ view }) => $.evolve({ kept: view }),
			PressedPerson: ({ email }) =>
				$.evolve({ following: $.model.following === email ? null : email }),
			Said: () => $.model,
			ClickedComments: () => $.evolve({ side: toggled }),
			ClickedShareLink: ({ value }) =>
				value === "board"
					? copyLinkTo([])
					: value === "selection"
						? copyLinkTo($.model.selected)
						: $.model,
			Naming: ({ step }) => {
				const next = stepNaming($.model.naming ?? NAME_SHOWN, step, $.props.id, (step) =>
					WhiteboardPageMessage.Naming({ step }),
				)
				const named = $.evolve({ naming: next.naming }).run(...next.commands)
				return next.said === null
					? named
					: named.send(
							ToastProvider,
							showToast({ id: "file:refused", title: next.said, variant: "danger" }),
						)
			},
			Selected: ({ ids }) => $.evolve({ selected: [...ids] }).run(tell(mine, ids)),
			// from the comments, its shape is picked and brought into view too
			OpenedComment: ({ id, show }) => {
				const closing = openComment($.model.side) === id && !show
				const shape = threadOf($.queries.thread).find((message) => message.id === id)?.spot?.item
				return $.evolve({
					side: show ? pinned(id) : pressed($.model.side, id),
					...(show || closing || shape === undefined
						? {}
						: { shown: { shape, asked: ($.model.shown?.asked ?? 0) + 1 } }),
				})
			},
			Linked: ({ shape }) => $.evolve({ shown: { shape, asked: ($.model.shown?.asked ?? 0) + 1 } }),
			AskedLink: ({ shapes }) => copyLinkTo(shapes),
			CopySettled: ({ title, copied }) =>
				$.set($.model).send(
					ToastProvider,
					showToast({ id: `copy:${title}`, title, variant: copied ? "success" : "danger" }),
				),
			CanceledComment: () => $.evolve({ side: cleared }),
			LostWords: ({ text }) =>
				$.set($.model).send(
					ToastProvider,
					showToast({
						id: "board:lost-words",
						title: lostWords(text),
						variant: "danger",
						timeout: UNTIL_CLOSED,
						action: { label: "Copy words", event: lostWordsEvent($.props.id), detail: [text] },
					}),
				),
			CopiedLostWords: ({ text }) =>
				$.set($.model).run(CopyText.make({ text, title: "Copied your words" })),
			Refused: ({ reason }) =>
				$.set($.model).send(
					ToastProvider,
					showToast({ id: "picture:refused", title: reason, variant: "danger" }),
				),
			Noted: ({ ok, title }) =>
				$.set($.model).send(
					ToastProvider,
					showToast({ id: "board:noted", title, variant: ok ? "success" : "danger" }),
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
			PointedBy: (pointed) => $.evolve({ points: (points) => heard(points, pointed) }),
			// while changes of this person's are on their way the board is not read: its answer to
			// them reads it, with what the others did since
			Nudged: () =>
				!readsNow(savingOf($.reads.saves, $.props.id))
					? $.model
					: $.set($.model).run(
							RereadWhiteboard.make({ id: $.props.id }).pipe(
								Command.as(WhiteboardPageMessage.Reread()),
							),
						),
			Reread: () => $.model,
			AskedLook: ({ look }) =>
				$.set($.model).run(
					DrawLook.make({ look, selected: [] }).pipe(Command.as(WhiteboardPageMessage.LookDrawn())),
				),
			LookDrawn: () => $.model,
			Here: ({ people }) =>
				$.evolve({
					here: [...people],
					points: (points) => points.filter((point) => people.includes(point.from)),
					...(!people.includes($.model.following ?? "") && { following: null }),
					// whoever just came has heard nothing yet of what is picked and shown here
				}).run(tell(mine, $.model.selected)),
			Changed: ({ changes }) => {
				const read = asBoardChanges(changes)
				if (Option.isNone(read)) {
					return $.evolve({ error: "This change couldn't be saved: the board can't read it." })
				}
				// the layout's saver sends it: a call of this page's own would end with the page
				return $.evolve({ error: null }).send(
					SaverKey,
					SaverMessage.Stepped({
						id: $.props.id,
						title: Option.getOrUndefined(stillOpen($.queries.file))?.doc.title ?? "Whiteboard",
						changes: read.value,
					}),
				)
			},
		})
	},
	head: ({ queries }) => [
		Head.title(
			Option.match(stillOpen(queries.file), {
				onNone: () => "Whiteboard",
				onSome: ({ doc }) => doc.title.trim() || "Untitled",
			}),
		),
	],
	view: keptDrawn((h, model) => {
		const file = Option.getOrUndefined(stillOpen(h.queries.file))?.doc
		const board = Option.getOrUndefined(stillOpen(h.queries.board))
		const standing = unread(h.queries.file, h.queries.board)
		if (board === undefined && standing === "none") {
			return NoSuchPage(h, { key: "no-such-whiteboard", props: { what: "whiteboard" } })
		}
		// this person's steps on their way to the board, as the layout's saver holds them
		const saving = savingOf(h.reads.saves, h.props.id)
		// what the page could not send, or what the board refused of what was sent
		const error = model.error ?? refusalOf(h.reads.saves, h.props.id)
		const shapes = (board?.shapes ?? []).flatMap((shape) => Option.toArray(drawable(shape)))
		// the part of the board in view after this person moved it, if they have
		const moved = model.moved ?? null
		// said, so that nobody takes a board with shapes missing for the whole of it
		const missing = (board?.shapes.length ?? 0) - shapes.length
		// the others who have this whiteboard open, by name; this person's own tabs are not others
		const mine = meOf(h.queries.me)?.email
		const nameOf = (email: string) =>
			peopleOf(h.queries.people).find((person) => person.email === email)?.name ?? email
		const others = model.here
			.filter((email) => email !== mine)
			.map((email) => ({ id: email, name: nameOf(email) }))
		// the open comments on shapes, with the shape each is about while it is still there
		const thread = threadOf(h.queries.thread)
		const commented = thread.flatMap((message) => {
			if (
				message.parent !== null ||
				message.archived ||
				message.resolved ||
				message.spot === null
			) {
				return []
			}
			const shape = shapes.find((each) => each.id === message.spot?.item)
			// at its shape's top right corner; where it was put, once the shape is gone
			const at =
				shape === undefined
					? message.spot.place
					: { x: Math.round(shape.x + shape.w), y: Math.round(shape.y) }
			return [
				{
					id: message.id,
					shape,
					at,
					author: message.author,
					replies: thread.filter((each) => each.parent === message.id && !each.archived).length,
				},
			]
		})
		const picked =
			model.selected.length === 1 ? shapes.find((each) => each.id === model.selected[0]) : undefined
		return Page(
			h,
			{
				trail: [
					{ label: "Whiteboards", href: whiteboardsHref() },
					{ label: file?.title ?? "Whiteboard" },
				],
				// the name is renamed where it stands
				current:
					file === undefined
						? undefined
						: FileTitle(h, {
								title: file.title,
								archived: file.archived === true || lookingOf(h),
								naming: model.naming ?? NAME_SHOWN,
								wrap: (step) => WhiteboardPageMessage.Naming({ step }),
							}),
				actions: [
					// a step that has not reached the board yet: said, so nobody takes it for kept. First in
					// the row, whose buttons sit at its end: the words grow away from them, so the row
					// keeps no empty room for them while there is nothing to say, and nothing moves
					h.span.attrs({ role: "status", ...sx(styles.saving) }).children(savingWords(saving)),
					file !== undefined &&
						file.archived !== true &&
						ShareMenu(h, {
							key: `share:${file.id}`,
							props: {
								rows: [
									{ value: "board", label: "Copy link to board", disabled: false },
									{
										value: "selection",
										label: "Copy link to selection",
										shortcut: "mod+l",
										disabled: model.selected.length === 0,
									},
								],
							},
							onEmit: (event) => WhiteboardPageMessage.ClickedShareLink({ value: event.value }),
						}),
					file !== undefined &&
						file.archived !== true &&
						FileMenu(h, {
							key: `file:${file.id}`,
							props: {
								id: file.id,
								title: file.title,
								// the header has the menu only while the file is open: archived, the page
								// draws the banner over the board
								archived: false,
								list: "whiteboards",
							},
							onEmit: only({
								PickedRename: ({ was }) =>
									WhiteboardPageMessage.Naming({ step: NameStep.Opened({ was }) }),
							}),
						}),
					// with no whiteboard read there is nothing to talk about
					(board !== undefined || standing === "loading") &&
						Button(h, { size: "sm", emphasis: "ghost" })
							.attrs({ "aria-pressed": model.side._tag === "Comments" ? "true" : "false" })
							.on("click", WhiteboardPageMessage.ClickedComments())
							.children(commented.length > 0 ? `Comments ${commented.length}` : "Comments"),
					others.length > 0 &&
						h.div.attrs({ role: "group", "aria-label": "Also here", ...sx(styles.here) }).children(
							others.map((who) =>
								h.button
									.key(who.id)
									.attrs({
										type: "button",
										"aria-pressed": model.following === who.id ? "true" : "false",
										"aria-label": `Follow ${who.name}`,
										title:
											model.following === who.id
												? `Following ${who.name}: press again or move the board to stop`
												: `${who.name}: press to see the board as they do`,
										...sx(
											styles.person,
											model.following === who.id && dyn.followed(personColor(who.id)),
										),
									})
									.on("click", WhiteboardPageMessage.PressedPerson({ email: who.id }))
									.children(Avatar(h, who, 20)),
							),
						),
				],
			},
			file?.archived === true &&
				FileMenu(h, {
					key: `archived:${file.id}`,
					props: {
						id: file.id,
						title: file.title,
						archived: true,
						list: "whiteboards",
					},
					onEmit: only({}),
				}),
			h.div.attrs(sx(styles.root)).children(
				// where this person last looked is read as the whiteboard opens, and kept as they move it
				h.span
					.key("read-view")
					.attrs({ "aria-hidden": "true", hidden: "" })
					.onMount(
						ReadView({ board: h.props.id }).pipe(
							Mount.map((view) => WhiteboardPageMessage.ReadView({ view })),
						),
					),
				moved !== null &&
					h.span
						.key("keep-view")
						.attrs({ "aria-hidden": "true", hidden: "" })
						.onMount(KeepView({ board: h.props.id, view: moved })),
				// no board to draw: said in words, so that nobody takes it for an empty whiteboard
				board === undefined &&
					standing === "failed" &&
					NotLoaded(h, { key: "not-loaded", props: { what: "this whiteboard", page: true } }),
				board !== undefined &&
					Board(h, {
						key: `board:${h.props.id}`,
						props: {
							id: h.props.id,
							label: file?.title ?? "Whiteboard",
							shapes,
							mark: board.mark,
							background: board.background,
							// a read from before this person's last step is not the board's scene yet
							sending: holdsBack(saving, board.mark),
							refused: refusedOf(h.reads.saves, h.props.id),
							pins: commented.flatMap((each) =>
								each.at === undefined
									? []
									: [
											{
												id: each.id,
												x: each.at.x,
												y: each.at.y,
												author: nameOf(each.author),
												color: personColor(each.author),
												count: 1 + each.replies,
											},
										],
							),
							peers: model.points.map((point) =>
								peerOf(point, nameOf(point.from), personColor(point.from)),
							),
							// someone's view while following them; else, once the canvas has measured itself, where
							// this person last looked, until they move it or an address names a shape
							follow:
								followed(model.points, model.following ?? null) ??
								((model.following ?? null) === null &&
								moved === null &&
								(h.props.shape ?? null) === null &&
								model.mine?.view !== undefined
									? restoredView(model.kept, shapes)
									: null),
							// a viewer looks at it and changes nothing, as on an archived one
							locked: file?.archived === true || lookingOf(h),
							shown: model.shown === null ? null : `${model.shown.shape}:${model.shown.asked}`,
							prefix: model.prefix,
						},
						onEmit: (event) =>
							event._tag === "Changed"
								? WhiteboardPageMessage.Changed({ changes: event.changes })
								: event._tag === "Selected"
									? WhiteboardPageMessage.Selected({ ids: event.ids })
									: event._tag === "AskedLink"
										? WhiteboardPageMessage.AskedLink({ shapes: event.shapes })
										: event._tag === "OpenedPin"
											? WhiteboardPageMessage.OpenedComment({ id: event.id, show: true })
											: event._tag === "Refused"
												? WhiteboardPageMessage.Refused({ reason: event.reason })
												: event._tag === "LostWords"
													? WhiteboardPageMessage.LostWords({ text: event.text })
													: event._tag === "Noted"
														? WhiteboardPageMessage.Noted({ ok: event.ok, title: event.title })
														: event._tag === "Pictured"
															? WhiteboardPageMessage.Pictured({ how: event.how, ok: event.ok })
															: event._tag === "Showed"
																? WhiteboardPageMessage.Showed({ view: event.view, by: event.by })
																: WhiteboardPageMessage.Aimed({ at: event.at, laser: event.laser }),
					}),
				model.side._tag === "Comments" &&
					h.aside.attrs({ "aria-label": "Comments", ...sx(styles.comments) }).children(
						ThreadPanel(h, {
							key: `comments:${h.props.id}`,
							props: {
								homeType: "doc",
								home: h.props.id,
								archived: file?.archived === true,
								heading: "Comments",
								// a comment is about the one shape picked, pinned at its top right corner
								spot:
									picked === undefined
										? null
										: {
												quote: wordsOf(picked).slice(0, 500),
												at: 0,
												item: picked.id,
												place: {
													page: WHITEBOARD_PAGE,
													x: Math.round(picked.x + picked.w),
													y: Math.round(picked.y),
												},
											},
								gone: commented.flatMap(({ id, shape }) => (shape === undefined ? [id] : [])),
								order: commented.map((each) => each.id),
								open: model.side.open,
							},
							onEmit: (event) =>
								event._tag === "OpenedSpot"
									? WhiteboardPageMessage.OpenedComment({ id: event.id, show: false })
									: event._tag === "CanceledSpot"
										? WhiteboardPageMessage.CanceledComment()
										: undefined,
						}),
					),
				(error !== null || missing > 0) &&
					h.div.attrs(sx(styles.notice)).children(
						error !== null && InlineNotice(h, { tone: "danger", text: error }),
						missing > 0 &&
							InlineNotice(h, {
								tone: "warning",
								text: `${missing === 1 ? "1 shape" : `${missing} shapes`} couldn't be shown.`,
							}),
					),
			),
		)
	}),
})

export const WhiteboardPage = WhiteboardPageShown.pipe(Component.provide(CopyText.layer))
