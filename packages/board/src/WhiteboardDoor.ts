import { Option, Schema } from "effect"
import { isRecord } from "./JsonValues.ts"
import { refusal } from "./Refused.ts"
import { ConnectorEnd } from "./SketchBinding.ts"
import { connectorRoute, isConnector } from "./SketchConnectors.ts"
import { handAt, handOf, look, lookFromDoor, ROUND, sizeOf } from "./WhiteboardDoorStyle.ts"
import type { Hand } from "./WhiteboardDoorStyle.ts"
import type { Shape } from "./Whiteboards.ts"

/**
 * What an agent draws on a whiteboard at the door: a few plain shapes, described here, and
 * written in the fields the whiteboard's screen draws from; how they look is
 * WhiteboardDoorStyle.ts. Everything else on a whiteboard (pen ink, pictures and groups) is a
 * person's to draw; the door reads those as they
 * are kept, and moves or takes them off (an undo brings them back) without changing what they
 * are.
 */

/** The kinds an agent draws. */
const DOOR_KINDS = [
	"rect",
	"ellipse",
	"diamond",
	"text",
	"sticky",
	"line",
	"arrow",
	"frame",
] as const
const DoorKind = Schema.Literals(DOOR_KINDS)
type DoorKind = typeof DoorKind.Type

/**
 * The size a person's single click on the whiteboard gives a new shape of each kind placed by a
 * box: the canvas's click sizes (`sizes` in Viewport.core.ts, which this package cannot import).
 * Drawn without w or h, a shape takes its kind's size; a text or a sticky note grown to hold its
 * words, as the canvas grows one a person types into.
 */
export const CLICK_SIZES = {
	rect: { w: 100, h: 100 },
	ellipse: { w: 100, h: 100 },
	diamond: { w: 120, h: 100 },
	text: { w: 120, h: 24 },
	sticky: { w: 200, h: 200 },
} as const

const CLICKED: ReadonlyMap<string, { readonly w: number; readonly h: number }> = new Map(
	Object.entries(CLICK_SIZES),
)

/** The hand's size and line height in a text and in a sticky note, as the screen draws them. */
const TEXT_FONT = { size: 20, lineHeight: 1.25 }
const STICKY_FONT = { size: 18, lineHeight: 1.25 }

/** The most shapes one Draw call makes. */
export const DRAW_SHAPES = 200

/** The most shapes a read answers with. */
export const READ_SHAPES = 500

/** The longest one field of a shape reads, as JSON, before it is left out. */
const READ_FIELD = 2000

/** How far out a shape may sit, either way: far past any screen. */
const REACH = 1_000_000

/** Where something is on a whiteboard, along one side. */
export const Place = Schema.Finite.check(Schema.isBetween({ minimum: -REACH, maximum: REACH }))
/**
 * The least a shape's width or height may be: one of none can't be seen or clicked, and its words
 * stand one letter to a line (KIR-1337).
 */
const LEAST_SIZE = 1
const Size = Schema.Finite.check(Schema.isBetween({ minimum: LEAST_SIZE, maximum: REACH }))
const Color = Schema.String.check(Schema.isPattern(/^#[0-9a-fA-F]{6}$/u)).annotate({
	description: 'A color as #RRGGBB, such as "#1F6FEB"',
})
const ShapeId = Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(64))

/** One end of a line or an arrow: a point, and the shape it is attached to, if one. */
const End = Schema.Struct({
	x: Place,
	y: Place,
	shape: Schema.optional(ShapeId.annotate({ description: "The id of a shape this end is on" })),
})

/** The fields an agent may set on a shape it drew, or change later. */
const settable = {
	name: Schema.optional(
		Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(200)).annotate({
			description: "What the shape is called in the list of shapes",
		}),
	),
	x: Schema.optional(Place.annotate({ description: "Its left edge. Not for a line or an arrow" })),
	y: Schema.optional(Place.annotate({ description: "Its top edge. Not for a line or an arrow" })),
	w: Schema.optional(
		Size.annotate({
			description: `Its width. Not for a line or an arrow. Drawn without one, a shape is as wide as a click draws it: a rect or an ellipse ${CLICK_SIZES.rect.w}, a diamond ${CLICK_SIZES.diamond.w}, a text ${CLICK_SIZES.text.w} (wider for its words) and a sticky note ${CLICK_SIZES.sticky.w}`,
		}),
	),
	h: Schema.optional(
		Size.annotate({
			description: `Its height. Not for a line or an arrow. Drawn without one, a shape is as high as a click draws it: a rect, an ellipse or a diamond ${CLICK_SIZES.rect.h}, a text ${CLICK_SIZES.text.h} and a sticky note ${CLICK_SIZES.sticky.h} (taller for their words)`,
		}),
	),
	text: Schema.optional(
		Schema.String.check(Schema.isMaxLength(10_000)).annotate({
			description: "The words in it: a text's, a sticky note's, or a label inside a shape",
		}),
	),
	fill: Schema.optional(Color),
	stroke: Schema.optional(Color),
	...look,
	from: Schema.optional(End.annotate({ description: "Where a line or an arrow starts" })),
	to: Schema.optional(End.annotate({ description: "Where a line or an arrow ends" })),
	points: Schema.optional(
		Schema.Array(Schema.Struct({ x: Place, y: Place }))
			.check(Schema.isMaxLength(100))
			.annotate({
				description:
					"The places a line or an arrow turns at between its ends, in order. Given with from and to; left out, it runs straight from one to the other. A line of two or more that ends where it starts has an inside, which fill colors",
			}),
	),
}

/** A shape as an agent draws it. */
export const DoorShape = Schema.Struct({
	id: Schema.optional(
		ShapeId.annotate({
			description: "Left out, one is made. One already on the whiteboard is refused",
		}),
	),
	kind: DoorKind,
	into: Schema.optional(
		ShapeId.annotate({ description: "The id of a frame or a group to draw it inside" }),
	),
	...settable,
})
export type DoorShape = typeof DoorShape.Type

/** The fields of a shape an agent changes: the ones named are set, the rest left as they are. */
export const DoorShapeEdit = Schema.Struct(settable)
export type DoorShapeEdit = typeof DoorShapeEdit.Type

const CONNECTORS: ReadonlySet<string> = new Set(["line", "arrow"])
const NAMES = new Map<string, string>([
	["rect", "Rectangle"],
	["ellipse", "Ellipse"],
	["diamond", "Diamond"],
	["text", "Text"],
	["sticky", "Sticky"],
	["line", "Line"],
	["arrow", "Arrow"],
	["frame", "Frame"],
])

/** Whether a kept shape is of a kind an agent may change. */
export const isDoorKind = (kind: unknown): boolean =>
	typeof kind === "string" && DOOR_KINDS.some((each) => each === kind)

/** The kinds that hold other shapes: what is inside one moves with it. */
const HOLDERS: ReadonlySet<string> = new Set(["frame", "group", "component", "instance"])

/** A kind with its article, as a refusal says it: an arrow, a line. */
const aKind = (kind: string): string => `${/^[aeiou]/u.test(kind) ? "an" : "a"} ${kind}`
/** The same where it starts a sentence. */
const theKind = (kind: string): string => {
	const words = aKind(kind)
	return `${words.slice(0, 1).toUpperCase()}${words.slice(1)}`
}

/** What a kind is called where a refusal names it. */
const KIND_WORDS: ReadonlyMap<string, string> = new Map([
	["rect", "a rectangle"],
	["ellipse", "an ellipse"],
	["diamond", "a diamond"],
	["text", "a text"],
	["sticky", "a sticky note"],
	["line", "a line"],
	["arrow", "an arrow"],
])

/**
 * Why a shape can't be what others go into, or undefined when it can, or when there is no such
 * shape to say so of: only a frame or a group holds shapes, and one put in anything else moves
 * with it from across the board (KIR-1378).
 */
export const notAHolder = (id: string, kind: unknown): string | undefined =>
	typeof kind !== "string" || HOLDERS.has(kind)
		? undefined
		: `${id} is ${KIND_WORDS.get(kind) ?? aKind(kind)}: only a frame or a group holds shapes.`

interface At {
	readonly x: number
	readonly y: number
}

/** A connector's box, around its ends and where it turns, and its turns from the box's corner, as they are kept. */
const placed = (from: At, to: At, turns: ReadonlyArray<At>) => {
	const all = [from, ...turns, to]
	const x = Math.min(...all.map((at) => at.x))
	const y = Math.min(...all.map((at) => at.y))
	return {
		x,
		y,
		w: Math.max(...all.map((at) => at.x)) - x,
		h: Math.max(...all.map((at) => at.y)) - y,
		points: turns.map((at) => [at.x - x, at.y - y]),
	}
}

/** An end as it is kept: its point, and the shape it is on when it is on one. */
const endOf = (end: {
	readonly x: number
	readonly y: number
	readonly shape?: string | undefined
}) => ({
	x: end.x,
	y: end.y,
	...(end.shape === undefined ? {} : { shape: end.shape }),
})

/** A color as the one paint of a shape's fills or strokes. */
const paint = (id: string, slot: "f" | "s", color: string) => [{ id: `${id}-${slot}`, color }]

const listed = (names: ReadonlyArray<string>) =>
	names.length < 2 ? names.join("") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`

/** The room kept between a shape's side and its label, as the canvas keeps it (Labels.ts). */
const LABEL_PADDING = 5
/** A letter's width for its size, as the canvas reckons one where it cannot measure (Measure.ts). */
const AVERAGE = 0.52

/**
 * The least height a rect, ellipse or diamond `w` wide needs to hold its label, as the canvas grows
 * one (heightToHold in Labels.ts), with each letter reckoned at the canvas's average width: lines
 * break at spaces in the box inside the outline, and an ellipse or a diamond grows past its widest
 * line's share of the width.
 */
const heightToHold = (kind: string, w: number, text: string, size = TEXT_FONT.size) => {
	const letter = size * AVERAGE
	const widthOf = (words: string) => words.length * letter
	const inner =
		Math.round(kind === "ellipse" ? w / Math.SQRT2 : kind === "diamond" ? w / 2 : w) -
		LABEL_PADDING * 2
	const widest = Math.max(0, ...text.split(/\s+/u).map((word) => Math.ceil(widthOf(word))))
	const room = Math.max(1, inner, Math.min(widest, Math.round(w) - LABEL_PADDING * 2))
	const lines = text.split("\n").flatMap((para) => {
		const out: Array<string> = []
		let line = ""
		for (const word of para.split(/\s+/u).filter((each) => each !== "")) {
			const next = line === "" ? word : `${line} ${word}`
			if (line !== "" && widthOf(next) > room) {
				out.push(line)
				line = word
			} else {
				line = next
			}
		}
		return [...out, line]
	})
	const h = Math.ceil(lines.length * size * TEXT_FONT.lineHeight) + LABEL_PADDING * 2
	if (kind !== "ellipse" && kind !== "diamond") {
		return h
	}
	const longest = Math.max(0, ...lines.map((line) => Math.ceil(widthOf(line))))
	const share = Math.min(Math.max(longest / w, kind === "diamond" ? 0.5 : Math.SQRT1_2), 0.99)
	return Math.ceil(kind === "diamond" ? h / (1 - share) : h / Math.sqrt(1 - share * share))
}

/**
 * A new shape's values with its box whole: x and y are needed; a w or an h left out is the one a
 * click gives the kind, a text's or a sticky note's grown to hold its words as the canvas grows
 * one a person types into (Viewport.core.ts and stickyHeight in Sketch.ts). A given w or h is
 * kept. A shape left without x or y is refused, naming what is missing.
 */
const sized = (kind: string, set: DoorShapeEdit): DoorShapeEdit => {
	const click = CLICKED.get(kind)
	const needs = click === undefined ? (["x", "y", "w", "h"] as const) : (["x", "y"] as const)
	const missing = needs.filter((field) => set[field] === undefined)
	if (missing.length > 0) {
		throw refusal(
			"BadInput",
			`${theKind(kind)} needs ${listed(needs)}: ${listed(missing)} ${missing.length === 1 ? "is" : "are"} missing.${click === undefined ? "" : ` Its w and h, left out, are the ${click.w} by ${click.h} a click gives it.`}`,
		)
	}
	if (click === undefined) {
		return set
	}
	if (kind !== "text" && kind !== "sticky") {
		const w = set.w ?? click.w
		const h = set.h ?? click.h
		// SEEN (KIR-1265): a long label was drawn grown and kept, and read, at the size given
		return OUTLINED.has(kind) && (set.text ?? "") !== ""
			? { ...set, w, h: Math.max(h, heightToHold(kind, w, set.text ?? "", set.fontSize)) }
			: { ...set, w, h }
	}
	const lines = (set.text ?? "").split("\n")
	const size = set.fontSize ?? (kind === "sticky" ? STICKY_FONT : TEXT_FONT).size
	if (kind === "sticky") {
		const w = set.w ?? click.w
		const perLine = Math.max(1, Math.floor((w - 32) / (size * 0.52)))
		const rows = lines.reduce((n, line) => n + Math.max(1, Math.ceil(line.length / perLine)), 0)
		const h = Math.max(w, Math.ceil(rows * size * STICKY_FONT.lineHeight + 40))
		return { ...set, w, h: set.h ?? h }
	}
	const w = Math.ceil(Math.max(click.w, ...lines.map((line) => line.length * size * 0.56 + 4)))
	const h = Math.ceil(Math.max(click.h, lines.length * size * TEXT_FONT.lineHeight))
	return { ...set, w: set.w ?? w, h: set.h ?? h }
}

/**
 * The fields a set of an agent's values writes on a shape of this kind, as the screen keeps
 * them. A line or an arrow is placed by its ends and its box follows; any other by its box.
 */
const written = (
	id: string,
	kind: string,
	given: DoorShapeEdit,
	whole: boolean,
	kept: Shape,
): Shape => {
	const connector = CONNECTORS.has(kind)
	if (kind === "frame" && (given.text ?? given.fill ?? given.stroke) !== undefined) {
		throw refusal(
			"BadInput",
			"A frame is an outline with its name over it: it has no text, fill or stroke.",
		)
	}
	const drawn = lookFromDoor(kind, given)
	const hand = holdsLabel(kind) ? undefined : handOf(given)
	// a line or an arrow starts with no words, so with no font: its first words bring one
	const lettered = connector && (given.text ?? "") !== "" && !isRecord(kept["font"])
	if (connector) {
		if (
			given.x !== undefined ||
			given.y !== undefined ||
			given.w !== undefined ||
			given.h !== undefined
		) {
			throw refusal(
				"BadInput",
				`${theKind(kind)} is placed by its ends: give from and to, not x, y, w or h.`,
			)
		}
		if (
			whole
				? given.from === undefined || given.to === undefined
				: (given.from === undefined) !== (given.to === undefined)
		) {
			throw refusal("BadInput", `${theKind(kind)} has both ends: give from and to together.`)
		}
		if (given.points !== undefined && given.from === undefined) {
			throw refusal("BadInput", `Give ${aKind(kind)}'s points with its from and to.`)
		}
	} else {
		if (given.from !== undefined || given.to !== undefined || given.points !== undefined) {
			throw refusal(
				"BadInput",
				`Only a line or an arrow has ends: place ${aKind(kind)} by x, y, w and h.`,
			)
		}
	}
	const set = whole && !connector ? sized(kind, given) : given
	const ends =
		set.from === undefined || set.to === undefined
			? undefined
			: placed(set.from, set.to, set.points ?? [])
	return {
		...(set.name === undefined ? {} : { name: set.name }),
		...(set.x === undefined ? {} : { x: set.x }),
		...(set.y === undefined ? {} : { y: set.y }),
		...(set.w === undefined ? {} : { w: set.w }),
		...(set.h === undefined ? {} : { h: set.h }),
		...(set.text === undefined ? {} : { text: set.text }),
		...(set.fill === undefined ? {} : { fills: paint(id, "f", set.fill) }),
		...(set.stroke === undefined ? {} : { strokes: paint(id, "s", set.stroke) }),
		...(set.from === undefined || set.to === undefined || ends === undefined
			? {}
			: { from: endOf(set.from), to: endOf(set.to), ...ends }),
		...drawn,
		...(hand === undefined && !lettered ? {} : { font: { ...fontOf(kind, kept), ...hand } }),
		// larger words need a taller text, as the style panel grows one
		...(whole || kind !== "text" || hand?.size === undefined || set.h !== undefined
			? {}
			: { h: Math.max(num(kept["h"]), Math.ceil(hand.size * TEXT_FONT.lineHeight)) }),
	}
}

const num = (value: unknown) => (typeof value === "number" ? value : 0)

/** A kept shape's font, or the one its kind is written in. */
const fontOf = (kind: string, kept: Shape): Shape => {
	const font = kept["font"]
	const own = kind === "sticky" ? STICKY_FONT : TEXT_FONT
	return isRecord(font)
		? font
		: {
				...handAt(own.size, own.lineHeight),
				// the words on a line sit about its middle
				...(CONNECTORS.has(kind) && { align: "center" }),
			}
}

/** The ink a shape is drawn in when none is given. */
const INK = "#1E1E1E"

/** A sticky note's paper when none is given. */
const PAPER = "#FFEC99"

/**
 * What a new shape of a kind has before the agent's own values: what the screen gives one it
 * draws itself, so a shape from the door looks like any other.
 */
const startsWith = (id: string, kind: DoorKind): Shape => {
	switch (kind) {
		case "rect":
		case "diamond":
			return {
				fills: [],
				strokes: paint(id, "s", INK),
				strokeWidth: 2,
				dash: "solid",
				radius: ROUND,
			}
		case "ellipse":
			return { fills: [], strokes: paint(id, "s", INK), strokeWidth: 2, dash: "solid" }
		case "text":
			return {
				text: "",
				fills: paint(id, "f", INK),
				font: handAt(TEXT_FONT.size, TEXT_FONT.lineHeight),
			}
		case "sticky":
			return {
				text: "",
				fills: paint(id, "f", PAPER),
				font: handAt(STICKY_FONT.size, STICKY_FONT.lineHeight),
			}
		case "line":
		case "arrow":
			return { strokes: paint(id, "s", INK), strokeWidth: 2, dash: "solid" }
		case "frame":
			return {}
	}
}

/** A shape an agent drew, as the whiteboard keeps it. */
const shapeFromDoor = (id: string, drawn: DoorShape): Shape => {
	const { id: _, kind, into, ...set } = drawn
	const start = startsWith(id, kind)
	return {
		id,
		kind,
		parent: into ?? null,
		name: NAMES.get(kind) ?? kind,
		...start,
		...written(id, kind, set, true, start),
	}
}

/** The kinds whose words are a label inside them, as the whiteboard keeps them: a shape and its text. */
const OUTLINED: ReadonlySet<string> = new Set(["rect", "ellipse", "diamond"])

/** Whether a shape of this kind holds its words as a label inside it. */
export const holdsLabel = (kind: unknown): boolean => typeof kind === "string" && OUTLINED.has(kind)

const Inked = Schema.Struct({
	strokes: Schema.NonEmptyArray(Schema.Struct({ color: Schema.String })),
})

/** The color a shape is drawn in, if it has one. */
export const inkOf = (shape: Shape): string | undefined =>
	Option.getOrUndefined(Schema.decodeUnknownOption(Inked)(shape))?.strokes[0].color

/** The id a drawn shape's label goes by. */
export const labelId = (id: string) => `${id}-label`

/**
 * The label inside an outlined shape, as the whiteboard makes one when a person types into a
 * shape: a text inside it, centred, in the whiteboard's hand, in the shape's ink.
 */
export const labelFor = (
	shape: Shape,
	text: string,
	id: string,
	ink: string = INK,
	hand: Hand = {},
): Shape => {
	const line = Math.ceil((hand.size ?? TEXT_FONT.size) * TEXT_FONT.lineHeight)
	const h = line * Math.max(1, text.split("\n").length)
	return {
		id,
		kind: "text",
		parent: String(shape["id"]),
		name: "Label",
		x: num(shape["x"]) + 8,
		y: Math.round(num(shape["y"]) + num(shape["h"]) / 2 - h / 2),
		w: Math.max(20, num(shape["w"]) - 16),
		h,
		text,
		fills: paint(id, "f", ink),
		font: { ...handAt(TEXT_FONT.size, TEXT_FONT.lineHeight), align: "center", ...hand },
	}
}

/**
 * A shape an agent drew, as the whiteboard keeps it: a rect, ellipse or diamond's words become the
 * label inside it, the way the whiteboard draws a shape's words.
 */
export const shapesFromDoor = (id: string, drawn: DoorShape): ReadonlyArray<Shape> => {
	const { text: _, ...shape } = shapeFromDoor(id, drawn)
	const hand = handOf(drawn)
	if (!holdsLabel(drawn.kind) || drawn.text === undefined || drawn.text === "") {
		if (holdsLabel(drawn.kind) && hand !== undefined) {
			throw wordless(drawn.kind)
		}
		return [shapeFromDoor(id, drawn)]
	}
	return [shape, labelFor(shape, drawn.text, labelId(id), drawn.stroke, hand)]
}

const wordless = (kind: string) =>
	refusal(
		"BadInput",
		`font, fontSize and align are of ${aKind(kind)}'s words, and it has none: give text too.`,
	)

/** How a label is written: what an agent's change names, and all of it with what was there. */
interface LabelHand {
	readonly hand: Hand | undefined
	readonly font: Shape
}

/**
 * How the label inside an outlined shape is written after an agent's change: what it has, with
 * what the change names. Refused when the shape has no words to write.
 */
export const labelHand = (
	kind: string,
	label: Shape | undefined,
	set: DoorShapeEdit,
): LabelHand => {
	const hand = handOf(set)
	if (hand !== undefined && label === undefined && (set.text ?? "") === "") {
		throw wordless(kind)
	}
	return { hand, font: { ...fontOf("text", label ?? {}), ...hand } }
}

/** How large a label's words are. */
export const labelSize = (label: Shape): number => sizeOf(label, TEXT_FONT).size

/** What an agent's change of a shape of this kind sets on it. */
export const patchFromDoor = (id: string, kind: string, set: DoorShapeEdit, now: Shape): Shape =>
	written(id, kind, set, false, now)

/**
 * Shapes as an agent draws them: a rect, ellipse or diamond holding one text reads as that shape
 * with the text's words, and the label is not listed apart, as the whiteboard edits a box with one
 * label as the box.
 */
const labelsFolded = (shapes: ReadonlyArray<Shape>): ReadonlyArray<Shape> => {
	const texts = new Map<string, Array<Shape>>()
	for (const shape of shapes) {
		const parent = shape["parent"]
		if (shape["kind"] === "text" && typeof parent === "string") {
			texts.set(parent, [...(texts.get(parent) ?? []), shape])
		}
	}
	const folded = new Set<unknown>()
	const read = shapes.map((shape) => {
		const inside = texts.get(String(shape["id"])) ?? []
		const label = inside[0]
		if (
			!holdsLabel(shape["kind"]) ||
			inside.length !== 1 ||
			label === undefined ||
			typeof label["text"] !== "string"
		) {
			return shape
		}
		folded.add(label["id"])
		return { ...shape, text: label["text"] }
	})
	return read.filter((shape) => !folded.has(shape["id"]))
}

/** A line or an arrow with its turns where they are on the whiteboard, as an agent gives them. */
const turnsForDoor = (shape: Shape): Shape => {
	const { points, x, y } = shape
	return !CONNECTORS.has(String(shape["kind"])) || !Array.isArray(points)
		? shape
		: {
				...shape,
				points: points.flatMap((at: unknown) =>
					Array.isArray(at) ? [{ x: num(x) + num(at[0]), y: num(y) + num(at[1]) }] : [],
				),
			}
}

/** As much of a kept shape as where a line on it runs is worked out from. */
const Sketched = Schema.Struct({
	id: Schema.String,
	kind: Schema.String,
	x: Schema.Finite,
	y: Schema.Finite,
	w: Schema.Finite,
	h: Schema.Finite,
	rotation: Schema.optional(Schema.Finite),
	from: Schema.optional(ConnectorEnd),
	to: Schema.optional(ConnectorEnd),
	route: Schema.optional(Schema.Literals(["straight", "elbow", "curved"])),
	strokeWidth: Schema.optional(Schema.Finite),
	points: Schema.optional(Schema.Array(Schema.Tuple([Schema.Finite, Schema.Finite]))),
})
const asSketched = Schema.decodeUnknownOption(Sketched)

/** A kept end at the point the page draws it, with its hold on its shape as it is kept. */
const endDrawn = (end: ConnectorEnd, at: { readonly x: number; readonly y: number }): Shape => ({
	x: at.x,
	y: at.y,
	...(end.shape !== undefined && { shape: end.shape }),
	...(end.fixed !== undefined && { fixed: [...end.fixed] }),
	...(end.mode !== undefined && { mode: end.mode }),
})

/**
 * Lines and arrows on shapes with their ends where the page draws them, on the edge of where those
 * shapes are now (KIR-1312), and, when they have no turns of their own, their box from those ends
 * and the turns an elbow takes between them.
 */
const endsFollowed = (all: ReadonlyArray<Shape>) => {
	const byId = new Map(
		all.flatMap((shape) => Option.toArray(asSketched(shape))).map((each) => [each.id, each]),
	)
	return (shape: Shape): Shape => {
		const line = byId.get(String(shape["id"]))
		if (
			line === undefined ||
			!isConnector(line) ||
			(line.from?.shape === undefined && line.to?.shape === undefined)
		) {
			return shape
		}
		const { a, b, via } = connectorRoute({ byId }, line)
		const along = [a, ...(via ?? []), b]
		const x = Math.min(...along.map((at) => at.x))
		const y = Math.min(...along.map((at) => at.y))
		return {
			...shape,
			...(line.from !== undefined && { from: endDrawn(line.from, a) }),
			...(line.to !== undefined && { to: endDrawn(line.to, b) }),
			...((line.points ?? []).length === 0 && {
				x,
				y,
				w: Math.max(...along.map((at) => at.x)) - x,
				h: Math.max(...along.map((at) => at.y)) - y,
				// an elbow's turns round its shapes, as the page works them out (KIR-1406)
				...(via !== undefined && { points: via.map((at) => [at.x - x, at.y - y]) }),
			}),
		}
	}
}

/**
 * What removing these shapes does to the lines and arrows left on them: as the page does, each end
 * on a shape that goes, or on what is inside one that goes, keeps the point it is drawn at and
 * holds on to nothing (KIR-1275).
 */
export const endsLetGo = (all: ReadonlyArray<Shape>, ids: ReadonlyArray<string>) => {
	const sketched = all.flatMap((shape) => Option.toArray(asSketched(shape)))
	const byId = new Map(sketched.map((each) => [each.id, each]))
	const gone = new Set(ids)
	for (let grew = true; grew;) {
		grew = false
		for (const shape of all) {
			const id = String(shape["id"])
			if (!gone.has(id) && typeof shape["parent"] === "string" && gone.has(shape["parent"])) {
				gone.add(id)
				grew = true
			}
		}
	}
	return sketched.flatMap((line) => {
		const fromGone = line.from?.shape !== undefined && gone.has(line.from.shape)
		const toGone = line.to?.shape !== undefined && gone.has(line.to.shape)
		if (gone.has(line.id) || !isConnector(line) || (!fromGone && !toGone)) {
			return []
		}
		const { a, b } = connectorRoute({ byId }, line)
		return [
			{
				id: line.id,
				patch: {
					...(fromGone && { from: { x: a.x, y: a.y } }),
					...(toGone && { to: { x: b.x, y: b.y } }),
				},
			},
		]
	})
}

/**
 * A whiteboard's shapes as a read answers them: as they are kept, the first of them, with any
 * field too long to read (a pen stroke's points, a picture held in its address) left out and
 * said so in its place.
 */
export const shapesForDoor = (all: ReadonlyArray<Shape>) => {
	const shapes = labelsFolded(all)
	const followed = endsFollowed(all)
	return {
		shapes: shapes.slice(0, READ_SHAPES).map((shape) =>
			Object.fromEntries(
				Object.entries(turnsForDoor(followed(shape))).map(([field, value]) => {
					const length = JSON.stringify(value).length
					return [field, length > READ_FIELD ? `(left out: ${length} characters)` : value]
				}),
			),
		),
		more: Math.max(0, shapes.length - READ_SHAPES),
	}
}
