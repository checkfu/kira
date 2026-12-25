import { Command, Subscription, UiSchema } from "effect/ui"
import { Html, HtmlCommand } from "effect/ui/html"
import { Menu } from "effect/ui/kit"
import * as stylex from "@stylexjs/stylex"
import { Schema, Stream } from "effect"
import { FollowLink } from "./app/FollowLink.ts"
import { ButtonLink } from "./Button.ts"
import { ChoicePicker, choicePickerStyle, digitPick, menuPick } from "./ChoicePicker.ts"
import { dragSort, dragSortAttrs } from "./DragSort.ts"
import { Glyph } from "./domain/Glyph.ts"
import { FieldShortcut } from "./domain/Record.ts"
import { OptionTone } from "./domain/OptionTone.ts"
import { only } from "./Emit.ts"
import { Avatar, GlyphView, NoOne } from "./Glyph.ts"
import { labels } from "./Locale.ts"
import { recordListLabels } from "./locale/en/recordList.ts"
import { motionStyles } from "./Motion.ts"
import { keyFor, originalKey, OwnKeysProp, ownPresses } from "./OwnKeys.ts"
import { focusOpened, pageKeys } from "./PageKeys.ts"
import {
	choiceValue,
	editorOf,
	picksMany,
	Pill,
	Property,
	PropertyOption,
	Value,
} from "./Property.ts"
import {
	BOARD_MOVE_KEYS,
	BOARD_MOVES,
	BOARD_OPEN_KEY,
	boardBeside,
	boardKeyRows,
	boardMoveOf,
	boardShortcuts,
	boardStep,
} from "./RecordBoard.core.ts"
import type { BoardDirection } from "./RecordBoard.core.ts"
import { NONE, pickerItems } from "./RecordList.ts"
import { MarkedValue, RecordKey } from "./RecordMarks.ts"
import { sx } from "./Sx.ts"
import { color, corner, font, space, stroke, weight } from "./tokens.stylex.ts"

// Records as cards in columns, one column per value of a field (a status, a stage). The owner sorts
// each column and decides what a move does: dragging a card to another column asks for the field to
// change (`moved`), never for a place, since every column keeps its own order. A column that holds
// only its first cards says so, and asks for more at its foot.
//
// The keyboard has the board as it has a list (RecordKeys' shared keymap): j and k, or the arrows,
// move the focus over a column's cards, h and l (or the arrows) go to the column beside, to the
// card on the nearest row, Enter opens the focused card, and a field's letter (`shortcuts`) opens
// that field's picker on it: the list's own picker, with the same choices. The focused card is the
// one the browser's focus is on, so it looks as a focused row does. A pick of the field the
// columns stand for (`field`) is a move: the card leaves for its new column and the focus waits
// for it there. The page's main board (`pageKeys`) also hears the moves pressed outside it.
//
//   RecordBoard(h, { props: { label: "Tasks", columns }, onEmit: (event) => … })

export const BoardCard = /* @__PURE__ */ Schema.Struct({
	id: Schema.String,
	/** where the card opens */
	href: Schema.String,
	/** a short line above the title: a key, "KIR-12" */
	overline: Schema.optional(Schema.String),
	title: Schema.String,
	/** the mark before the title: its status */
	mark: Schema.optional(Glyph),
	/** a level, in a small square at the start of the chips: a priority */
	level: Schema.optional(Glyph),
	/** what the card carries, each the chip a list's row draws for it: its labels, its project */
	chips: Schema.optional(Schema.Array(PropertyOption)),
	/** a value with a mark before it, after its level: a clock and the time left ("3h left"); red once late */
	marked: Schema.optional(
		Schema.Struct({
			icon: Schema.Literals(["clock", "calendar"]),
			label: Schema.String,
			note: Schema.String,
			tone: Schema.Literals(["quiet", "danger"]),
		}),
	),
	/** who the card is with, drawn at its corner: the words for no one when it has nobody; left out, nothing is drawn */
	person: Schema.optional(
		Schema.Union([
			Schema.TaggedStruct("One", { id: Schema.String, name: Schema.String }),
			Schema.TaggedStruct("NoOne", { label: Schema.String }),
		]),
	),
	/** a day the card is held to, quietly after its chips ("Due Mar 31"); "danger" once it is past and still owed */
	day: Schema.optional(
		Schema.Struct({ label: Schema.String, tone: Schema.Literals(["quiet", "danger"]) }),
	),
	/** what the card's record holds, by field: a field's picker ticks its value */
	values: Schema.optional(Schema.Record(Schema.String, Value)),
})
export type BoardCard = typeof BoardCard.Type

export const BoardColumn = /* @__PURE__ */ Schema.Struct({
	/** the field's value the column holds */
	value: Schema.String,
	label: Schema.String,
	glyph: Schema.optional(Glyph),
	/** the colour of the choice it holds: its name is drawn as the choice's pill */
	tone: Schema.optional(OptionTone),
	/** how many cards the column holds in all, when more than are shown */
	count: Schema.optional(Schema.Int),
	/** a small mark at the end of its header that leads somewhere, said by its label */
	link: Schema.optional(Schema.Struct({ label: Schema.String, href: Schema.String, glyph: Glyph })),
	cards: Schema.Array(BoardCard),
	/** whether more cards can be asked for */
	more: Schema.Boolean,
})
export type BoardColumn = typeof BoardColumn.Type

export const RecordBoardEvents = /* @__PURE__ */ UiSchema.TaggedEnum({
	/** a card was dropped on another column: change its field to `to` */
	Moved: { item: Schema.String, to: Schema.String },
	/** a column's foot asks for its next cards */
	RequestedMore: { column: Schema.String },
	/** a field's picker, opened by its key on a card, picked a value: change the card's field to it */
	RequestedEdit: { item: Schema.String, key: Schema.String, value: Value },
	/** a card is being opened, by a press or a key: which, among the cards shown, column by column */
	Opened: { item: Schema.String, among: Schema.Array(Schema.String) },
})

/**
 * Which card the keyboard has. `Card` is on the board with the focus; `Awaited` was sent to the
 * column `to` by a pick and takes the focus back once it is drawn there.
 */
const BoardFocus = /* @__PURE__ */ Schema.Union([
	Schema.TaggedStruct("None", {}),
	Schema.TaggedStruct("Card", { id: Schema.String }),
	Schema.TaggedStruct("Awaited", { id: Schema.String, to: Schema.String }),
])
type BoardFocus = typeof BoardFocus.Type

/** A field's picker: shut, or open on a card. */
const BoardPicker = /* @__PURE__ */ Schema.Union([
	Schema.TaggedStruct("Closed", {}),
	Schema.TaggedStruct("Open", { item: Schema.String, field: Schema.String, query: Schema.String }),
])

const RecordBoardMessage = /* @__PURE__ */ UiSchema.TaggedEnum({
	Dropped: { item: Schema.String, zone: Schema.String },
	ClickedMore: { column: Schema.String },
	FocusedCard: { id: Schema.String },
	/** a press on a card, which is a link: the link is followed by itself */
	FollowedCard: { id: Schema.String },
	/** a board key pressed on a card */
	PressedKey: { id: Schema.String, key: Schema.String },
	/** a move's key pressed outside the board, on a page whose main board it is (`pageKeys`) */
	PressedPageKey: { key: Schema.String },
	CompletedFocus: { found: Schema.Boolean, id: Schema.String, retry: Schema.Finite },
	CompletedWaitForPaint: { id: Schema.String, retry: Schema.Finite },
	/** the card the focus waits for is drawn in its new column */
	Returned: { id: Schema.String },
	RequestedClosePicker: {},
	RequestedPickerQuery: { query: Schema.String },
	PickedOption: { value: Schema.String },
})

const { t } = /* @__PURE__ */ labels(recordListLabels)

const CardRef = /* @__PURE__ */ Html.ref("RecordBoard.card", "a")
/** The picker's search: a field's key focuses it as it opens (`focusOpened`). */
const PickerSearch = /* @__PURE__ */ Html.ref("RecordBoard.pickerSearch", "input")

const focusCard = (id: string, retry = 0) =>
	HtmlCommand.focus(CardRef.at(id), ({ found }) =>
		RecordBoardMessage.CompletedFocus({ found, id, retry }),
	)

const NO_FOCUS: BoardFocus = { _tag: "None" }
const onCard = (id: string): BoardFocus => ({ _tag: "Card", id })

/** The card the keyboard has, on the board or on its way to a column. */
const focusedId = (focus: BoardFocus): string | null => (focus._tag === "None" ? null : focus.id)

/** Says once that the card the focus waits for is in its column: its update gives it the focus. */
const returned = (focus: BoardFocus, columns: ReadonlyArray<BoardColumn>) =>
	focus._tag === "Awaited" &&
	columns.some(
		(column) => column.value === focus.to && column.cards.some((card) => card.id === focus.id),
	) &&
	Subscription.make("record-board-returned", `${focus.id}\u0001${focus.to}`, () =>
		Stream.make(RecordBoardMessage.Returned({ id: focus.id })),
	)

const cardOf = (columns: ReadonlyArray<BoardColumn>, id: string) =>
	columns.flatMap((column) => column.cards).find((card) => card.id === id)

/** The fields a key opens a picker for: one choice from a menu, on a field a person can change. */
const pickable = (
	shortcuts: ReadonlyArray<FieldShortcut> | undefined,
	fields: ReadonlyArray<Property> | undefined,
) =>
	boardShortcuts(shortcuts ?? []).filter((each) =>
		(fields ?? []).some(
			(f) =>
				f.key === each.field && f.readOnly === undefined && editorOf(f) === "menu" && !picksMany(f),
		),
	)

const CardDrag = /* @__PURE__ */ dragSort("RecordBoard.Drag", (event) =>
	event.phase === "drop"
		? RecordBoardMessage.Dropped({ item: event.item, zone: event.zone })
		: undefined,
)

const styles = stylex.create({
	board: {
		display: "flex",
		gap: space.sm,
		alignItems: "flex-start",
		overflowX: "auto",
		paddingInline: 16,
		paddingBlock: space.sm,
		flexGrow: 1,
		minHeight: 0,
	},
	column: {
		display: "flex",
		flexDirection: "column",
		gap: 6,
		flexShrink: 0,
		width: 280,
		maxHeight: "100%",
		padding: 6,
		borderRadius: 8,
		backgroundColor: { default: color.app, ":is([data-drag-over])": color.hover },
	},
	// the head keeps its height when the cards overflow: only the cards give way
	head: {
		display: "flex",
		alignItems: "center",
		gap: 8,
		margin: 0,
		paddingInline: 6,
		height: 28,
		flexShrink: 0,
		fontSize: font.sm,
		fontWeight: weight.medium,
	},
	count: { color: color.muted, fontWeight: weight.regular },
	headRow: {
		display: "flex",
		alignItems: "center",
		justifyContent: "space-between",
		flexShrink: 0,
	},
	// always there, faint, as a list's header shows its "+"
	headLink: {
		opacity: { default: 0.55, ":hover": 1, ":focus-visible": 1, "@media (hover: none)": 1 },
	},
	cards: { display: "flex", flexDirection: "column", gap: 6, overflowY: "auto", minHeight: 40 },
	card: {
		display: "flex",
		flexDirection: "column",
		gap: 4,
		padding: 10,
		borderRadius: 6,
		borderWidth: 1,
		borderStyle: "solid",
		borderColor: color.line,
		backgroundColor: color.raised,
		color: color.fg,
		textDecoration: "none",
		cursor: "grab",
		// the focused card looks as a focused row of a list does: the same ring
		outline: { default: "none", ":focus-visible": `${stroke.focus} solid ${color.focusRing}` },
		outlineOffset: `calc(-1 * ${stroke.focusGap})`,
	},
	// what a picker opened by a key hangs from: no size, just under its card, out of the cards' flow
	anchor: {
		position: "absolute",
		width: 0,
		height: 0,
		padding: 0,
		margin: 0,
		borderWidth: 0,
		overflow: "hidden",
		opacity: 0,
	},
	// the browser's popover box, reset: the popup inside carries the look
	positioner: {
		margin: 0,
		padding: 0,
		borderWidth: 0,
		backgroundColor: "transparent",
		outline: { default: "none", ":focus": "2px solid transparent" },
	},
	// a card reads as a list's row does: its title leads, and what stands around it is smaller and dim
	top: { display: "flex", alignItems: "center", gap: 6, fontSize: font.meta, color: color.muted },
	spacer: { flexGrow: 1 },
	// the mark stands level with the title's first line, however many it takes
	named: { display: "flex", alignItems: "flex-start", gap: 6 },
	mark: {
		display: "inline-flex",
		alignItems: "center",
		flexShrink: 0,
		height: "1.5em",
		fontSize: font.sm,
	},
	title: {
		minWidth: 0,
		fontSize: font.sm,
		fontWeight: weight.medium,
		lineHeight: 1.5,
		overflowWrap: "anywhere",
		display: "-webkit-box",
		WebkitBoxOrient: "vertical",
		WebkitLineClamp: 2,
		overflow: "hidden",
	},
	chips: {
		display: "flex",
		flexWrap: "wrap",
		alignItems: "center",
		gap: 4,
		minWidth: 0,
		marginBlockStart: 4,
	},
	/** a level's square: as tall as a chip */
	level: {
		display: "inline-flex",
		alignItems: "center",
		justifyContent: "center",
		boxSizing: "border-box",
		width: 24,
		height: 24,
		flexShrink: 0,
		borderWidth: stroke.hairline,
		borderStyle: "solid",
		borderColor: color.lineStrong,
		borderRadius: corner.control,
		color: color.muted,
	},
	day: { fontSize: font.meta, color: color.muted, whiteSpace: "nowrap" },
	danger: { color: color.danger },
	/** a column's status mark, in one box whatever it draws, so every column's name sits on one line */
	glyph: {
		display: "inline-flex",
		alignItems: "center",
		justifyContent: "center",
		width: 16,
		height: 16,
		flexShrink: 0,
	},
	more: {
		height: 28,
		flexShrink: 0,
		borderWidth: 0,
		borderRadius: 6,
		backgroundColor: { default: "transparent", ":hover": color.hover },
		color: color.muted,
		fontFamily: "inherit",
		fontSize: font.meta,
		cursor: "pointer",
	},
})

export const RecordBoard = /* @__PURE__ */ Html.component({
	name: "RecordBoard",
	props: Schema.Struct({
		label: Schema.String,
		columns: Schema.Array(BoardColumn),
		/** the fields a key can change on a card, with their choices */
		fields: Schema.optional(Schema.Array(Property)),
		/** single keys that open a field's picker on the focused card: s for Status */
		shortcuts: Schema.optional(Schema.Array(FieldShortcut)),
		/** the keys the person changed, by the shortcuts' ids (OwnKeys.ts) */
		ownKeys: OwnKeysProp,
		/** the field the columns stand for: a pick of it is a move to that column */
		field: Schema.optional(Schema.String),
		/** the page's main board: the moves pressed outside it bring the reader in */
		pageKeys: Schema.optional(Schema.Boolean),
		/** the cards stay where they are: nobody reading it may move one */
		fixed: Schema.optional(Schema.Boolean),
	}),
	model: Schema.Struct({ focus: BoardFocus, picker: BoardPicker }),
	message: RecordBoardMessage,
	events: RecordBoardEvents,
}).make({
	init: () => ({ focus: NO_FOCUS, picker: { _tag: "Closed" as const } }),
	subscriptions: ($) => [
		// pressed on a card, its own keydown takes these and cancels them, so this never hears them
		$.props.pageKeys === true &&
			pageKeys(
				ownPresses(
					$.props.ownKeys,
					BOARD_MOVES.flatMap(({ id, keys: [letter, arrow] }) =>
						[{ id, key: letter }, { key: arrow }].map((row) => ({
							...row,
							shift: false,
							message: RecordBoardMessage.PressedPageKey({ key: row.key }),
						})),
					),
				),
			),
		returned($.model.focus, $.props.columns),
	],
	update: ($, message) => {
		const props = $.props
		const model = $.model
		const columns = props.columns
		const closed = { picker: { _tag: "Closed" as const } }
		const saysOpened = (item: string) =>
			RecordBoardEvents.Opened({
				item,
				among: columns.flatMap((column) => column.cards.map((card) => card.id)),
			})
		const move = (from: string | null, direction: BoardDirection) => {
			const next = boardStep(columns, from, direction)
			return next === null ? $.model : $.evolve({ focus: onCard(next) }).run(focusCard(next))
		}
		/** a choice picked in the open picker, for the card it opened on */
		const pick = (value: string) => {
			const open = model.picker
			if (open._tag === "Closed") {
				return $.model
			}
			const { item, field } = open
			const property = props.fields?.find((f) => f.key === field)
			if (property === undefined || cardOf(columns, item) === undefined) {
				return $.evolve(closed)
			}
			const picked = menuPick(value, NONE)
			// a choice of the field offered beside this one sets that field, and leaves this one
			if (picked._tag === "Also") {
				return $.evolve({ ...closed, focus: onCard(item) })
					.run(focusCard(item))
					.emit(RecordBoardEvents.RequestedEdit({ item, key: picked.key, value: picked.value }))
			}
			const next = picked._tag === "None" ? null : choiceValue(property, picked.value)
			if (field !== props.field) {
				return $.evolve({ ...closed, focus: onCard(item) })
					.run(focusCard(item))
					.emit(RecordBoardEvents.RequestedEdit({ item, key: field, value: next }))
			}
			// the columns' own field: the card moves, as a drop on that column would move it
			if (
				typeof next !== "string" ||
				columns.some(
					(column) => column.value === next && column.cards.some((card) => card.id === item),
				)
			) {
				return $.evolve({ ...closed, focus: onCard(item) }).run(focusCard(item))
			}
			const moved = RecordBoardEvents.Moved({ item, to: next })
			if (columns.some((column) => column.value === next)) {
				return $.evolve({
					...closed,
					focus: { _tag: "Awaited" as const, id: item, to: next },
				}).emit(moved)
			}
			// to a column the board does not show: the card leaves, and the one beside it has the focus
			const beside = boardBeside(columns, item)
			return beside === null
				? $.evolve({ ...closed, focus: NO_FOCUS }).emit(moved)
				: $.evolve({ ...closed, focus: onCard(beside) })
						.run(focusCard(beside))
						.emit(moved)
		}
		return RecordBoardMessage.match(message, {
			Dropped: ({ item, zone }) =>
				columns.some(
					(column) => column.value === zone && !column.cards.some((card) => card.id === item),
				)
					? $.emit(RecordBoardEvents.Moved({ item, to: zone }))
					: $.model,
			FollowedCard: ({ id }) => $.emit(saysOpened(id)),
			ClickedMore: ({ column }) => $.emit(RecordBoardEvents.RequestedMore({ column })),
			FocusedCard: ({ id }) =>
				// the card on its way keeps the focus that waits for it; any other card focused takes it
				focusedId(model.focus) === id ? $.model : $.evolve({ focus: onCard(id) }),
			PressedKey: ({ id, key }) => {
				if (model.picker._tag === "Open") {
					return $.model
				}
				const direction = boardMoveOf(key)
				if (direction !== undefined) {
					return move(id, direction)
				}
				if (key === BOARD_OPEN_KEY) {
					const href = cardOf(columns, id)?.href
					return href === undefined
						? $.model
						: $.emit(saysOpened(id)).run(FollowLink.make({ href }).pipe(Command.asNoop))
				}
				const shortcut = pickable(props.shortcuts, props.fields).find(
					(each) => each.key.toLowerCase() === key.toLowerCase(),
				)
				return shortcut === undefined
					? $.model
					: // opened by its key, the search has focus in this same turn: the letters typed next find a choice
						$.evolve({
							focus: onCard(id),
							picker: { _tag: "Open" as const, item: id, field: shortcut.field, query: "" },
						}).run(focusOpened(PickerSearch))
			},
			PressedPageKey: ({ key }) => {
				const direction = boardMoveOf(key)
				// the first key from outside brings the reader in: from the card they left, or to the first
				return direction === undefined ? $.model : move(focusedId(model.focus), direction)
			},
			CompletedFocus: ({ found, id, retry }) =>
				// a card drawn in a new column a frame later: try again once it's painted
				found || retry >= 3
					? $.model
					: $.run(
							HtmlCommand.waitForPaint(() =>
								RecordBoardMessage.CompletedWaitForPaint({ id, retry: retry + 1 }),
							),
						),
			CompletedWaitForPaint: ({ id, retry }) => $.run(focusCard(id, retry)),
			Returned: ({ id }) =>
				model.focus._tag === "Awaited" && model.focus.id === id
					? $.evolve({ focus: onCard(id) }).run(focusCard(id))
					: $.model,
			RequestedClosePicker: () => {
				const open = model.picker
				return open._tag === "Closed" ? $.model : $.evolve(closed).run(focusCard(open.item))
			},
			RequestedPickerQuery: ({ query }) => {
				const open = model.picker
				if (open._tag === "Closed") {
					return $.model
				}
				// a digit typed into the empty search picks that choice: 1 is the first, 0 the empty one
				const property = props.fields?.find((f) => f.key === open.field)
				const card = cardOf(columns, open.item)
				const value =
					property === undefined || card === undefined
						? undefined
						: digitPick(
								pickerItems(property, (key) => card.values?.[key] ?? null, 1, ""),
								NONE,
								open.query,
								query,
							)
				return value === undefined ? $.evolve({ picker: { ...open, query } }) : pick(value)
			},
			PickedOption: ({ value }) => pick(value),
		})
	},
	view: (h, model) => {
		const props = h.props
		const shortcuts = pickable(props.shortcuts, props.fields)
		const handled = new Set([
			...BOARD_MOVE_KEYS,
			BOARD_OPEN_KEY,
			...shortcuts.flatMap((each) => [each.key.toLowerCase(), each.key.toUpperCase()]),
		])
		const picking = shortcuts.find(
			(each) => model.picker._tag === "Open" && each.field === model.picker.field,
		)
		const triggerId = h.id("picker")
		const picker = model.picker
		const pickerField =
			picker._tag === "Open" ? props.fields?.find((f) => f.key === picker.field) : undefined
		const pickerCard = picker._tag === "Open" ? cardOf(props.columns, picker.item) : undefined
		const open = picker._tag === "Open" && pickerField !== undefined && pickerCard !== undefined
		const items = open
			? pickerItems(
					pickerField,
					(key) => pickerCard.values?.[key] ?? null,
					1,
					t(h, "recordList.noLabel", { label: pickerField.label.toLowerCase() }),
				)
			: []
		/** a card's keys: the moves, Enter and the fields' letters, while no picker is open and no modifier is held */
		const cardKeys =
			(id: string) =>
			({
				key,
				shift,
				alt,
				ctrl,
				meta,
				editable,
			}: {
				readonly key: string
				readonly shift: boolean
				readonly alt: boolean
				readonly ctrl: boolean
				readonly meta: boolean
				readonly editable: boolean
			}) => {
				// the key the board's table gives the shortcut this person has here
				const named = originalKey(props.ownKeys, boardKeyRows(shortcuts), key)
				return named !== null &&
					!editable &&
					!open &&
					!shift &&
					!alt &&
					!ctrl &&
					!meta &&
					handled.has(named)
					? RecordBoardMessage.PressedKey({ id, key: named })
					: undefined
			}
		return Menu(h, {
			props: {
				open,
				triggerId: open ? triggerId : null,
				items,
				query: picker._tag === "Open" ? picker.query : "",
				autoHighlight: "always",
				side: "bottom",
				align: "start",
				sideOffset: 4,
			},
			onEmit: only({
				RequestedClose: () => RecordBoardMessage.RequestedClosePicker(),
				RequestedQuery: ({ query }) => RecordBoardMessage.RequestedPickerQuery({ query }),
				Picked: ({ value }) => RecordBoardMessage.PickedOption({ value }),
			}),
			view: (menu) =>
				h.div
					.attrs({ role: "region", "aria-label": props.label, ...sx(styles.board) })
					.onMount(CardDrag({}))
					.children(
						...props.columns.map((column) =>
							h.section
								.key(column.value)
								.attrs({
									"aria-label": column.label,
									...dragSortAttrs.zone(column.value, false, "fixed"),
									...sx(styles.column),
								})
								.children(
									h.div.attrs(sx(styles.headRow)).children(
										h.h3.attrs(sx(styles.head)).children(
											column.glyph !== undefined &&
												h.span.attrs(sx(styles.glyph)).children(GlyphView(h, column.glyph)),
											column.tone === undefined
												? column.label
												: Pill(h, {
														value: column.value,
														label: column.label,
														tone: column.tone,
													}),
											h.span
												.attrs(sx(styles.count))
												.children(`${column.count ?? column.cards.length}`),
										),
										column.link !== undefined &&
											ButtonLink(h, column.link.href, {
												size: "sm",
												emphasis: "ghost",
												iconOnly: true,
												style: styles.headLink,
											})
												.attrs({ "aria-label": column.link.label, title: column.link.label })
												.children(GlyphView(h, column.link.glyph)),
									),
									h.div.attrs({ ...dragSortAttrs.list, ...sx(styles.cards) }).children(
										...column.cards.flatMap((card) => [
											h.a
												.key(card.id)
												.ref(CardRef.at(card.id))
												.attrs({
													href: card.href,
													"data-board-card": "",
													...(props.fixed === true ? {} : dragSortAttrs.item(card.id)),
													...sx(styles.card),
												})
												.on("focusin", RecordBoardMessage.FocusedCard({ id: card.id }))
												.on("click", RecordBoardMessage.FollowedCard({ id: card.id }))
												.on("keydown", cardKeys(card.id), { preventDefault: true })
												.children(
													card.overline !== undefined &&
														h.div
															.attrs(sx(styles.top))
															.children(
																RecordKey(h, card.overline),
																h.span.attrs(sx(styles.spacer)),
																card.person?._tag === "One" && Avatar(h, card.person, 18),
																card.person?._tag === "NoOne" && NoOne(h, card.person.label, 18),
															),
													h.div
														.attrs(sx(styles.named))
														.children(
															card.mark !== undefined &&
																h.span.attrs(sx(styles.mark)).children(GlyphView(h, card.mark, 14)),
															h.span.attrs(sx(styles.title)).children(card.title),
															card.overline === undefined &&
																card.person !== undefined &&
																h.span.attrs(sx(styles.spacer)),
															card.overline === undefined &&
																card.person?._tag === "One" &&
																Avatar(h, card.person, 18),
															card.overline === undefined &&
																card.person?._tag === "NoOne" &&
																NoOne(h, card.person.label, 18),
														),
													(card.level !== undefined ||
														card.marked !== undefined ||
														(card.chips ?? []).length > 0 ||
														card.day !== undefined) &&
														h.div
															.attrs(sx(styles.chips))
															.children(
																card.level !== undefined &&
																	h.span
																		.attrs(sx(styles.level))
																		.children(GlyphView(h, card.level, 14)),
																card.marked !== undefined &&
																	MarkedValue(h, card.marked, card.marked.label),
																...(card.chips ?? []).map((chip) => Pill(h, chip)),
																card.day !== undefined &&
																	h.span
																		.attrs(
																			sx(styles.day, card.day.tone === "danger" && styles.danger),
																		)
																		.children(card.day.label),
															),
												),
											// the open picker hangs just under its card
											open &&
												pickerCard.id === card.id &&
												menu
													.trigger({
														element: h.button.key(`${card.id}:picker`).attr("id", triggerId),
													})
													.attrs({
														"aria-label": pickerField.label,
														tabindex: "-1",
														...sx(styles.anchor),
													}),
										]),
									),
									column.more &&
										h.button
											.attrs({ type: "button", ...sx(styles.more) })
											.on("click", RecordBoardMessage.ClickedMore({ column: column.value }))
											.children("Show more"),
								),
						),
						menu
							.positioner(h.div)
							.attrs(sx(styles.positioner))
							.children(
								menu
									.popup(h.div)
									.attrs(sx(motionStyles.popup, choicePickerStyle.popup))
									.children(
										...ChoicePicker(h, menu, {
											field: PickerSearch,
											label: pickerField?.label ?? t(h, "recordList.filter"),
											placeholder:
												pickerField === undefined
													? ""
													: t(h, "recordList.changeLabel", {
															label: pickerField.label.toLowerCase(),
														}),
											shortcut: picking && keyFor(props.ownKeys, picking.id, picking.key),
											items,
											none: NONE,
											empty: t(h, "recordList.noMatches"),
										}),
									),
							),
					),
		})
	},
})
