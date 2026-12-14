import { UiSchema } from "effect/ui"
import { Html } from "effect/ui/html"
import * as stylex from "@stylexjs/stylex"
import { Schema } from "effect"
import { dragSort, dragSortAttrs } from "./DragSort.ts"
import { Glyph } from "./domain/Glyph.ts"
import { Avatar, GlyphView } from "./Glyph.ts"
import { sx } from "./Sx.ts"
import { color, space } from "./tokens.stylex.ts"

// Records as cards in columns, one column per value of a field (a status, a stage). The owner sorts
// each column and decides what a move does: dragging a card to another column asks for the field to
// change (`moved`), never for a place, since every column keeps its own order. A column that holds
// only its first cards says so, and asks for more at its foot.
//
//   RecordBoard(h, { props: { label: "Tasks", columns }, onEmit: (event) => … })

export const BoardCard = /* @__PURE__ */ Schema.Struct({
	id: Schema.String,
	/** where the card opens */
	href: Schema.String,
	/** a short line above the title: a key, "KIR-12" */
	overline: Schema.optional(Schema.String),
	title: Schema.String,
	/** marks before the overline: a priority */
	marks: Schema.optional(Schema.Array(Glyph)),
	/** a quiet line under the title: what the card belongs to, a project's name */
	note: Schema.optional(Schema.String),
	/** who the card is with, drawn at its corner */
	person: Schema.optional(Schema.Struct({ id: Schema.String, name: Schema.String })),
	/** a day the card is held to, quietly under its title ("Due Mar 31"); "danger" once it is past and still owed */
	day: Schema.optional(Schema.Struct({ label: Schema.String, tone: Schema.Literals(["quiet", "danger"]) })),
})
export type BoardCard = typeof BoardCard.Type

export const BoardColumn = /* @__PURE__ */ Schema.Struct({
	/** the field's value the column holds */
	value: Schema.String,
	label: Schema.String,
	glyph: Schema.optional(Glyph),
	/** how many cards the column holds in all, when more than are shown */
	count: Schema.optional(Schema.Int),
	cards: Schema.Array(BoardCard),
	/** whether more cards can be asked for */
	more: Schema.Boolean,
	loading: Schema.optional(Schema.Boolean),
})
export type BoardColumn = typeof BoardColumn.Type

export const RecordBoardEvents = /* @__PURE__ */ UiSchema.TaggedEnum({
	/** a card was dropped on another column: change its field to `to` */
	Moved: { item: Schema.String, to: Schema.String },
	/** a column's foot asks for its next cards */
	RequestedMore: { column: Schema.String },
})

const RecordBoardMessage = /* @__PURE__ */ UiSchema.TaggedEnum({
	Dropped: { item: Schema.String, zone: Schema.String },
	ClickedMore: { column: Schema.String },
})

const CardDrag = /* @__PURE__ */ dragSort("RecordBoard.Drag", (event) =>
	event.phase === "drop" ? RecordBoardMessage.Dropped({ item: event.item, zone: event.zone }) : undefined,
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
	head: { display: "flex", alignItems: "center", gap: 8, margin: 0, paddingInline: 6, height: 28, flexShrink: 0, fontSize: "inherit", fontWeight: 500 },
	count: { color: color.muted, fontWeight: 400 },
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
		outline: { default: "none", ":focus-visible": `2px solid ${color.focusRing}` },
	},
	top: { display: "flex", alignItems: "center", gap: 6, color: color.muted },
	spacer: { flexGrow: 1 },
	title: { overflowWrap: "anywhere" },
	note: { color: color.muted, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" },
	danger: { color: color.danger },
	/** a column's status mark, in one box whatever it draws, so every column's name sits on one line */
	glyph: { display: "inline-flex", alignItems: "center", justifyContent: "center", width: 16, height: 16, flexShrink: 0 },
	more: {
		height: 28,
		flexShrink: 0,
		borderWidth: 0,
		borderRadius: 6,
		backgroundColor: { default: "transparent", ":hover": color.hover },
		color: color.muted,
		fontFamily: "inherit",
		fontSize: "inherit",
		cursor: "pointer",
	},
	empty: { color: color.muted, paddingInline: 6, paddingBlock: 8 },
})

export const RecordBoard = /* @__PURE__ */ Html.component({
	name: "RecordBoard",
	props: Schema.Struct({ label: Schema.String, columns: Schema.Array(BoardColumn) }),
	model: Schema.Struct({}),
	message: RecordBoardMessage,
	events: RecordBoardEvents,
}).make({
	init: () => ({}),
	update: ($, message) =>
		RecordBoardMessage.match(message, {
			Dropped: ({ item, zone }) =>
				$.props.columns.some((column) => column.value === zone && !column.cards.some((card) => card.id === item))
					? $.emit(RecordBoardEvents.Moved({ item, to: zone }))
					: $.model,
			ClickedMore: ({ column }) => $.emit(RecordBoardEvents.RequestedMore({ column })),
		}),
	view: (h) =>
		h.div
			.attrs({ role: "region", "aria-label": h.props.label, ...sx(styles.board) })
			.onMount(CardDrag({}))
			.children(
				...h.props.columns.map((column) =>
				h.section
					.key(column.value)
					.attrs({ "aria-label": column.label, ...dragSortAttrs.zone(column.value, false, "fixed"), ...sx(styles.column) })
					.children(
						h.h3
							.attrs(sx(styles.head))
							.children(
								column.glyph !== undefined && h.span.attrs(sx(styles.glyph)).children(GlyphView(h, column.glyph)),
								column.label,
								h.span.attrs(sx(styles.count)).children(`${column.count ?? column.cards.length}`),
							),
						h.div.attrs({ ...dragSortAttrs.list, ...sx(styles.cards) }).children(
							...column.cards.map((card) =>
								h.a
									.key(card.id)
									.attrs({ href: card.href, ...dragSortAttrs.item(card.id), ...sx(styles.card) })
									.children(
										h.div
											.attrs(sx(styles.top))
											.children(
												...(card.marks ?? []).map((mark) => GlyphView(h, mark, 14)),
												card.overline,
												h.span.attrs(sx(styles.spacer)),
												card.person !== undefined && Avatar(h, card.person, 18),
											),
										h.span.attrs(sx(styles.title)).children(card.title),
										card.note !== undefined && h.span.attrs(sx(styles.note)).children(card.note),
										card.day !== undefined &&
											h.span.attrs(sx(styles.note, card.day.tone === "danger" && styles.danger)).children(card.day.label),
									),
							),
							column.cards.length === 0 &&
								column.loading !== true &&
								h.p.attrs(sx(styles.empty)).children("Nothing here"),
						),
						column.more &&
							h.button
								.attrs({ type: "button", ...sx(styles.more) })
								.on("click", RecordBoardMessage.ClickedMore({ column: column.value }))
								.children("Show more"),
					),
			),
		),
})
